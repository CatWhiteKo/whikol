import { useEffect } from 'react';
import { watchLanguage } from './i18n.js';
import { ChatView } from './components/chat/ChatView.js';
import { SettingsModal } from './components/settings/SettingsModal.js';
import { Sidebar } from './components/sidebar/Sidebar.js';
import { WorkflowView } from './components/workflow/WorkflowView.js';
import { MemoryView } from './components/memory/MemoryView.js';
import { PluginsView } from './components/plugins/PluginsView.js';
import { useChatStore } from './stores/chat-store.js';
import { scheduleUpdateChecks, useUpdateStore } from './stores/update-store.js';

export default function App() {
  const { loadInitial, refreshConversations, toggleSidebar, createConversation, toggleTheme, page, setPage } = useChatStore();
  useEffect(() => {
    const refresh = () => { void refreshConversations().catch((cause: unknown) => console.warn('Conversation refresh failed', cause)); };
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [refreshConversations]);

  useEffect(watchLanguage, []);
  const updateMode = useUpdateStore((state) => state.mode);
  useEffect(() => scheduleUpdateChecks(updateMode), [updateMode]);

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        toggleSidebar();
      } else if (mod && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setPage('chat');
        void createConversation();
      } else if (mod && e.shiftKey && e.key.toLowerCase() === 't') {
        e.preventDefault();
        toggleTheme();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleSidebar, createConversation, toggleTheme, setPage]);

  return (
    <div className="flex h-full w-full overflow-hidden">
      <Sidebar onWorkflow={() => setPage('workflow')} onChat={() => setPage('chat')} onMemory={() => setPage('memory')} onPlugins={() => setPage('plugins')} />
      {page === 'chat' && <ChatView />}
      {page === 'workflow' && <WorkflowView back={() => setPage('chat')} />}
      {page === 'memory' && <MemoryView back={() => setPage('chat')} />}
      {page === 'plugins' && <PluginsView back={() => setPage('chat')} />}
      <SettingsModal />
    </div>
  );
}
