import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect, it, vi } from 'vitest';

it.each([
  ['startup', 'engine startup failed'],
  ['exception', 'engine uncaught exception'],
  ['rejection', 'engine unhandled rejection'],
] as const)('真实引擎 %s 失败落盘固定事件，默认关闭的崩溃报告不泄露异常内容', async (mode, event) => {
  const root = mkdtempSync(join(tmpdir(), 'whikol-fatal-'));
  const trigger = join(root, 'trigger');
  const preload = join(root, 'fixture.mjs');
  const config = join(root, 'router.json');
  const marker = 'private-fatal-fixture';
  writeFileSync(config, marker);
  // 文件信号保证异常发生在引擎就绪以后，覆盖监听期异常而不是再次验证启动失败。
  writeFileSync(preload, `import { existsSync } from 'node:fs';
const timer = setInterval(() => {
  if (!existsSync(${JSON.stringify(trigger)})) return;
  clearInterval(timer);
  const error = new Error(${JSON.stringify(marker)});
  ${mode === 'exception' ? 'throw error;' : 'void Promise.reject(error);'}
}, 25);
timer.unref();`);
  const child = spawn(process.execPath, [
    ...(mode === 'startup' ? [] : ['--import', pathToFileURL(preload).href]),
    fileURLToPath(new URL('../../dist/bin.js', import.meta.url)),
  ], {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: {
      SystemRoot: process.env.SystemRoot,
      PATH: process.env.PATH,
      WHIKOL_DESKTOP_PIPE: '1',
      WHIKOL_DB_PATH: join(root, 'whikol.db'),
      WHIKOL_ENGINE_PORT: '0',
      WHIKOL_APP_VERSION: '0.1.0',
      WHIKOL_LOCAL_MODELS: 'fatal-fixture',
      ...(mode === 'startup' ? { WHIKOL_ROUTER_CONFIG: config } : {}),
    },
  });
  const closed = once(child, 'close');
  let output = '';
  child.stdout.on('data', data => { output += String(data); });
  child.stderr.on('data', data => { output += String(data); });
  try {
    if (mode !== 'startup') {
      await vi.waitFor(() => expect(output.includes('whikol engine listening')).toBe(true), { timeout: 10000 });
      writeFileSync(trigger, 'ready');
    }
    // 退出码和落盘文件均来自真实子进程，不能用 stderr 的固定提示代替验收。
    expect(await Promise.race([closed, delay(10000).then(() => 'timeout')])).toEqual([1, null]);
    const logDir = join(root, 'logs');
    const saved = readdirSync(logDir).map(name => readFileSync(join(logDir, name), 'utf8')).join('');
    const records = saved.trim().split('\n').map(line => JSON.parse(line) as { msg: string; level: number });
    expect(records.filter(record => record.msg === event && record.level === 60)).toHaveLength(1);
    expect((saved + output).includes(marker)).toBe(false);
    expect(saved.includes(root)).toBe(false);
    expect(existsSync(join(root, 'diagnostics', 'latest.json'))).toBe(false);
  } finally {
    // 失败分支才终止夹具；正常分支已经以实际状态码退出，不触碰桌面实例。
    if (child.exitCode === null) child.kill();
    await closed;
  }
}, 25000);
