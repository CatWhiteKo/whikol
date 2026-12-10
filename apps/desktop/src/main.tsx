import { StrictMode, useLayoutEffect } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router';
import App from './App.js';
import { engineClient } from './lib/engine-client.js';
import { installFrontendLogs } from './lib/frontend-logs.js';
import './styles/index.css';

function StartupFrame() {
  useLayoutEffect(() => {
    if (!isTauri()) return;
    // React 提交后等待一次浏览器绘制机会，再通知宿主。原生单调时钟覆盖 IPC 返回前的延迟。
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        void invoke('mark_first_ui_frame').catch(() => console.warn('未能记录首次渲染耗时'));
      });
    });
    return () => cancelAnimationFrame(frame);
  }, []);
  return null;
}

// 在 React 启动前安装一次，避免 StrictMode effect 重装监听器或读取/上传原始异常。
installFrontendLogs({ target: window, send: (kind, signal) => engineClient.frontendEvent(kind, signal) });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* 静态桌面资源没有服务端路由回退，使用 hash 保证页面刷新仍能加载入口。 */}
    <HashRouter><App /></HashRouter>
    <StartupFrame />
  </StrictMode>,
);
