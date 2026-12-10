import { lazy, useEffect, useLayoutEffect } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';
import { getLanguagePreference, setLanguagePreference, watchLanguage } from './i18n.js';
import { watchPreferences } from './lib/preferences.js';
import { ChatView } from './components/chat/ChatView.js';
import { SettingsModal } from './components/settings/SettingsModal.js';
import { Sidebar } from './components/sidebar/Sidebar.js';
import { DeferredContent } from './components/common/DeferredContent.js';
import { useChatStore, watchSystemTheme } from './stores/chat-store.js';
import { scheduleUpdateChecks, useUpdateStore } from './stores/update-store.js';
import { installAppShortcuts } from './lib/shortcuts.js';
import { watchSidebarLayout } from './lib/sidebar-layout.js';

// 非聊天页面只在实际导航时加载，不能让工作流拖拽或市场依赖占据空白聊天的首屏。
const WorkflowView = lazy(() => import('./components/workflow/WorkflowView.js').then(module => ({ default: module.WorkflowView })));
const MemoryView = lazy(() => import('./components/memory/MemoryView.js').then(module => ({ default: module.MemoryView })));
const MarketplaceView = lazy(() => import('./components/plugins/MarketplaceView.js').then(module => ({ default: module.MarketplaceView })));
const PluginsView = lazy(() => import('./components/plugins/PluginsView.js').then(module => ({ default: module.PluginsView })));

export default function App() {
  const { loadInitial, refreshConversations } = useChatStore();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => {
    const refresh = () => { void refreshConversations().catch((cause: unknown) => console.warn('Conversation refresh failed', cause)); };
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [refreshConversations]);

  useEffect(watchLanguage, []);
  useEffect(() => watchPreferences(({ theme, language }) => {
    const state = useChatStore.getState();
    if (theme && state.themePreference !== theme) state.setTheme(theme, false);
    if (language && getLanguagePreference() !== language) setLanguagePreference(language, false);
  }), []);
  useLayoutEffect(watchSystemTheme, []);
  useLayoutEffect(watchSidebarLayout, []);
  const updateMode = useUpdateStore((state) => state.mode);
  useEffect(() => scheduleUpdateChecks(updateMode), [updateMode]);

  useEffect(() => {
    // Tauri 窗口可能先于独立引擎就绪，等待服务启动后自动恢复聊天入口。
    let mounted = true;
    let retry: ReturnType<typeof setTimeout>;
    const connect = async () => {
      await loadInitial();
      if (mounted && useChatStore.getState().engineHealthy) window.dispatchEvent(new Event('whikol-engine-ready'));
      if (mounted && !useChatStore.getState().engineHealthy) retry = setTimeout(() => void connect(), 2000);
    };
    void connect();
    return () => { mounted = false; clearTimeout(retry); };
  }, [loadInitial]);

  // 路由同时决定页面与聊天快捷键作用域，避免导航状态出现两个真源。
  useEffect(() => installAppShortcuts({ openChat: () => navigate('/'), isChat: pathname === '/' }), [navigate, pathname]);

  return (
    <div className="flex h-full w-full overflow-hidden">
      <Sidebar onMarketplace={() => navigate('/marketplace')} onWorkflow={() => navigate('/workflow')} onChat={() => navigate('/')} onMemory={() => navigate('/memory')} onPlugins={() => navigate('/plugins')} />
      <div data-whikol-main className="flex min-w-0 flex-1">
        <DeferredContent key={pathname}>
        <Routes>
          <Route path="/" element={<ChatView />} />
          <Route path="/workflow" element={<WorkflowView back={() => navigate('/')} />} />
          <Route path="/memory" element={<MemoryView back={() => navigate('/')} />} />
          <Route path="/marketplace" element={<MarketplaceView back={() => navigate('/')} />} />
          <Route path="/plugins" element={<PluginsView back={() => navigate('/')} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </DeferredContent>
      </div>
      <SettingsModal />
    </div>
  );
}
