import type {
  Agent,
  AgentInput,
  ChatChunk,
  ChatRequest,
  Conversation,
  HealthStatus,
  Message,
  ProviderCapabilities,
  ProviderInfo,
  ToolCall,
  ToolDefinition,
  ToolResult,
  WhikolEvents,
} from '@whikol/core';
import { Context, Service } from 'cordis';

export interface ProviderHandler {
  readonly id: string;
  readonly name: string;
  readonly models: string[];
  readonly capabilities: ProviderCapabilities;
  chat(request: ChatRequest, signal?: AbortSignal): AsyncGenerator<ChatChunk>;
  healthCheck(): Promise<HealthStatus>;
}

export interface ProviderRegistry {
  register(provider: ProviderHandler): () => void;
  unregister(providerId: string): void;
  get(providerId: string): ProviderHandler | undefined;
  list(): ProviderInfo[];
}

export type ToolHandler = (input: ToolCall['input']) => Promise<Omit<ToolResult, 'toolUseId'>>;

export interface ToolRegistry {
  register(definition: ToolDefinition, handler: ToolHandler): () => void;
  // 白名单由引擎决定，模型生成的名称不能作为授权依据。
  list(allowlist: readonly string[]): ToolDefinition[];
  execute(call: ToolCall, allowlist: readonly string[]): Promise<ToolResult>;
}

export interface CreateConversationInput {
  id?: string;
  title?: string;
  agentId?: string;
  modelId?: string;
}

export interface StoredMessage extends Message {
  id: string;
  conversationId: string;
  createdAt: string;
  parentId?: string;
}

export interface AddMessageInput {
  id?: string;
  conversationId: string;
  message: Message;
  parentId?: string;
}

export interface SyncHistory {
  conversations: readonly Conversation[];
  messages: readonly StoredMessage[];
}

export interface StorageService {
  /** 基线来自发起同步时的本地历史，用于保护等待网络期间发生的改动。 */
  importSyncHistory(incoming: SyncHistory, baseline: SyncHistory): Promise<void>;
  listAgents(): Promise<Agent[]>;
  getAgent(id: string): Promise<Agent | undefined>;
  createAgent(input: AgentInput): Promise<Agent>;
  updateAgent(id: string, input: AgentInput): Promise<Agent | undefined>;
  deleteAgent(id: string): Promise<boolean>;
  createConversation(input?: CreateConversationInput): Promise<Conversation>;
  getConversation(id: string): Promise<Conversation | undefined>;
  listConversations(options?: { includeArchived?: boolean }): Promise<Conversation[]>;
  updateConversation(
    id: string,
    patch: Partial<Pick<Conversation, 'title' | 'modelId' | 'pinned' | 'archived'>> & { agentId?: string | null },
  ): Promise<Conversation | undefined>;
  deleteConversation(id: string): Promise<boolean>;
  addMessage(input: AddMessageInput): Promise<StoredMessage>;
  listMessages(conversationId: string): Promise<StoredMessage[]>;
}

declare module 'cordis' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type
  interface Events extends WhikolEvents {}
  interface Context {
    providerManager: ProviderRegistry;
    toolRegistry: ToolRegistry;
    storage?: StorageService;
  }
}

export abstract class BaseProvider implements ProviderHandler {
  abstract readonly id: string;
  abstract readonly name: string;
  abstract readonly models: string[];
  abstract readonly capabilities: ProviderCapabilities;

  abstract chat(request: ChatRequest, signal?: AbortSignal): AsyncGenerator<ChatChunk>;

  async healthCheck(): Promise<HealthStatus> {
    try {
      const stream = this.chat({
        messages: [{ role: 'user', content: [{ type: 'text', text: 'ping' }] }],
        maxTokens: 1,
      });
      for await (const _chunk of stream) {
        break;
      }
      return { status: 'healthy' };
    } catch (error) {
      return {
        status: 'unhealthy',
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}

export { Context, Service };
export type { Component, Fiber } from 'cordis';
