import { createHash, createHmac } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { S3Backend } from '../s3.js';
import type { SyncSnapshot } from '../types.js';

const config = {
  bucket: 'fixture-bucket', region: 'eu-west-1', accessKeyId: 'local-access',
  secretAccessKey: 'local-secret', sessionToken: 'local-session',
  endpoint: 'https://objects.example.test:9443/prefix',
  key: '工作/space +%.json',
};
const expectedPath = '/prefix/fixture-bucket/%E5%B7%A5%E4%BD%9C/space%20%2B%25.json';
const snapshot: SyncSnapshot = { protocolVersion: 2, deletionEvents: [], conversations: [], messages: [] };
const sha = (data: string) => createHash('sha256').update(data).digest('hex');
const mac = (key: Buffer | string, data: string) => createHmac('sha256', key).update(data).digest();

// 独立按收到的线上字段、对象路径和原始正文重建 AWS 规范请求，避免复用被测代码的签名结果。
async function verifyRequest(request: Request) {
  const url = new URL(request.url);
  expect(url.pathname).toBe(expectedPath);
  expect(url.search).toBe('');
  const body = await request.clone().text();
  const headers = request.headers;
  const timestamp = headers.get('x-amz-date')!;
  expect(timestamp).toMatch(/^\d{8}T\d{6}Z$/);
  const date = timestamp.slice(0, 8);
  const scope = date + '/eu-west-1/s3/aws4_request';
  const authorization = headers.get('authorization')!;
  const match = /^AWS4-HMAC-SHA256 Credential=local-access\/([^,]+),\s*SignedHeaders=([^,]+),\s*Signature=([0-9a-f]{64})$/.exec(authorization);
  expect(match).not.toBeNull();
  expect(match![1]).toBe(scope);
  const signed = match![2].split(';');
  expect(signed).toEqual([...new Set(signed)].sort());
  expect(signed).toEqual(expect.arrayContaining(['host', 'x-amz-date', 'x-amz-security-token']));
  expect(headers.get('x-amz-security-token')).toBe(config.sessionToken);
  expect(headers.get('x-amz-content-sha256')).toBe(sha(body));
  const values = signed.map(name => {
    const value = name === 'host' ? url.host : headers.get(name);
    expect(value).not.toBeNull();
    return name + ':' + value!.trim().replace(/\s+/g, ' ') + '\n';
  }).join('');
  const canonical = [request.method, expectedPath, '', values, signed.join(';'), sha(body)].join('\n');
  const key = [date, config.region, 's3', 'aws4_request'].reduce<Buffer>((key, part) => mac(key, part), Buffer.from('AWS4' + config.secretAccessKey));
  expect(match![3]).toBe(mac(key, ['AWS4-HMAC-SHA256', timestamp, scope, sha(canonical)].join('\n')).toString('hex'));
}

describe('S3Backend', () => {
  it('按对象版本条件读写，真实校验 GET 和 PUT 签名，并保留其他设备先写入的版本', async () => {
    let stored: string | undefined;
    let version = 0;
    const transport: typeof fetch = async (url, init) => {
      const request = new Request(url, init);
      await verifyRequest(request);
      const etag = '"' + version + '"';
      if (request.method === 'GET') {
        return stored === undefined ? new Response(null, { status: 404 }) : new Response(stored, { headers: { etag } });
      }
      expect(request.method).toBe('PUT');
      if (stored === undefined) expect(request.headers.get('if-none-match')).toBe('*');
      else if (request.headers.get('if-match') !== etag) return new Response(null, { status: 412 });
      stored = await request.text();
      version++;
      return new Response(null, { status: 200, headers: { etag: '"' + version + '"' } });
    };
    const device = () => new S3Backend({ ...config, fetchImpl: transport });
    const first = device(), second = device();
    expect(await first.pull()).toBeUndefined();
    await first.push(snapshot);
    const original = await first.pull(), concurrent = await second.pull();
    expect(original).toEqual(snapshot);
    const updated: SyncSnapshot = { protocolVersion: 2, deletionEvents: [], conversations: [{ id: 'c', title: '同步成功', createdAt: '2026-01-01', updatedAt: '2026-01-02', pinned: false, archived: false }], messages: [] };
    await first.push(updated, original);
    await expect(second.push(snapshot, concurrent)).rejects.toThrow(/冲突/);
    expect(await second.pull()).toEqual(updated);
  });

  it('拒绝缺少必需字段的会话和指向不存在会话的消息', async () => {
    for (const invalid of [
      { protocolVersion: 2, deletionEvents: [], conversations: [{ id: 'x' }], messages: [] },
      { protocolVersion: 2, deletionEvents: [], conversations: [], messages: [{ id: 'm', conversationId: 'x', createdAt: '2026-01-01T00:00:00.000Z', role: 'user', content: [] }] },
    ]) {
      const backend = new S3Backend({ ...config, fetchImpl: async () =>
        new Response(JSON.stringify(invalid), { headers: { etag: '"1"' } }) });
      await expect(backend.pull()).rejects.toThrow();
    }
  });

  it('拒绝缺失凭据、非 HTTPS 地址、不可靠 ETag 和服务端故障', async () => {
    expect(() => new S3Backend({ ...config, bucket: '' })).toThrow();
    expect(() => new S3Backend({ ...config, endpoint: 'http://objects.example.test' })).toThrow();
    for (const etag of [undefined, 'W/"weak"']) {
      const backend = new S3Backend({ ...config, fetchImpl: async () =>
        new Response(JSON.stringify(snapshot), { headers: etag ? { etag } : {} }) });
      await expect(backend.pull()).rejects.toThrow(/etag/i);
    }
    const fetchImpl = vi.fn(async () => new Response(null, { status: 503 }));
    const backend = new S3Backend({ ...config, fetchImpl });
    await expect(backend.pull()).rejects.toThrow(/503/);
    await expect(backend.push(snapshot)).rejects.toThrow(/503/);
  });
});

