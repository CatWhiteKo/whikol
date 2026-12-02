import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => ({
  // 测试服务与正在运行的桌面原型可同时预构建各自的依赖。
  cacheDir: mode === 'e2e' ? 'node_modules/.vite-e2e' : undefined,
  plugins: [react(), tailwindcss()],
  // 避免首次 WebView 加载后才发现 Shell 依赖并触发页面重载。
  // Rust 的 target 中也会产生 HTML；仅扫描真实前端入口，避免打包产物污染依赖发现。
  optimizeDeps: { entries: ['index.html'], include: ['@tauri-apps/plugin-shell'] },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
  },
}));
