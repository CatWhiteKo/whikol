import i18n from '../i18n.js';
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
    if (!res.ok) return [];
    const data = (await res.json()) as { providers: ProviderInfo[] };
    return data.providers;
  },

  async listConversations(): Promise<Conversation[]> {
    const res = await fetch(`${ENGINE_BASE_URL}/conversations`);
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

  async updateConversation(id: string, patch: { title?: string; pinned?: boolean; agentId?: string | null }): Promise<Conversation> {
    const res = await fetch(`${ENGINE_BASE_URL}/conversations/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (!res.ok) throw new Error(i18n.t('client.update', { status: res.status }));
    const data = (await res.json()) as { conversation: Conversation };
    return data.conversation;
  },

  async deleteConversation(id: string): Promise<void> {
    const res = await fetch(`${ENGINE_BASE_URL}/conversations/${id}`, {
      method: 'DELETE',
    });
    if (!res.ok) throw new Error(i18n.t('client.remove', { status: res.status }));
  },

  async listMessages(conversationId: string): Promise<ChatMessage[]> {
    const res = await fetch(`${ENGINE_BASE_URL}/conversations/${conversationId}/messages`);
    if (!res.ok) return [];
    const data = (await res.json()) as { messages: ChatMessage[] };
    return data.messages.map((message) => ({ ...message, persisted: true }));
  },

  streamChat(
    params: {
      providerId: string;
      conversationId: string;
      model?: string;
      strategy?: RouteStrategy;
      regenerateFrom?: string;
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
    const ws = new WebSocket(ENGINE_WS_URL);
    let finished = false;

    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'chat',
          providerId: params.providerId,
          strategy: params.strategy,
          regenerateFrom: params.regenerateFrom,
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
