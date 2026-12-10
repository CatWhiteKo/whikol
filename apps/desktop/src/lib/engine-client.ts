import i18n from '../i18n.js';
import { invoke } from '@tauri-apps/api/core';
import type { Orchestration, RunResult } from './workflows.js';
export interface ProviderInfo {
  id: string;
  name: string;
  models: string[];
}

export interface AgentInput {
  name: string;
  systemPrompt: string;
  providerId?: string;
  modelId?: string;
  allowedTools: string[];
}
export interface Agent extends AgentInput { id: string }

export interface Conversation {
  id: string;
  title: string;
  agentId?: string;
  modelId?: string;
  createdAt: string;
  updatedAt: string;
  pinned: boolean;
  archived: boolean;
}

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image'; source: { type: 'base64'; data: string; mediaType: string } | { type: 'url'; url: string } }
  | { type: 'thinking'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'tool_result'; toolUseId: string; content: string; isError?: boolean };

export const routeLabels = {
  quality_first: '质量优先',
  cost_first: '成本优先',
  speed_first: '速度优先',
  balanced: '均衡',
} as const;
export type RouteStrategy = keyof typeof routeLabels;
interface RouteDecision {
  providerId: string;
  modelId: string;
  strategy: RouteStrategy;
}

export interface ChatMessage {
  id: string;
  persisted?: boolean;
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: ContentPart[];
  createdAt?: string;
  metadata?: {
    providerId?: string;
    modelId?: string;
    strategy?: RouteStrategy;
    tokens?: { inputTokens: number; outputTokens: number };
    estimatedCostUsd?: number;
    latencyMs?: number;
  };
}

export type StreamChunk =
  | { type: 'text_delta'; text: string }
  | { type: 'thinking_delta'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
  | Extract<ContentPart, { type: 'tool_result' }>
  | { type: 'usage'; usage: { inputTokens: number; outputTokens: number } }
  | { type: 'done'; stopReason?: string };

const ENGINE_BASE_URL = 'http://127.0.0.1:19831';
const ENGINE_WS_URL = 'ws://127.0.0.1:19831/ws';

export interface ToolInfo {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}

export interface ChatCompletion {
  conversationId: string;
  message: ChatMessage;
}

export class ConversationUndoError extends Error {
  constructor(readonly status: number) {
    super(i18n.t(status === 404 ? 'client.undoExpired' : status === 409 ? 'client.undoConflict' : 'client.undo', { status }));
    this.name = 'ConversationUndoError';
  }
}

export interface PluginInfo {
  id: string;
  name: string;
  installed: boolean;
  enabled: boolean;
  configSchema: {
    type: 'object';
    properties: Record<string, { type: 'string' | 'array'; title?: string; enum?: string[]; items?: { type: 'string' }; default?: string | string[] }>;
    required?: string[];
  };
  config: Record<string, string | string[]>;
}

export interface ToolPermission { name: string; allowed: boolean }

async function pluginRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(ENGINE_BASE_URL + '/plugins' + path, options);
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: unknown };
    throw new Error(typeof body.error === 'string' ? body.error : i18n.t('plugins:requestFailed', { status: response.status }));
  }
  return response.json() as Promise<T>;
}

export interface MemoryEntry {
  id: string;
  conversationId: string;
  messageId: string;
  text: string;
  createdAt: string;
}

async function memoryRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(ENGINE_BASE_URL + '/memories' + path, options);
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: unknown };
    throw new Error(typeof body.error === 'string' ? body.error : i18n.t('memory:requestFailed', { status: response.status }));
  }
  return response.json() as Promise<T>;
}

async function agentRequest<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(ENGINE_BASE_URL + path, options);
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: unknown };
    throw new Error(typeof body.error === 'string' ? body.error : i18n.t('desktopChat:agentError', { status: response.status }));
  }
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

