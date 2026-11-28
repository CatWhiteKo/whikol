import { create } from 'zustand';
import i18n from '../i18n.js';
import {
  engineClient,
  type ChatMessage,
  type ContentPart,
  type Agent,
  type Conversation,
  type ProviderInfo,
  type RouteStrategy,
} from '../lib/engine-client.js';

export type Theme = 'dark' | 'light';

interface ChatState {
  page: 'chat' | 'workflow' | 'memory' | 'plugins';
  setPage: (page: ChatState['page']) => void;
  theme: Theme;
  sidebarOpen: boolean;
  settingsOpen: boolean;
  engineHealthy: boolean;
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
  apiKeys: Record<string, string>;
  stopFn: (() => void) | null;

  setTheme: (theme: Theme) => void;
  toggleTheme: () => void;
  toggleSidebar: () => void;
  setSettingsOpen: (open: boolean) => void;
  setModel: (providerId: string, modelId: string, strategy?: RouteStrategy) => void;
  setApiKey: (provider: string, key: string) => void;
  loadInitial: () => Promise<void>;
  refreshConversations: () => Promise<void>;
  createConversation: () => Promise<void>;
  selectConversation: (id: string) => Promise<void>;
  renameConversation: (id: string, title: string) => Promise<void>;
  deleteConversation: (id: string) => Promise<void>;
  sendMessage: (text: string, attachments?: ContentPart[]) => Promise<void>;
  regenerate: (messageId: string, providerId: string, model: string) => void;
  openResult: (conversationId: string) => Promise<void>;
  stopStreaming: () => void;
}

const savedTheme = (localStorage.getItem('whikol.theme') as Theme | null) ?? 'dark';
const savedKeys = (() => {
  try {
    return JSON.parse(localStorage.getItem('whikol.apiKeys') ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
})();

export const useChatStore = create<ChatState>((set, get) => ({
  page: 'chat',
  setPage: (page) => set({ page }),
  theme: savedTheme,
  sidebarOpen: true,
  settingsOpen: false,
  engineHealthy: false,
  providers: [],
  selectedProviderId: 'claude',
  selectedModelId: 'claude-sonnet-4-20250514',
  conversations: [],
  activeConversationId: null,
  agents: [],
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
  apiKeys: savedKeys,
  stopFn: null,

  setTheme: (theme) => {
    localStorage.setItem('whikol.theme', theme);
    document.documentElement.setAttribute('data-theme', theme);
    set({ theme });
  },

  toggleTheme: () => {
    const next: Theme = get().theme === 'dark' ? 'light' : 'dark';
    get().setTheme(next);
  },

  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  setSettingsOpen: (open) => set({ settingsOpen: open }),

  setModel: (providerId, modelId, strategy) =>
    set({ selectedProviderId: providerId, selectedModelId: modelId, routeStrategy: strategy }),

  setApiKey: (provider, key) => {
    const next = { ...get().apiKeys, [provider]: key };
    localStorage.setItem('whikol.apiKeys', JSON.stringify(next));
    set({ apiKeys: next });
  },

  refreshConversations: async () => {
    const previous = get().conversations;
    const conversations = await engineClient.listConversations();
    // 等待期间本地可能刚新建或修改会话，应保留较新的列表。
    if (get().conversations === previous) set({ conversations });
  },

  loadInitial: async () => {
    document.documentElement.setAttribute('data-theme', get().theme);
    try {
      await engineClient.health();
      const [providers, conversations, agents] = await Promise.all([
        engineClient.listProviders(),
        engineClient.listConversations(),
        engineClient.listAgents(),
      ]);
      const firstProvider = providers[0];
      set({
        engineHealthy: true,
        providers,
        conversations,
        agents,
        ...(firstProvider && get().selectedProviderId !== 'auto'
          ? {
              selectedProviderId: firstProvider.id,
              selectedModelId: firstProvider.models[0] ?? 'default',
            }
          : {}),
      });
      if (conversations[0]) {
        await get().selectConversation(conversations[0].id);
      }
    } catch {
      set({ engineHealthy: false });
    }
  },

  createConversation: async () => {
    const agentId = get().draftAgentId;
    const modelId = get().selectedProviderId === 'auto' ? undefined : get().selectedModelId;
    try {
      const conv = await engineClient.createConversation({
        agentId,
        title: i18n.t('desktopChat:newChat'),
        modelId,
      });
      set((s) => ({
        conversations: [conv, ...s.conversations],
        activeConversationId: conv.id,
        draftAgentId: undefined,
        messages: [],
        error: null,
      }));
    } catch {
      const localId = crypto.randomUUID();
      const now = new Date().toISOString();
      const conv: Conversation = {
        agentId,
        id: localId,
        title: i18n.t('desktopChat:newChat'),
        modelId,
        createdAt: now,
        updatedAt: now,
        pinned: false,
        archived: false,
      };
      set((s) => ({
        conversations: [conv, ...s.conversations],
        activeConversationId: conv.id,
        draftAgentId: undefined,
        messages: [],
      }));
    }
  },

  selectConversation: async (id) => {
    if (get().conversations.find((c) => c.id === id)?.agentId) get().setModel('auto', '');
    set({ activeConversationId: id, error: null });
    const messages = await engineClient.listMessages(id);
    if (get().activeConversationId === id) set({ messages });
  },

  openResult: async (id) => {
    await get().selectConversation(id);
    const conversations = await engineClient.listConversations();
    set({ conversations });
  },

  regenerate: (messageId, providerId, model) => {
    const conversationId = get().activeConversationId;
    if (!conversationId || get().isStreaming) return;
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

  renameConversation: async (id, title) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    try {
      const updated = await engineClient.updateConversation(id, { title: trimmed });
      set((s) => ({
        conversations: s.conversations.map((c) => (c.id === id ? updated : c)),
      }));
    } catch {
      set((s) => ({
        conversations: s.conversations.map((c) => (c.id === id ? { ...c, title: trimmed } : c)),
      }));
    }
  },

  deleteConversation: async (id) => {
    try {
      await engineClient.deleteConversation(id);
    } catch {
      // ignore if offline
    }
    set((s) => {
      const remaining = s.conversations.filter((c) => c.id !== id);
      const nextActive =
        s.activeConversationId === id ? (remaining[0]?.id ?? null) : s.activeConversationId;
      return {
        conversations: remaining,
        activeConversationId: nextActive,
        messages: s.activeConversationId === id ? [] : s.messages,
      };
    });
  },

  sendMessage: async (text, attachments = []) => {
    const trimmed = text.trim();
    if ((!trimmed && !attachments.length) || get().isStreaming) return;
    // 异步创建会话期间仍可切换选择器，本轮沿用点击发送时的选择。
    const { selectedProviderId: providerId, selectedModelId, routeStrategy } = get();
    const automatic = providerId === 'auto';

    if (!get().activeConversationId) {
      await get().createConversation();
    }

    const conversationId = get().activeConversationId!;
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
        messages: nextMessages,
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
        },
        onError: (error) => {
          set({ isStreaming: false, stopFn: null, error });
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
