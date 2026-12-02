import { createServer } from 'node:http';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { CrashReports } from '../crash-reports.js';

it('默认关闭，绑定同意的目标，上传脱敏 envelope，撤销后停止记录', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'whikol-crash-test-'));
  const packets: string[] = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    packets.push(body);
    res.end('{}');
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const addr = server.address();
    if (!addr || typeof addr === 'string') throw new Error('测试接收端不可用');
    const dsn = 'http://fixture@127.0.0.1:' + addr.port + '/1';
    const reports = new CrashReports(dir, '0.1.0', dsn);
    const error = new Error('private-marker');
    error.stack += '\n    at example (/private-marker/bin.js:17:8)';
    await reports.capture(error);
    expect(existsSync(join(dir, 'latest.json'))).toBe(false);
    const routes = reports.routes('fixture-token');
    const set = (mode: string, token: string) => routes.request('/', { method: 'PUT', headers: {
      authorization: 'Bearer ' + token, 'content-type': 'application/json',
    }, body: JSON.stringify({ mode }) });
    expect((await set('send', 'wrong')).status).toBe(403);
    expect((await set('local', 'fixture-token')).status).toBe(200);
    await reports.capture(error);
    expect(packets).toHaveLength(0);
    expect((await set('send', 'fixture-token')).status).toBe(200);
    await reports.capture(error);
    expect(packets).toHaveLength(1);
    expect(packets[0]).not.toContain('private-marker');
    expect(JSON.parse(packets[0].split('\n')[2]).stacktrace.frames).toContainEqual({ module: 'bin', lineno: 17, colno: 8 });
    expect(new CrashReports(dir, '0.1.0', dsn + '2').status().mode).toBe('local');
    expect((await set('off', 'fixture-token')).status).toBe(200);
    const saved = readFileSync(join(dir, 'latest.json'), 'utf8');
    await reports.capture(new Error('another error'));
    expect(readFileSync(join(dir, 'latest.json'), 'utf8')).toBe(saved);
    expect(packets).toHaveLength(1);
  } finally { server.close(); }
});
