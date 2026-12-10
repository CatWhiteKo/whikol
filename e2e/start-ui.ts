import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { createServer as CreateServer } from '../apps/desktop/node_modules/vite/dist/node/index.js';

export default async function startUI() {
  const root = fileURLToPath(new URL('../apps/desktop/', import.meta.url));
  const desktopRequire = createRequire(new URL('../apps/desktop/package.json', import.meta.url));
  const { createServer } = await import(pathToFileURL(desktopRequire.resolve('vite')).href) as { createServer: typeof CreateServer };
  // 测试服务自动选择空闲端口。测试结束直接关闭服务，避免 Windows 遗留开发进程。
  const server = await createServer({ root, mode: 'e2e', server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false } });
  let ready = false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      (async () => {
        await server.listen();
        // 监听成功不代表模块图已经转换；先完成静态导入爬取，避免冷转换占用首轮导航预算。
        await server.environments.client.warmupRequest('/src/main.tsx');
        await server.environments.client.waitForRequestsIdle();
      })(),
      // 就绪检查本身也有上限，不能把原来的导航超时变成无限期等待。
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error('测试界面模块预热超过 30 秒')), 30_000);
      }),
    ]);
    ready = true;
  } finally {
    clearTimeout(timeout);
    // globalSetup 失败时 Playwright 不会取得下面的清理函数，必须主动回收测试服务。
    if (!ready) await server.close();
  }
  const address = server.httpServer?.address();
  // 仅接受实际监听的 TCP 地址，避免未就绪或管道监听被当成有效测试 URL。
  if (!address || typeof address === 'string') throw new Error('测试界面未监听 TCP 端口');
  process.env.WHIKOL_E2E_URL = 'http://127.0.0.1:' + address.port;
  return () => server.close();
}