export const engineClient = {
  async frontendEvent(kind: 'runtime-error' | 'unhandled-rejection', signal: AbortSignal): Promise<void> {
    const response = await fetch(ENGINE_BASE_URL + '/diagnostics/frontend-events', {
      method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind }), signal,
    });
    // 诊断通道自身的响应也可能含敏感异常；失败只向安装器返回固定错误，不读取响应正文。
    if (response.status !== 202) throw new Error('Frontend event delivery failed');
  },
  async listToolPermissions(signal: AbortSignal): Promise<ToolPermission[]> {
    const response = await fetch(ENGINE_BASE_URL + '/permissions/tools', { signal });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return ((await response.json()) as { tools: ToolPermission[] }).tools;
  },
  async setToolPermission(name: string, allowed: boolean): Promise<ToolPermission> {
    // 引擎重启会更换凭证，修改时再向桌面宿主申请，避免持久化或复用旧值。
    const token = await invoke<string>('tool_permission_token');
    const response = await fetch(ENGINE_BASE_URL + '/permissions/tools/' + encodeURIComponent(name), {
      method: 'PUT', redirect: 'error', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ allowed }),
    });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return response.json() as Promise<ToolPermission>;
  },
  async listPlugins(signal: AbortSignal): Promise<PluginInfo[]> {
    return (await pluginRequest<{ plugins: PluginInfo[] }>('', { signal })).plugins;
  },
  async changePlugin(id: string, operation: 'install' | 'reload' | 'uninstall' | 'enable' | 'disable', config?: PluginInfo['config']): Promise<PluginInfo> {
    const path = '/' + encodeURIComponent(id);
    const response = operation === 'uninstall'
      ? await pluginRequest<{ plugin: PluginInfo }>(path, { method: 'DELETE' })
      : await pluginRequest<{ plugin: PluginInfo }>(path + '/' + operation, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ config }),
        });
    return response.plugin;
  },
  async listMemories(query: string, signal: AbortSignal): Promise<MemoryEntry[]> {
    const data = await memoryRequest<{ memories: MemoryEntry[] }>('?' + new URLSearchParams({ q: query }), { signal });
    return data.memories;
  },
  async updateMemory(id: string, text: string): Promise<MemoryEntry> {
    const data = await memoryRequest<{ memory: MemoryEntry }>('/' + encodeURIComponent(id), {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }),
    });
    return data.memory;
  },
  async deleteMemory(id: string): Promise<void> {
    await memoryRequest('/' + encodeURIComponent(id), { method: 'DELETE' });
  },
  async runOrchestration(input: Orchestration): Promise<RunResult> {
    const response = await fetch(ENGINE_BASE_URL + '/orchestrations/run', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
    });
    const body = await response.json();
    if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : i18n.t('workflow:apiError', {status: response.status}));
    return body as RunResult;
  },
  async listAgents(): Promise<Agent[]> {
    return (await agentRequest<{ agents: Agent[] }>('/agents')).agents;
  },
  async agentTemplates(): Promise<AgentInput[]> {
    return (await agentRequest<{ templates: AgentInput[] }>('/agents/templates')).templates;
  },
  async saveAgent(input: AgentInput, id?: string): Promise<Agent> {
    return (await agentRequest<{ agent: Agent }>(id ? '/agents/' + encodeURIComponent(id) : '/agents', {
      method: id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
    })).agent;
  },
  async deleteAgent(id: string): Promise<void> {
    await agentRequest('/agents/' + encodeURIComponent(id), { method: 'DELETE' });
  },
  async listTools(signal: AbortSignal, conversationId?: string): Promise<ToolInfo[]> {
    const query = conversationId ? '?conversationId=' + encodeURIComponent(conversationId) : '';
    const res = await fetch(`${ENGINE_BASE_URL}/tools${query}`, { signal });
    if (!res.ok) throw new Error(i18n.t('client.listTools', { status: res.status }));
    return ((await res.json()) as { tools: ToolInfo[] }).tools;
  },

  async callTool(name: string, args: Record<string, unknown>, conversationId?: string): Promise<unknown> {
    const res = await fetch(`${ENGINE_BASE_URL}/tools/call`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, arguments: args, conversationId }),
    });
    const body = (await res.json()) as { result?: unknown; error?: string };
    if (!res.ok || body.error) throw new Error(body.error ?? i18n.t('client.callTool', { status: res.status }));
    return body.result;
  },

  async health(): Promise<{ status: string; providers: number; storage: boolean }> {
    const res = await fetch(`${ENGINE_BASE_URL}/health`);
    if (!res.ok) throw new Error(i18n.t('client.health', { status: res.status }));
    return res.json() as Promise<{ status: string; providers: number; storage: boolean }>;
  },

  async listProviders(): Promise<ProviderInfo[]> {
    const res = await fetch(`${ENGINE_BASE_URL}/providers`);
    // 读取失败不能伪装成合法的空模型清单，否则会抹掉当前选择并误报密钥应用后的刷新成功。
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { providers: ProviderInfo[] };
    return data.providers;
  },

  async listConversations(options?: { query?: string; includeArchived?: boolean; signal?: AbortSignal }): Promise<Conversation[]> {
    const query = options?.query?.trim();
    const params = new URLSearchParams();
    if (query) params.set('q', query);
    if (options?.includeArchived) params.set('includeArchived', 'true');
    const suffix = params.size ? `?${params}` : '';
    const res = await fetch(`${ENGINE_BASE_URL}/conversations${suffix}`, { signal: options?.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { conversations: Conversation[] };
    return data.conversations;
  },

  async createConversation(input?: { title?: string; modelId?: string; agentId?: string }): Promise<Conversation> {
    const res = await fetch(`${ENGINE_BASE_URL}/conversations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input ?? {}),
    });
    if (!res.ok) throw new Error(i18n.t('client.create', { status: res.status }));
    const data = (await res.json()) as { conversation: Conversation };
    return data.conversation;
  },

  async updateConversation(id: string, patch: { title?: string; pinned?: boolean; archived?: boolean; agentId?: string | null }): Promise<Conversation> {
    const res = await fetch(`${ENGINE_BASE_URL}/conversations/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) throw new Error(i18n.t('client.update', { status: res.status }));
    const data = (await res.json()) as { conversation: Conversation };
    return data.conversation;
  },

  async deleteConversation(id: string): Promise<string> {
    const res = await fetch(`${ENGINE_BASE_URL}/conversations/${id}`, {
      method: 'DELETE',
    });
    if (!res.ok) throw new Error(i18n.t('client.remove', { status: res.status }));
    return ((await res.json()) as { undoToken: string }).undoToken;
  },

  async undoDeleteConversation(token: string): Promise<Conversation> {
    const response = await fetch(`${ENGINE_BASE_URL}/conversations/undo`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }),
    });
    if (!response.ok) throw new ConversationUndoError(response.status);
    return ((await response.json()) as { conversation: Conversation }).conversation;
  },

  async listMessages(conversationId: string): Promise<ChatMessage[]> {
    const res = await fetch(`${ENGINE_BASE_URL}/conversations/${conversationId}/messages`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { messages: ChatMessage[] };
    return data.messages.map((message) => ({ ...message, persisted: true }));
  },

  async deleteMessage(conversationId: string, messageId: string): Promise<ChatMessage[]> {
    const response = await fetch(`${ENGINE_BASE_URL}/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}`, { method: 'DELETE' });
    if (!response.ok) {
      const body = await response.json().catch(() => ({})) as { error?: unknown };
      throw new Error(typeof body.error === 'string' ? body.error : `HTTP ${response.status}`);
    }
    const body = await response.json() as { deleted: true; messages: ChatMessage[] };
    return body.messages.map(message => ({ ...message, persisted: true }));
  },

  streamChat(
    params: {
      providerId: string;
      conversationId: string;
      model?: string;
      strategy?: RouteStrategy;
      regenerateFrom?: string;
      editFrom?: { messageId: string; content: ContentPart[] };
      agentId?: string;
      messages: ChatMessage[];
    },
    callbacks: {
      onChunk: (chunk: StreamChunk) => void;
      onRoute: (decision: RouteDecision) => void;
      onComplete: (result?: ChatCompletion) => void;
      onError: (error: string) => void;
    },
  ): () => void {
    const branching = params.regenerateFrom !== undefined || params.editFrom !== undefined;
    const turn = params.messages[0];
    if (branching ? params.messages.length !== 0 : params.messages.length !== 1 || turn?.role !== 'user' ||
      turn.content.some(part => part.type !== 'text' && part.type !== 'image') ||
      !turn.content.some(part => part.type === 'image' || (part.type === 'text' && part.text.trim()))) {
      // 编程错误须在打开连接前显式拒绝，不能静默截断旧协议的客户端历史。
      throw new Error(i18n.t('desktopChat:invalidOutgoingMessage'));
    }
    const ws = new WebSocket(ENGINE_WS_URL);
    let finished = false;

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'chat',
          providerId: params.providerId,
          strategy: params.strategy,
          regenerateFrom: params.regenerateFrom,
          editFrom: params.editFrom,
          agentId: params.agentId,
          conversationId: params.conversationId,
          request: {
            model: params.model,
            messages: params.messages.map((m) => ({
              role: m.role,
              content: m.content,
            })),
          },
        }),
      );
    };

    ws.onmessage = (event) => {
      if (finished) return;
      const msg = JSON.parse(String(event.data)) as
        | { type: 'chunk'; chunk: StreamChunk }
        | ({ type: 'route' } & RouteDecision)
        | ({ type: 'complete' } & ChatCompletion)
        | { type: 'error'; error: unknown };

      if (msg.type === 'route') {
        callbacks.onRoute(msg);
      } else if (msg.type === 'chunk') {
        callbacks.onChunk(msg.chunk);
      } else if (msg.type === 'complete') {
        finished = true;
        callbacks.onComplete(msg);
        ws.close();
      } else if (msg.type === 'error') {
        finished = true;
        callbacks.onError(typeof msg.error === 'string' ? msg.error : JSON.stringify(msg.error));
        ws.close();
      }
    };

    ws.onerror = ws.onclose = () => {
      if (!finished) {
        finished = true;
        callbacks.onError(i18n.t('client.socket'));
      }
    };

    return () => {
      finished = true;
      ws.close();
    };
  },
};
