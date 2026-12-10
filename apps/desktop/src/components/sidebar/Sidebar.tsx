import { Archive, MessageSquare, MoreHorizontal, Pin, Plus, Search, Settings } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { engineClient, type Conversation } from '../../lib/engine-client.js';
import { useChatStore } from '../../stores/chat-store.js';
import { ConversationMenu, type ConversationMenuTarget } from './ConversationMenu.js';

function groupByDate(conversations: Conversation[], now: Date) {
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  // 按本地日历计算昨天与周一，夏令时切换的日期可能只有 23 或 25 小时。
  const yesterdayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime();
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7).getTime();

  const groups: Record<'pinned' | 'today' | 'yesterday' | 'week' | 'older', Conversation[]> = {
    pinned: [],
    today: [],
    yesterday: [],
    week: [],
    older: [],
  };

  for (const conv of conversations) {
    const ts = new Date(conv.updatedAt).getTime();
    if (conv.pinned) groups.pinned.push(conv);
    else if (ts >= todayStart) groups.today.push(conv);
    else if (ts >= yesterdayStart) groups.yesterday.push(conv);
    else if (ts >= weekStart) groups.week.push(conv);
    else groups.older.push(conv);
  }
  return groups;
}

export function Sidebar({ onMarketplace, onWorkflow, onChat, onMemory, onPlugins }: { onMarketplace: () => void; onWorkflow: () => void; onChat: () => void; onMemory: () => void; onPlugins: () => void }) {
  const { t } = useTranslation();
  const {
    sidebarOpen,
    conversations,
    activeConversationId,
    createConversation,
    selectConversation,
    renameConversation,
    updateConversationMetadata,
    deleteConversation,
    undoDeleteConversation,
    deletedConversationToken,
    conversationMutationPending,
    messageMutationPending,
    isStreaming,
    setSettingsOpen,
  } = useChatStore();

  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [confirming, setConfirming] = useState<Conversation | null>(null);
  const confirmation = useRef<HTMLDialogElement>(null);
  const confirmationOrigin = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!confirming || !sidebarOpen) return;
    const node = confirmation.current;
    // 确认层独立进入原生模态栈，宽屏也必须阻止键盘穿透；不能借用窄屏抽屉的按键边界。
    node?.showModal();
    const origin = confirmationOrigin.current;
    return () => {
      node?.close();
      if (origin?.isConnected) origin.focus();
      else if (useChatStore.getState().sidebarOpen) drawerRoot.current?.querySelector<HTMLElement>('aside button:not(:disabled)')?.focus();
      else document.querySelector<HTMLElement>('[data-whikol-sidebar-trigger]')?.focus();
    };
  }, [confirming, sidebarOpen]);
  const [menu, setMenu] = useState<ConversationMenuTarget | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const [archivedView, setArchivedView] = useState(false);
  const [metadataFailed, setMetadataFailed] = useState(false);
  const drawerRoot = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(() => globalThis.matchMedia?.('(max-width: 799px)').matches ?? false);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 799px)');
    const update = () => setNarrow(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useLayoutEffect(() => {
    if (!sidebarOpen || !narrow) return;
    const root = drawerRoot.current!;
    const background = document.querySelector<HTMLElement>('[data-whikol-main]');
    // 视觉遮罩不能阻止键盘与辅助技术进入聊天；只隔离主区，保留设置等顶层模态入口。
    if (background) background.inert = true;
    const first = () => root.querySelector<HTMLElement>('aside button:not(:disabled)');
    if (!root.contains(document.activeElement)) first()?.focus();
    const guardFocus = (event: FocusEvent) => {
      const target = event.target as Element;
      if (root.contains(target) || target.closest('dialog[open], [role="menu"], [role="alertdialog"]')) return;
      first()?.focus();
    };
    document.addEventListener('focusin', guardFocus);
    return () => {
      document.removeEventListener('focusin', guardFocus);
      if (background) background.inert = false;
      // 设置接管焦点时不能抢回背景；普通收起则回到明确的侧栏触发按钮。
      if (!useChatStore.getState().settingsOpen) document.querySelector<HTMLElement>('[data-whikol-sidebar-trigger]')?.focus();
    };
  }, [sidebarOpen, narrow]);
  useEffect(() => { if (!sidebarOpen) { setMenu(null); setConfirming(null); } }, [sidebarOpen]);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const update = () => {
      const date = new Date();
      setNow(date);
      clearTimeout(timer);
      timer = setTimeout(update, new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime() - date.getTime());
    };
    update();
    window.addEventListener('focus', update);
    return () => { clearTimeout(timer); window.removeEventListener('focus', update); };
  }, []);

  const normalizedQuery = query.trim();
  const [search, setSearch] = useState({ query: '', archived: false, results: [] as Conversation[], pending: false, failed: false });
  useEffect(() => {
    if ((!normalizedQuery && !archivedView) || !sidebarOpen) return;
    const controller = new AbortController();
    setSearch({ query: normalizedQuery, archived: archivedView, results: [], pending: true, failed: false });
    // 输入防抖减少全文扫描；撤销旧请求后，迟到的结果不能覆盖用户的新查询。
    const timer = setTimeout(() => {
      void engineClient.listConversations({ query: normalizedQuery, includeArchived: archivedView, signal: controller.signal }).then(
        (results) => {
          if (!controller.signal.aborted) setSearch({ query: normalizedQuery, archived: archivedView, results: archivedView ? results.filter(item => item.archived) : results, pending: false, failed: false });
        },
        () => {
          if (!controller.signal.aborted) setSearch({ query: normalizedQuery, archived: archivedView, results: [], pending: false, failed: true });
        },
      );
    }, normalizedQuery ? 200 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [normalizedQuery, sidebarOpen, conversations, archivedView]);
  const remoteList = Boolean(normalizedQuery) || archivedView;
  const matchingRequest = search.query === normalizedQuery && search.archived === archivedView;
  const filtered = remoteList ? (matchingRequest ? search.results : []) : conversations;
  const searching = remoteList && (!matchingRequest || search.pending);

  const grouped = useMemo(() => groupByDate(filtered, now), [filtered, now]);
  const mutationDisabled = conversationMutationPending || messageMutationPending || isStreaming;

  if (!sidebarOpen) return null;
  // 窄屏抽屉覆盖聊天区，进入会话后应把空间归还给消息和输入框。
  const closeDrawer = () => {
    if (window.matchMedia('(max-width: 799px)').matches) useChatStore.getState().toggleSidebar();
  };

  return (
    <div ref={drawerRoot} data-whikol-sidebar-drawer={narrow ? '' : undefined} role={narrow ? 'dialog' : undefined}
      aria-modal={narrow ? true : undefined} aria-label={narrow ? t('desktopChat:sidebar') : undefined} className="contents"
      onKeyDown={event => {
        if (!narrow || event.defaultPrevented || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
        if (event.key === 'Escape' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
          event.preventDefault(); event.stopPropagation();
          if (confirming) setConfirming(null);
          else if (editingId) setEditingId(null);
          else closeDrawer();
        } else if (event.key === 'Tab') {
          const boundary = event.currentTarget.querySelector<HTMLElement>('[role="alertdialog"]') ?? event.currentTarget;
          const controls = [...boundary.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [tabindex]')]
            .filter(node => node.tabIndex >= 0 && !node.matches(':disabled') && node.getClientRects().length > 0);
          const first = controls[0], last = controls.at(-1);
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }
      }}>
    <button type="button" tabIndex={-1} aria-label={t('desktopChat:sidebar')} onClick={closeDrawer} className="fixed inset-0 z-20 bg-black/40 min-[800px]:hidden" />
    <aside className="flex h-full w-[280px] max-w-[85vw] shrink-0 flex-col border-r border-[var(--border)] bg-[var(--bg-secondary)] max-[799px]:fixed max-[799px]:inset-y-0 max-[799px]:left-0 max-[799px]:z-30">
      <div className="flex flex-col gap-2 p-3">
        <button
          type="button"
          onClick={() => { onChat(); closeDrawer(); void createConversation(); }}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--accent-fill)] px-3 py-2 text-sm font-medium text-white transition hover:bg-[var(--accent-fill-hover)]"
        >
          <Plus className="h-4 w-4" />
          <span>{t('sidebar.new')}</span>
        </button>
        <button type="button" onClick={() => { closeDrawer(); onWorkflow(); }} className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm hover:bg-[var(--bg-tertiary)]">{t('workflow:heading')}</button>
        <button type="button" onClick={() => { closeDrawer(); onMemory(); }} className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm hover:bg-[var(--bg-tertiary)]">{t('memory:title')}</button>
        <button type="button" onClick={() => { closeDrawer(); onPlugins(); }} className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm hover:bg-[var(--bg-tertiary)]">{t('plugins:title')}</button>

        <button type="button" onClick={() => { closeDrawer(); onMarketplace(); }} className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm hover:bg-[var(--bg-tertiary)]">{t('plugins:market')}</button>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[var(--text-secondary)]" />
          <input
            type="text"
            data-whikol-search
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('sidebar.search')}
            aria-label={t('sidebar.search')}
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-tertiary)] py-1.5 pl-8 pr-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none"
          />
        </div>
        <button type="button" aria-pressed={archivedView}
          onClick={() => { setArchivedView(value => !value); setMenu(null); setEditingId(null); }}
          className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${archivedView ? 'bg-[var(--bg-tertiary)] text-[var(--text-primary)]' : 'text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]'}`}>
          <Archive aria-hidden="true" className="h-4 w-4" />{t(archivedView ? 'sidebar.backToConversations' : 'sidebar.archivedView')}
        </button>
        {remoteList && <p role={matchingRequest && search.failed ? 'alert' : 'status'} className="text-xs text-[var(--text-secondary)]">
          {searching ? t('sidebar.searching') : search.failed ? t('sidebar.searchError') : filtered.length === 0 ? t(archivedView && !normalizedQuery ? 'sidebar.noArchived' : 'sidebar.noResults') : ''}
        </p>}
        {metadataFailed && <p role="alert" className="text-xs text-red-700 dark:text-red-400">{t('sidebar.updateError')}</p>}
        {deletedConversationToken && <button type="button" disabled={conversationMutationPending}
          title={t('sidebar.undoDeleteHelp')}
          onClick={() => { void undoDeleteConversation(); }}
          className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm disabled:opacity-50">
          {t('sidebar.undoDelete')}
        </button>}
      </div>

      <div className="flex-1 overflow-y-auto px-2 py-1">
        {(['pinned', 'today', 'yesterday', 'week', 'older'] as const).map((label) => {
          const items = grouped[label];
          if (items.length === 0) return null;
          return (
            <div key={label} role="group" aria-label={t('sidebar.' + label)} className="mb-3">
              <div className="px-2 py-1 text-xs font-medium text-[var(--text-secondary)]">
                {t('sidebar.' + label)}
              </div>
              <div className="space-y-0.5">
                {items.map((conv) => {
                  const active = conv.id === activeConversationId;
                  return (
                    <div
                      key={conv.id}
                      data-conversation-id={conv.id}
                      onContextMenu={event => {
                        if ((event.target as Element).closest('input')) return;
                        event.preventDefault();
                        const origin = event.currentTarget.querySelector<HTMLButtonElement>('[data-conversation-more]')!;
                        setMenu({ conversation: conv, x: event.clientX, y: event.clientY, origin });
                      }}
                      onKeyDown={event => {
                        if (event.nativeEvent.isComposing || (event.target as Element).closest('input')) return;
                        if (event.key === 'ContextMenu' || event.key === 'F10' && event.shiftKey) {
                          event.preventDefault();
                          const origin = event.currentTarget.querySelector<HTMLButtonElement>('[data-conversation-more]')!;
                          const rect = origin.getBoundingClientRect();
                          setMenu({ conversation: conv, x: rect.left, y: rect.bottom, origin });
                        }
                      }}
                      className={`group flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm transition ${
                        active
                          ? 'bg-[var(--bg-tertiary)] text-[var(--text-primary)]'
                          : 'text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {conv.pinned ? <Pin aria-label={t('sidebar.pinned')} className="h-4 w-4 shrink-0" /> : <MessageSquare aria-hidden="true" className="h-4 w-4 shrink-0" />}
                      {editingId === conv.id ? (
                        <input
                          type="text"
                          autoFocus
                          aria-label={t('sidebar.rename')}
                          value={draftTitle}
                          onChange={(e) => setDraftTitle(e.target.value)}
                          onBlur={() => {
                            void renameConversation(conv.id, draftTitle);
                            setEditingId(null);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                              e.currentTarget.blur();
                            } else if (e.key === 'Escape') {
                              setEditingId(null);
                            }
                          }}
                          className="min-w-0 flex-1 rounded bg-[var(--bg-primary)] px-1.5 py-0.5 text-sm text-[var(--text-primary)] focus:outline-none"
                        />
                      ) : archivedView ? <span className="min-w-0 flex-1 truncate">{displayTitle(conv.title, t('sidebar.new'))}</span> : (
                        <button
                          type="button"
                          onClick={() => { onChat(); closeDrawer(); void selectConversation(conv.id); }}
                          className="min-w-0 flex-1 truncate text-left"
                        >
                          {displayTitle(conv.title, t('sidebar.new'))}
                        </button>
                      )}
                      <div className="flex shrink-0 items-center">
                        <button
                          type="button"
                          data-conversation-more
                          aria-haspopup="menu" aria-expanded={menu?.conversation.id === conv.id}
                          aria-controls={menu?.conversation.id === conv.id ? 'conversation-menu' : undefined}
                          onClick={event => {
                            const rect = event.currentTarget.getBoundingClientRect();
                            setMenu({ conversation: conv, x: rect.left, y: rect.bottom, origin: event.currentTarget });
                          }}
                          className="rounded p-1.5 hover:bg-[var(--bg-primary)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"
                          aria-label={t('sidebar.more', { title: displayTitle(conv.title, t('sidebar.new')) })}
                        >
                          <MoreHorizontal aria-hidden="true" className="h-4 w-4" />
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
          onClick={() => { closeDrawer(); setSettingsOpen(true); }}
          className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm text-[var(--text-secondary)] transition hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
        >
          <Settings className="h-4 w-4" />
          <span>{t('settings.title')}</span>
        </button>
      </div>
    </aside>
    {menu && <ConversationMenu target={menu} close={closeMenu} disabled={mutationDisabled}
      rename={() => { setEditingId(menu.conversation.id); setDraftTitle(displayTitle(menu.conversation.title, t('sidebar.new'))); }}
    remove={() => { confirmationOrigin.current = menu.origin; setConfirming(menu.conversation); }}
      update={patch => { void updateConversationMetadata(menu.conversation.id, patch).then(success => setMetadataFailed(!success)); }} />}
    {confirming && createPortal(<dialog ref={confirmation} role="alertdialog" aria-modal="true" aria-labelledby="confirm-delete-title"
      onCancel={event => { event.preventDefault(); event.stopPropagation(); setConfirming(null); }}
      onKeyDown={event => {
        if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
        // 确认层消费 Escape/Tab，避免 React portal 冒泡到抽屉或停止背景生成的全局快捷键。
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setConfirming(null); }
        if (event.key === 'Tab') {
          const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
          if (event.shiftKey && document.activeElement === buttons[0]) { event.preventDefault(); buttons.at(-1)?.focus(); }
          else if (!event.shiftKey && document.activeElement === buttons.at(-1)) { event.preventDefault(); buttons[0]?.focus(); }
          event.stopPropagation();
        }
      }}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] max-w-md rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-5 text-[var(--text-primary)] backdrop:bg-black/50">
        <p id="confirm-delete-title">{t('sidebar.confirmDelete', { title: displayTitle(confirming.title, t('sidebar.new')) })}</p>
        <div className="mt-4 flex justify-end gap-3">
          <button autoFocus type="button" onClick={() => setConfirming(null)}>{t('sidebar.cancel')}</button>
          <button type="button" disabled={mutationDisabled} onClick={() => { void deleteConversation(confirming.id).then(() => setConfirming(null)); }}>{t('sidebar.remove')}</button>
        </div>
    </dialog>, document.body)}</div>
  );
}

// 旧版没有单独的默认标题字段，按已有默认值识别，无需改写对话数据。
function displayTitle(title: string, defaultTitle: string) {
  return ['新对话', 'New conversation', 'New Conversation'].includes(title) ? defaultTitle : title;
}
