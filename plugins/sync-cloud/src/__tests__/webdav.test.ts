import { describe, expect, it, vi } from 'vitest';
import type { SyncSnapshot } from '../types.js';
import { WebDavBackend } from '../webdav.js';

function emptySnapshot(): SyncSnapshot {
  return { protocolVersion: 2, deletionEvents: [], conversations: [], messages: [] };
}

describe('WebDavBackend', () => {
  it('只使用同轮读取的强 ETag，远端并发写入时返回冲突', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(emptySnapshot(), { headers: { etag: '"v1"' } }))
      .mockResolvedValueOnce(new Response(null, { status: 405 }))
      .mockResolvedValueOnce(new Response(null, { status: 412 }));
    const backend = new WebDavBackend({ url: 'https://dav.test/sync.json', fetchImpl });
    const baseline = await backend.pull();
    await expect(backend.push(emptySnapshot(), baseline)).rejects.toThrow('冲突');
    expect(fetchImpl.mock.calls[2]?.[1]?.headers).toMatchObject({ 'If-Match': '"v1"' });
    expect(() => new WebDavBackend({ url: 'http://dav.test/sync.json' })).toThrow('HTTPS');
  });
  it('pull 在成功时解析快照，404 时返回 undefined，非 2xx 时抛出带状态信息的错误', async () => {
    const fetchImpl = vi.fn();
    const backend = new WebDavBackend({ url: 'https://dav.example.com/sync.json', fetchImpl: fetchImpl as unknown as typeof fetch });

    fetchImpl.mockResolvedValueOnce({ ok: true, status: 200, headers: new Headers({ etag: '"1"' }), text: async () => JSON.stringify(emptySnapshot()) });
    await expect(backend.pull()).resolves.toEqual(emptySnapshot());

    fetchImpl.mockResolvedValueOnce({ ok: false, status: 404 });
    await expect(backend.pull()).resolves.toBeUndefined();

    fetchImpl.mockResolvedValueOnce({ ok: false, status: 500, statusText: 'Internal Error' });
    await expect(backend.pull()).rejects.toThrow('WebDAV 下载失败');
  });

  it('push 会先尝试创建父目录（忽略其失败）再 PUT 快照，并带上 Basic 认证头', async () => {
    const calls: Array<{ url: string; init: { method?: string; headers?: Record<string, string> } }> = [];
    const fetchImpl = vi.fn(async (url: string, init: { method?: string; headers?: Record<string, string> }) => {
      calls.push({ url, init });
      if (init.method === 'MKCOL') throw new Error('目录已存在');
      return { ok: true, status: 201, statusText: 'Created' };
    });
    const backend = new WebDavBackend({
      url: 'https://dav.example.com/whikol/sync.json',
      username: 'alice',
      password: 'secret',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await backend.push(emptySnapshot());

    expect(calls[0]?.url).toBe('https://dav.example.com/whikol/');
    expect(calls[0]?.init.method).toBe('MKCOL');
    expect(calls[1]?.url).toBe('https://dav.example.com/whikol/sync.json');
    expect(calls[1]?.init.method).toBe('PUT');
    const auth = calls[1]?.init.headers?.Authorization ?? '';
    expect(auth.startsWith('Basic ')).toBe(true);
    expect(Buffer.from(auth.slice('Basic '.length), 'base64').toString()).toBe('alice:secret');
  });

  it('push 失败时抛出带状态码的错误', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 403, statusText: 'Forbidden' });
    const backend = new WebDavBackend({ url: 'https://dav.example.com/sync.json', fetchImpl: fetchImpl as unknown as typeof fetch });
    await expect(backend.push(emptySnapshot())).rejects.toThrow('WebDAV 上传失败');
  });

  it('URL 缺失或协议非 HTTP(S) 时构造即抛错', () => {
    expect(() => new WebDavBackend({ url: '' })).toThrow('WebDAV 后端缺少同步文件 URL');
    expect(() => new WebDavBackend({ url: 'ftp://example.com/sync.json' })).toThrow('HTTPS');
  });
});

