import { Edit2, MessageSquare, Plus, Search, Settings, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Conversation } from '../../lib/engine-client.js';
import { useChatStore } from '../../stores/chat-store.js';

function groupByDate(conversations: Conversation[]) {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterdayStart = todayStart - 86_400_000;

  const groups: Record<'today' | 'yesterday' | 'older', Conversation[]> = {
    today: [],
    yesterday: [],
    older: [],
  };

  for (const conv of conversations) {
    const ts = new Date(conv.updatedAt).getTime();
    if (ts >= todayStart) groups.today.push(conv);
    else if (ts >= yesterdayStart) groups.yesterday.push(conv);
    else groups.older.push(conv);
  }
  return groups;
}

export function Sidebar({ onWorkflow, onChat, onMemory, onPlugins }: { onWorkflow: () => void; onChat: () => void; onMemory: () => void; onPlugins: () => void }) {
  const { t } = useTranslation();
  const {
    sidebarOpen,
    conversations,
    activeConversationId,
    createConversation,
    selectConversation,
    renameConversation,
    deleteConversation,
    setSettingsOpen,
  } = useChatStore();

  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter((c) => displayTitle(c.title, t('sidebar.new')).toLowerCase().includes(q));
  }, [conversations, query, t]);

  const grouped = useMemo(() => groupByDate(filtered), [filtered]);

  if (!sidebarOpen) return null;

  return (
    <aside className="flex h-full w-[280px] shrink-0 flex-col border-r border-[var(--border)] bg-[var(--bg-secondary)]">
      <div className="flex flex-col gap-2 p-3">
        <button
          type="button"
          onClick={() => { onChat(); void createConversation(); }}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent)] px-3 py-2 text-sm font-medium text-white transition hover:bg-[var(--accent-hover)]"
        >
          <Plus className="h-4 w-4" />
          <span>{t('sidebar.new')}</span>
        </button>
        <button type="button" onClick={onWorkflow} className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm hover:bg-[var(--bg-tertiary)]">{t('workflow:heading')}</button>
        <button type="button" onClick={onMemory} className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm hover:bg-[var(--bg-tertiary)]">{t('memory:title')}</button>
        <button type="button" onClick={onPlugins} className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm hover:bg-[var(--bg-tertiary)]">{t('plugins:title')}</button>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[var(--text-secondary)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('sidebar.search')}
            aria-label={t('sidebar.search')}
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-tertiary)] py-1.5 pl-8 pr-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-1">
        {(['today', 'yesterday', 'older'] as const).map((label) => {
          const items = grouped[label];
          if (items.length === 0) return null;
          return (
            <div key={label} className="mb-3">
              <div className="px-2 py-1 text-xs font-medium text-[var(--text-secondary)]">
                {t('sidebar.' + label)}
              </div>
              <div className="space-y-0.5">
                {items.map((conv) => {
                  const active = conv.id === activeConversationId;
                  return (
                    <div
                      key={conv.id}
                      className={`group flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition ${
                        active
                          ? 'bg-[var(--bg-tertiary)] text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <MessageSquare className="h-4 w-4 shrink-0" />
                      {editingId === conv.id ? (
                        <input
                          type="text"
                          autoFocus
                          value={draftTitle}
                          onChange={(e) => setDraftTitle(e.target.value)}
                          onBlur={() => {
                            void renameConversation(conv.id, draftTitle);
                            setEditingId(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              void renameConversation(conv.id, draftTitle);
                              setEditingId(null);
                            } else if (e.key === 'Escape') {
                              setEditingId(null);
                            }
                          }}
                          className="min-w-0 flex-1 rounded bg-[var(--bg-primary)] px-1.5 py-0.5 text-sm text-[var(--text-primary)] focus:outline-none"
                        />
                      ) : (
                        <button
                          type="button"
                          onClick={() => { onChat(); void selectConversation(conv.id); }}
                          className="min-w-0 flex-1 truncate text-left"
                        >
                          {displayTitle(conv.title, t('sidebar.new'))}
                        </button>
                      )}
                      <div className="hidden shrink-0 items-center gap-1 group-hover:flex">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(conv.id);
                            setDraftTitle(displayTitle(conv.title, t('sidebar.new')));
                          }}
                          className="rounded p-1 hover:bg-[var(--bg-primary)]"
                          aria-label={t('sidebar.rename')}
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteConversation(conv.id)}
                          className="rounded p-1 hover:bg-[var(--bg-primary)] hover:text-red-400"
                          aria-label={t('sidebar.remove')}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <div className="border-t border-[var(--border)] p-2">
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-[var(--text-secondary)] transition hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
        >
          <Settings className="h-4 w-4" />
          <span>{t('settings.title')}</span>
        </button>
      </div>
    </aside>
  );
}

// 旧版没有单独的默认标题字段，按已有默认值识别，无需改写对话数据。
function displayTitle(title: string, defaultTitle: string) {
  return ['新对话', 'New conversation', 'New Conversation'].includes(title) ? defaultTitle : title;
}
