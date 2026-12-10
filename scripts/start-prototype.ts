import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const pnpm = process.env.npm_execpath;
if (!pnpm) throw new Error('请从项目根目录运行 pnpm prototype');

// 桌面端固定连接此端口，避免演示消息进入另一个已经打开的引擎。
const probe = createServer();
await new Promise<void>((resolve, reject) => {
  probe.once('error', cause => reject(new Error('无法使用本机端口 19831，请先退出占用它的程序。', { cause })));
  probe.listen(19831, '127.0.0.1', () => probe.close(error => error ? reject(error) : resolve()));
});

// 使用独立的子进程环境，演示入口无需读取用户已有的云模型与同步配置。
const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (/^(WHIKOL_|ANTHROPIC_API_KEY$|OPENAI_API_KEY$|DEEPSEEK_API_KEY$|GEMINI_API_KEY$)/i.test(key)) delete env[key];
}
env.WHIKOL_DEMO_MODE = '1';

function run(args: string[]) {
  const child = spawn(process.execPath, [pnpm!, ...args], { cwd: root, env, stdio: 'inherit' });
  return new Promise<void>((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`pnpm ${args.join(' ')} 已退出（${signal ?? code}）`));
    });
  });
}

// Tauri 在开发模式下从引擎 dist 启动，需要先构建它及其工作区依赖。
await run(['turbo', 'build', '--filter=@whikol/engine...', '--output-logs=errors-only']);
await run(['--filter', '@whikol/desktop', 'tauri', 'dev']);
