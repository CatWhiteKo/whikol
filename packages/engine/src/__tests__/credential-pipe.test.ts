import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { expect, it, vi } from 'vitest';

it('真实桌面管道接受单厂商凭据及撤销，拒绝未知厂商和多余元组项', async () => {
  // 运行已构建入口，覆盖 Schema、管道解析与 Provider 管理的真实联动；不读取开发机凭据。
  const child = spawn(process.execPath, [fileURLToPath(new URL('../../dist/bin.js', import.meta.url))], {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: {
      SystemRoot: process.env.SystemRoot,
      PATH: process.env.PATH,
      WHIKOL_DESKTOP_PIPE: '1',
      WHIKOL_DB_PATH: ':memory:',
      WHIKOL_MEMORY_DB_PATH: ':memory:',
      WHIKOL_ENGINE_PORT: '0',
      // 显式本地模型列表绕过 Ollama 发现；本测试不向模型服务发送请求。
      WHIKOL_LOCAL_MODELS: 'pipe-fixture',
    },
  });
  const closed = once(child, 'close');
  let output = '';
  let errors = '';
  child.stdout.on('data', part => { output += String(part); });
  child.stderr.on('data', part => { errors += String(part); });
  try {
    await vi.waitFor(() => expect(output.includes('whikol engine listening')).toBe(true), { timeout: 10000 });
    const listening = output.split('\n').find(line => line.includes('whikol engine listening'))!;
    const { port } = JSON.parse(listening) as { port: number };
    const openaiEnabled = async () => {
      const response = await fetch(`http://127.0.0.1:${port}/plugins`);
      const body = await response.json() as { plugins: { id: string; enabled: boolean }[] };
      return body.plugins.find(plugin => plugin.id === 'openai')?.enabled;
    };
    const command = async (value: unknown, acknowledgement: string) => {
      const start = output.length;
      child.stdin.write(JSON.stringify(value) + '\n');
      // 失败断言只比较回执是否出现，避免在测试输出中泄露管道内容。
      await vi.waitFor(() => expect(output.slice(start).includes(acknowledgement + '\n')).toBe(true), { timeout: 5000 });
    };

    expect(await openaiEnabled()).toBe(false);
    await command([1, { openai: 'private-pipe-fixture' }], 'WHIKOL_CREDENTIAL 1 OK');
    expect(await openaiEnabled()).toBe(true);
    await command([2, { openai: null }], 'WHIKOL_CREDENTIAL 2 OK');
    expect(await openaiEnabled()).toBe(false);
    await command([3, { unsupported: 'private-pipe-fixture' }], 'WHIKOL_CREDENTIAL 0 ERROR');
    await command([4, { openai: 'private-pipe-fixture' }, 'extra'], 'WHIKOL_CREDENTIAL 0 ERROR');
    expect(await openaiEnabled()).toBe(false);
    expect((output + errors).includes('private-pipe-fixture')).toBe(false);
  } finally {
    // EOF 是宿主正常退出协议；超时才回收子进程，避免失败测试留下运行中的引擎。
    child.stdin.end();
    await Promise.race([closed, delay(3000).then(() => { if (child.exitCode === null) child.kill(); })]);
    await closed;
  }
}, 25000);
