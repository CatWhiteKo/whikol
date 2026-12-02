import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { expect, it, vi } from 'vitest';
import { WhikolKernel } from '../kernel.js';
import { EngineLogs } from '../engine-logs.js';
import { startEngineServer } from '../server.js';

it('真实HTTP仅允许本机固定前端事件，拒绝正文/额外字段并持久化脱敏日志', async () => {
  const output: string[] = [];
  const logs = new EngineLogs(mkdtempSync(join(tmpdir(), 'whikol-frontend-events-')), { write: line => { output.push(line); } });
  const kernel = new WhikolKernel({ logOutput: logs });
  const server = await startEngineServer(kernel, { port: 0 });
  const endpoint = `http://127.0.0.1:${server.port}/diagnostics/frontend-events`;
  const secret = 'private-exception-secret';
  const post = (body: unknown, headers: Record<string, string> = {}) => fetch(endpoint, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  try {
    expect((await post({ kind: 'runtime-error' }, { Origin: 'tauri://localhost' })).status).toBe(202);
    expect((await post({ kind: 'unhandled-rejection' })).status).toBe(202);
    const before = output.length;
    for (const body of [null, [], {}, { kind: 'other' }, { kind: 1 },
      ...['message', 'stack', 'url', 'line', 'column', 'error', 'reason'].map(field => ({ kind: 'runtime-error', [field]: secret })),
      { kind: 'runtime-error', message: secret.repeat(200) }]) {
      const response = await post(body);
      expect(response.status).toBe(400);
      expect(await response.text()).not.toContain(secret);
    }
    expect((await fetch(endpoint, { method: 'POST', body: '{' })).status).toBe(400);
    expect((await post({ kind: 'runtime-error' }, { Origin: 'https://untrusted.example' })).status).toBe(403);
    // fetch 会规范化 Host；使用原生HTTP发送真实异常Host，避免测试以为覆盖了实际未送出的头。
    expect(await new Promise<number | undefined>((resolve, reject) => {
      const outgoing = request(endpoint, { method: 'POST', headers: { Host: 'untrusted.example', 'Content-Type': 'application/json' } }, incoming => {
        incoming.resume(); incoming.on('end', () => resolve(incoming.statusCode));
      });
      outgoing.on('error', reject); outgoing.end(JSON.stringify({ kind: 'runtime-error' }));
    })).toBe(403);
    expect(output).toHaveLength(before);
    const fixed = output.map(line => JSON.parse(line) as { msg: string; level: number });
    expect(fixed).toEqual([
      expect.objectContaining({ msg: 'frontend runtime error', level: 50 }),
      expect.objectContaining({ msg: 'frontend unhandled rejection', level: 50 }),
    ]);
    expect(logs.export()).not.toContain(secret);
    // 未知底层故障仍由全局处理器输出通用500；新路由不能把任意异常误当成事件成功。
    vi.spyOn(kernel.logger, 'error').mockImplementationOnce(() => { throw new Error(secret); });
    const failure = await post({ kind: 'runtime-error' });
    expect(failure.status).toBe(500);
    expect(await failure.text()).not.toContain(secret);
    expect(output.join('')).not.toContain(secret);
  } finally { vi.restoreAllMocks(); await server.close(); await kernel.dispose(); logs.close(); }
});
