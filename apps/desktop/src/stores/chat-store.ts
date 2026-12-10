import { create } from 'zustand';
import { queuePreference } from '../lib/preferences.js';
import i18n from '../i18n.js';
import {
  engineClient,
  ConversationUndoError,
  type ChatMessage,
  type ContentPart,
  type Agent,
  type Conversation,
  type ProviderInfo,
  type RouteStrategy,
} from '../lib/engine-client.js';

export type Theme = 'dark' | 'light';
type ThemePreference = Theme | 'system';

function resolveTheme(preference: ThemePreference): Theme {
  if (preference !== 'system') return preference;
  return globalThis.matchMedia?.('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

interface ChatState {
  theme: Theme;
  themePreference: ThemePreference;
  sidebarOpen: boolean;
  settingsOpen: boolean;
  engineHealthy: boolean;
  loadingHistory: boolean;
  providers: ProviderInfo[];
  selectedProviderId: string;
  selectedModelId: string;
  routeStrategy?: RouteStrategy;
  conversations: Conversation[];
  activeConversationId: string | null;
  agents: Agent[];
  draftAgentId?: string;
  refreshAgents: () => Promise<void>;
  bindAgent: (agentId?: string) => Promise<void>;
  messages: ChatMessage[];
  isStreaming: boolean;
  error: string | null;
  stopFn: (() => void) | null;
  deletedConversationToken: string | null;
  conversationMutationPending: boolean;
  messageMutationPending: boolean;

  setTheme: (preference: ThemePreference, sync?: boolean) => void;
  toggleTheme: () => void;
  toggleSidebar: () => void;
  setSettingsOpen: (open: boolean) => void;
  setModel: (providerId: string, modelId: string, strategy?: RouteStrategy) => void;
  loadInitial: () => Promise<void>;
  refreshConversations: () => Promise<void>;
  createConversation: (title?: string) => Promise<void>;
  selectConversation: (id: string) => Promise<void>;
  renameConversation: (id: string, title: string) => Promise<void>;
  updateConversationMetadata: (id: string, patch: { pinned?: boolean; archived?: boolean }) => Promise<boolean>;
  deleteConversation: (id: string) => Promise<void>;
  undoDeleteConversation: () => Promise<void>;
  sendMessage: (text: string, attachments?: ContentPart[]) => Promise<void>;
  regenerate: (messageId: string, providerId: string, model: string) => void;
  editMessage: (messageId: string, text: string) => void;
  deleteMessage: (messageId: string) => Promise<boolean>;
  openResult: (conversationId: string) => Promise<void>;
  stopStreaming: () => void;
}

const savedTheme = localStorage.getItem('whikol.theme');
const initialPreference = savedTheme === 'light' || savedTheme === 'system' ? savedTheme : 'dark';
let historyRequest = 0;


export const useChatStore = create<ChatState>((set, get) => ({
  theme: resolveTheme(initialPreference),
  themePreference: initialPreference,
  sidebarOpen: !globalThis.matchMedia?.('(max-width: 799px)').matches,
  settingsOpen: false,
  engineHealthy: false,
  loadingHistory: false,
  providers: [],
  selectedProviderId: 'auto',
  selectedModelId: '',
  conversations: [],
  activeConversationId: null,
  agents: [],
  deletedConversationToken: null,
  conversationMutationPending: false,
  messageMutationPending: false,
  refreshAgents: async () => {
    const agents = await engineClient.listAgents();
    const ids = new Set(agents.map((agent) => agent.id));
    set((state) => ({
      agents,
      draftAgentId: state.draftAgentId && ids.has(state.draftAgentId) ? state.draftAgentId : undefined,
      conversations: state.conversations.map((c) => c.agentId && !ids.has(c.agentId) ? { ...c, agentId: undefined } : c),
    }));
  },
  bindAgent: async (agentId) => {
    const id = get().activeConversationId;
    if (id) {
      const conversation = await engineClient.updateConversation(id, { agentId: agentId ?? null });
      set((state) => ({ conversations: state.conversations.map((c) => c.id === id ? conversation : c) }));
    } else {
      set({ draftAgentId: agentId });
    }
    // 应用角色时启用其默认模型，用户之后仍可指定不同模型。
    if (agentId && get().activeConversationId === id) get().setModel('auto', '');
  },
  messages: [],
  isStreaming: false,
  error: null,
  stopFn: null,

  setTheme: (preference, sync = true) => {
    const theme = resolveTheme(preference);
    localStorage.setItem('whikol.theme', preference);
    document.documentElement.setAttribute('data-theme', theme);
    set({ theme, themePreference: preference });
    if (sync) queuePreference({ theme: preference });
  },

  toggleTheme: () => {
    const next: Theme = get().theme === 'dark' ? 'light' : 'dark';
    get().setTheme(next);
  },

  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  setSettingsOpen: (open) => set({ settingsOpen: open }),

  setModel: (providerId, modelId, strategy) =>
    set({ selectedProviderId: providerId, selectedModelId: modelId, routeStrategy: strategy }),


  refreshConversations: async () => {
    const previous = get().conversations;
    const conversations = await engineClient.listConversations();
    // 等待期间本地可能刚新建或修改会话，应保留较新的列表。
    if (get().conversations === previous) set({ conversations });
  },

  loadInitial: async () => {
    try {
      await engineClient.health();
      const [providers, conversations, agents] = await Promise.all([
        engineClient.listProviders(),
        engineClient.listConversations(),
        engineClient.listAgents(),
      ]);
      // 演示 Provider 仅在原型启动方式下注册，首条消息应明确留在本机。
      const demo = providers.find((provider) => provider.id === 'demo' && provider.models.includes('whikol-demo'));
      set(state => ({
        engineHealthy: true,
        providers,
        conversations,
        agents,
        ...(demo && !get().activeConversationId
          ? {
              selectedProviderId: demo.id,
              selectedModelId: 'whikol-demo',
            }
          : state.selectedProviderId !== 'auto' && !providers.some(provider =>
              provider.id === state.selectedProviderId && provider.models.includes(state.selectedModelId))
            // 手动重启会清除边车进程内的凭据，不能继续向已失效的模型发请求。
            ? { selectedProviderId: 'auto', selectedModelId: '' }
            : {}),
      }));
      if (conversations[0] && !get().activeConversationId) {
        await get().selectConversation(conversations[0].id);
      }
    } catch {
      set({ engineHealthy: false });
    }
  },

  createConversation: async (title) => {
    const agentId = get().draftAgentId;
    const modelId = get().selectedProviderId === 'auto' ? undefined : get().selectedModelId;
    try {
      const conv = await engineClient.createConversation({
        agentId,
        title: title || i18n.t('desktopChat:newChat'),
        modelId,
      });
      set((s) => ({
        conversations: [conv, ...s.conversations],
        activeConversationId: conv.id,
        loadingHistory: false,
        draftAgentId: undefined,
        messages: [],
        error: null,
      }));
    } catch (cause) {
      // 创建失败时显示引擎错误，只有持久化成功的会话才能继续发送。
      set({ error: String(cause) });
    }
  },

  selectConversation: async (id) => {
    if (id === get().activeConversationId && get().isStreaming) return;
    if (get().conversations.find((c) => c.id === id)?.agentId) get().setModel('auto', '');
    const request = ++historyRequest;
    const empty: ChatMessage[] = [];
    set({ activeConversationId: id, messages: empty, loadingHistory: true, error: null });
    try {
      const messages = await engineClient.listMessages(id);
      // 同一会话也可能被连续重读；旧回执不能覆盖新历史或已开始显示的消息。
      if (request === historyRequest && get().activeConversationId === id && get().messages === empty) set({ messages, loadingHistory: false });
    } catch (cause) {
      if (request === historyRequest && get().activeConversationId === id && get().messages === empty) {
        set(current => ({ error: current.error ?? String(cause), loadingHistory: false }));
      }
    }
  },

  openResult: async (id) => {
    await get().selectConversation(id);
    const conversations = await engineClient.listConversations();
    set({ conversations });
  },

  regenerate: (messageId, providerId, model) => {
    const conversationId = get().activeConversationId;
    if (!conversationId || get().isStreaming || get().messageMutationPending) return;
    // 引擎按持久消息 ID 重建分支上下文；成功之前保持原会话可见。
    set({ isStreaming: true, error: null });
    const stopFn = engineClient.streamChat({ providerId, model, conversationId, regenerateFrom: messageId, messages: [] }, {
      onChunk: () => {},
      onRoute: () => {},
      onComplete: (result) => {
        set({ isStreaming: false, stopFn: null });
        if (result && get().activeConversationId === conversationId) {
          get().setModel(providerId, model);
          void get().openResult(result.conversationId).catch((error: unknown) => set({ error: String(error) }));
        }
      },
      onError: (error) => set({ isStreaming: false, stopFn: null, error }),
    });
    set({ stopFn });
  },

  editMessage: (messageId, text) => {
    const state = get();
    const original = state.messages.find(message => message.id === messageId);
    if (!state.activeConversationId || state.isStreaming || state.loadingHistory || state.messageMutationPending || state.conversationMutationPending || !state.engineHealthy) return;
    if (!original?.persisted || original.role !== 'user' || original.content.some(part => part.type !== 'text' && part.type !== 'image')) return;
    let replacedText = false;
    // 合并后的正文仍放在原首段正文的位置，不能把原先在问题前面的图片移到问题后。
    const content: ContentPart[] = original.content.flatMap((part): ContentPart[] => {
      if (part.type === 'image') return [part];
      if (replacedText) return [];
      replacedText = true;
      return text.trim() ? [{ type: 'text', text }] : [];
    });
    if (!replacedText && text.trim()) content.push({ type: 'text', text });
    if (content.length === 0) return;
    const { activeConversationId: conversationId, selectedProviderId: providerId, selectedModelId: model, routeStrategy: strategy } = state;
    // 编辑只提交目标与新内容；历史和角色由引擎读取，原会话不会被客户端改写。
    set({ isStreaming: true, error: null });
    const stopFn = engineClient.streamChat({ providerId, conversationId,
      ...(providerId === 'auto' ? { strategy } : { model }), editFrom: { messageId, content }, messages: [],
    }, {
      onChunk: () => {},
      onRoute: () => {},
      onComplete: result => {
        set({ isStreaming: false, stopFn: null });
        if (result && get().activeConversationId === conversationId) {
          void get().openResult(result.conversationId).catch((cause: unknown) => set({ error: String(cause) }));
        } else if (result) {
          // 原请求完成时用户可能已切换会话，只刷新列表，不抢回当前选择。
          void get().refreshConversations().catch((cause: unknown) => set({ error: String(cause) }));
        }
      },
      onError: error => set(current => ({ isStreaming: false, stopFn: null,
        ...(current.activeConversationId === conversationId ? { error } : {}),
      })),
    });
    set({ stopFn });
  },

  deleteMessage: async messageId => {
    const state = get();
    const conversationId = state.activeConversationId;
    if (!conversationId || state.isStreaming || state.loadingHistory || state.messageMutationPending || state.conversationMutationPending || !state.engineHealthy || !state.messages.some(message => message.id === messageId && message.persisted)) return false;
    set({ messageMutationPending: true, error: null });
    try {
      const messages = await engineClient.deleteMessage(conversationId, messageId);
      // 回执只属于发起会话；历史已刷新时只移除目标，不覆盖后来载入的其他消息。
      set(current => ({ messageMutationPending: false,
        ...(current.activeConversationId === conversationId ? {
          messages: current.messages === state.messages ? messages : current.messages.filter(message => message.id !== messageId),
        } : {}),
      }));
      // 删除已经成功，列表刷新失败不能把实际删除误报为未执行。
      void get().refreshConversations().catch((cause: unknown) => set({ error: String(cause) }));
      return true;
    } catch (cause) {
      set(current => ({ messageMutationPending: false,
        ...(current.activeConversationId === conversationId ? { error: String(cause) } : {}),
      }));
      return false;
    }
  },

  renameConversation: async (id, title) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    try {
      const updated = await engineClient.updateConversation(id, { title: trimmed });
      set((s) => ({
        conversations: s.conversations.map((c) => (c.id === id ? updated : c)),
      }));
    } catch (cause) {
      set({ error: String(cause) });
    }
  },

  updateConversationMetadata: async (id, patch) => {
    if (get().conversationMutationPending || get().messageMutationPending || get().isStreaming) return false;
    set({ conversationMutationPending: true });
    try {
      const updated = await engineClient.updateConversation(id, patch);
      // 归档仅改变列表可见性；恢复合并服务端实际记录，不回放旧列表或覆盖同时新建的会话。
      set(state => ({
        conversations: [...state.conversations.filter(item => item.id !== id), ...(updated.archived ? [] : [updated])]
          .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt)),
        error: null,
      }));
      if (updated.archived && get().activeConversationId === id) {
        const next = get().conversations[0];
        if (next) await get().selectConversation(next.id);
        else set({ activeConversationId: null, messages: [], loadingHistory: false });
      }
      return true;
    } catch (cause) {
      set({ error: String(cause) });
      return false;
    } finally {
      set({ conversationMutationPending: false });
    }
  },

  deleteConversation: async (id) => {
    if (get().conversationMutationPending || get().isStreaming || get().messageMutationPending) return;
    set({ conversationMutationPending: true });
    let token: string;
    try {
      token = await engineClient.deleteConversation(id);
    } catch (cause) {
      set({ error: String(cause), conversationMutationPending: false });
      return;
    }
    const wasActive = get().activeConversationId === id;
    set((s) => {
      const remaining = s.conversations.filter((c) => c.id !== id);
      const nextActive =
        s.activeConversationId === id ? (remaining[0]?.id ?? null) : s.activeConversationId;
      return {
        conversations: remaining,
        activeConversationId: nextActive,
        messages: s.activeConversationId === id ? [] : s.messages,
        deletedConversationToken: token,
        conversationMutationPending: false,
        error: null,
      };
    });
    const next = get().activeConversationId;
    if (wasActive && next) await get().selectConversation(next);
  },

  undoDeleteConversation: async () => {
    const token = get().deletedConversationToken;
    if (!token || get().conversationMutationPending) return;
    set({ conversationMutationPending: true });
    try {
      const restored = await engineClient.undoDeleteConversation(token);
      // 只合并恢复项，不回放旧列表、旧选择或旧消息，保留等待期间新建及同步的内容。
      set(state => ({
        conversations: restored.archived
          ? state.conversations.filter(item => item.id !== restored.id)
          : state.conversations.some(item => item.id === restored.id)
            ? state.conversations : [...state.conversations, restored].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt)),
        deletedConversationToken: null,
        conversationMutationPending: false,
        error: null,
      }));
    } catch (cause) {
      set({
        conversationMutationPending: false,
        ...(cause instanceof ConversationUndoError && cause.status === 404 ? { deletedConversationToken: null } : {}),
        error: String(cause),
      });
    }
  },

  sendMessage: async (text, attachments = []) => {
    const trimmed = text.trim();
    if ((!trimmed && !attachments.length) || get().isStreaming || get().loadingHistory || get().messageMutationPending) return;
    if (attachments.some(part => part.type !== 'text' && part.type !== 'image') ||
      (!trimmed && !attachments.some(part => part.type === 'image' || (part.type === 'text' && part.text.trim())))) {
      set({ error: i18n.t('desktopChat:invalidOutgoingMessage') });
      return;
    }
    // 异步创建会话期间仍可切换选择器，本轮沿用点击发送时的选择。
    const { selectedProviderId: providerId, selectedModelId, routeStrategy } = get();
    const automatic = providerId === 'auto';

    if (!get().activeConversationId) {
      // 首次发送须在创建期间占住发送状态，避免连续回车产生重复会话。
      set({ isStreaming: true });
      await get().createConversation(Array.from(trimmed).slice(0, 48).join(''));
    }

    const conversationId = get().activeConversationId;
    if (!conversationId) {
      set({ isStreaming: false });
      return;
    }
    const agentId = get().conversations.find((c) => c.id === conversationId)?.agentId;
    const userMsg: ChatMessage = {
      id: crypto.randomUUID(),
      role: 'user',
      content: [...(trimmed ? [{ type: 'text' as const, text: trimmed }] : []), ...attachments],
      createdAt: new Date().toISOString(),
    };
    const assistantMsgId = crypto.randomUUID();
    const assistantMsg: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: [],
      metadata: automatic ? undefined : { providerId, modelId: selectedModelId },
    };

    const nextMessages = [...get().messages, userMsg];
    set({
      messages: [...nextMessages, assistantMsg],
      isStreaming: true,
      error: null,
    });

    const stop = engineClient.streamChat(
      {
        providerId,
        conversationId,
        agentId,
        ...(automatic ? { strategy: routeStrategy } : { model: selectedModelId }),
        // 历史由引擎在锁内读取；客户端只提交本轮用户内容，不能回传助手或工具记录。
        messages: [userMsg],
      },
      {
        onRoute: ({ providerId, modelId, strategy }) => {
          // 回执属于本次回复，不能改写用户为下一轮选择的模型。
          set((s) => ({
            messages: s.messages.map((message) => message.id === assistantMsgId
              ? { ...message, metadata: { ...message.metadata, providerId, modelId, strategy } }
              : message),
          }));
        },
        onChunk: (chunk) => {
          if (chunk.type !== 'text_delta' && chunk.type !== 'tool_use' && chunk.type !== 'tool_result') return;
          set((s) => {
            // 用户切换会话后，原请求仍可能返回工具结果。
            if (s.activeConversationId !== conversationId || !s.messages.some((m) => m.id === assistantMsgId)) return s;
            const role = chunk.type === 'tool_result' ? 'tool' : 'assistant';
            const previous = s.messages.at(-1);
            // 保留协议角色边界，使下一轮能按模型要求重放工具消息。
            const append = previous?.role === role;
            const message: ChatMessage = append ? previous : { id: crypto.randomUUID(), role, content: [] };
            const content = [...message.content];
            const last = content.at(-1);
            if (chunk.type !== 'text_delta') content.push(chunk);
            else if (last?.type === 'text') content[content.length - 1] = { type: 'text', text: last.text + chunk.text };
            else content.push({ type: 'text', text: chunk.text });
            return { messages: [...(append ? s.messages.slice(0, -1) : s.messages), { ...message, content }] };
          });
        },
        onComplete: (result) => {
          set((state) => {
            const messages = [...state.messages];
            if (result?.message?.id && state.activeConversationId === conversationId) {
              // 多轮工具调用会生成多条 assistant 消息；完成回执只指向最后一条。
              const last = messages.at(-1);
              if (last?.role === 'assistant') messages[messages.length - 1] = {
                ...last, ...result.message, persisted: true, metadata: { ...last.metadata, ...result.message.metadata },
              };
            }
            return { messages, isStreaming: false, stopFn: null };
          });
          if (result?.message?.id && get().activeConversationId === conversationId) {
            const completedMessages = get().messages;
            // 用户消息与工具轮次的 ID 由存储生成；完成后回读，后续编辑/删除必须使用真实 ID。
            void engineClient.listMessages(conversationId).then(messages => {
              if (get().activeConversationId === conversationId && get().messages === completedMessages && !get().isStreaming && !get().messageMutationPending) set({ messages });
            }, () => {
              // 回复已经保存，不能伪造持久 ID；明确告知用户可重读历史后再编辑或删除。
              if (get().activeConversationId === conversationId && get().messages === completedMessages && !get().isStreaming) set({ error: i18n.t('desktopChat:historyRefreshError') });
            });
          }
        },
        onError: (error) => {
          if (get().activeConversationId !== conversationId) {
            set({ isStreaming: false, stopFn: null });
            return;
          }
          // 先撤回仅在屏幕上出现的片段，避免断网时把未执行的工具调用带入下一轮。
          set({ messages: nextMessages, isStreaming: false, stopFn: null, error });
          void engineClient.listMessages(conversationId).then(messages => {
            // 引擎可能已持久化前几个工具轮次；用户开始新操作后，迟到的历史不能覆盖现有消息。
            if (get().activeConversationId === conversationId && get().messages === nextMessages) set({ messages });
          }, () => { /* 连接仍不可用时保留提问与原始错误。 */ });
        },
      },
    );

    set({ stopFn: stop });
  },

  stopStreaming: () => {
    get().stopFn?.();
    set({ isStreaming: false, stopFn: null });
  },
}));

export function watchSystemTheme() {
  const media = globalThis.matchMedia?.('(prefers-color-scheme: light)');
  const sync = () => {
    const { themePreference } = useChatStore.getState();
    // 系统变更只刷新显示效果，保留用户选择的跟随模式供下次启动恢复。
    const theme = resolveTheme(themePreference);
    document.documentElement.setAttribute('data-theme', theme);
    useChatStore.setState({ theme });
  };
  sync();
  media?.addEventListener('change', sync);
  return () => media?.removeEventListener('change', sync);
}
