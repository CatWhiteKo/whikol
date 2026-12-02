import type {
  Preferences,
  PreferenceVersions,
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
import type { DeletionEvent, DeletionTarget } from './sync-events.js';
export * from './sync-events.js';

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
  protocolVersion: 2;
  deletionEvents: readonly DeletionEvent[];
  preferences?: PreferenceVersions;
  conversations: readonly Conversation[];
  messages: readonly StoredMessage[];
}

export interface SyncApplyReceipt {
  deletedTargets: readonly DeletionTarget[];
  rollback(): void;
}

export interface ConversationSnapshot {
  deleteId?: string;
  rollbackDeletion?: () => void;
  conversation: Conversation;
  /** 保留同时间戳消息的原始顺序，恢复时按此顺序插入。 */
  messages: readonly StoredMessage[];
}

export interface DeletedMessageSnapshot {
  rollbackDeletion?: () => void;
  conversation: Conversation;
  deletedVersion: string;
  message: StoredMessage;
  rowId: bigint;
  remaining: StoredMessage[];
}

export class MessageProtocolConflict extends Error {
  constructor() { super('单独删除会破坏工具调用与结果配对'); this.name = 'MessageProtocolConflict'; }
}

export function hasBalancedToolMessages(messages: readonly Message[]): boolean {
  const pending = new Set<string>();
  for (const message of messages) {
    const uses = message.content.filter(part => part.type === 'tool_use');
    const results = message.content.filter(part => part.type === 'tool_result');
    if (message.role === 'tool') {
      if (uses.length || results.length !== message.content.length || !results.length) return false;
      for (const result of results) {
        if (!pending.delete(result.toolUseId)) return false;
      }
    } else {
      // 下一条正常消息开始前，本轮工具结果必须完整；用户消息不能伪造工具协议块。
      if (pending.size || results.length || (uses.length && message.role !== 'assistant')) return false;
      for (const use of uses) {
        if (pending.has(use.id)) return false;
        pending.add(use.id);
      }
    }
  }
  return pending.size === 0;
}

export class ConversationRestoreConflict extends Error {
  constructor(readonly reason: 'conversation-exists' | 'message-exists' | 'agent-missing' | 'conversation-changed') {
    super(reason);
    this.name = 'ConversationRestoreConflict';
  }
}

export interface StorageService {
  recoverInterruptedToolCalls(): { recoveredConversations: number; recoveredCalls: number; skippedConversations: number };
  getPreferences?(): PreferenceVersions;
  patchPreferences?(patch: Preferences): void;
  /** 基线来自发起同步时的本地历史，用于保护等待网络期间发生的改动。 */
  importSyncHistory(incoming: SyncHistory, baseline: SyncHistory): Promise<void>;
  exportSyncHistory(): SyncHistory;
  applySyncHistory(incoming: SyncHistory, baseline: SyncHistory): SyncApplyReceipt;
  restoreDeletedConversation(snapshot: ConversationSnapshot): { conversation: Conversation; rollback(): void };
  listAgents(): Promise<Agent[]>;
  getAgent(id: string): Promise<Agent | undefined>;
  createAgent(input: AgentInput): Promise<Agent>;
  updateAgent(id: string, input: AgentInput): Promise<Agent | undefined>;
  deleteAgent(id: string): Promise<boolean>;
  createConversation(input?: CreateConversationInput): Promise<Conversation>;
  getConversation(id: string): Promise<Conversation | undefined>;
  listConversations(options?: { includeArchived?: boolean; query?: string }): Promise<Conversation[]>;
  updateConversation(
    id: string,
    patch: Partial<Pick<Conversation, 'title' | 'modelId' | 'pinned' | 'archived'>> & { agentId?: string | null },
  ): Promise<Conversation | undefined>;
  deleteConversation(id: string): Promise<boolean>;
  /** 两库撤销协调期间不得让出事件循环，因此快照与恢复均同步完成。 */
  takeConversation(id: string): ConversationSnapshot | undefined;
  restoreConversation(snapshot: ConversationSnapshot, advanceVersion?: boolean): Conversation;
  snapshotConversation(id: string): ConversationSnapshot | undefined;
  takeMessage(conversationId: string, messageId: string): DeletedMessageSnapshot | undefined;
  restoreMessage(snapshot: DeletedMessageSnapshot): void;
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
    historySyncCoordinator?: {
      begin(snapshot: SyncHistory): () => void;
      apply(snapshot: SyncHistory, baseline: SyncHistory): void;
    };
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
      // 首片到达后仍可能报错。探测请求只生成一个 token，等待读完可区分成功与中途断流。
      for await (const chunk of stream) {
        if (chunk.type === 'done') return { status: 'healthy' };
      }
      return { status: 'unhealthy', error: '模型流在完成前关闭' };
    } catch (error) {
      return {
        status: 'unhealthy',
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }
}

export { Context, Service };
export { Inject } from 'cordis';
export type { Component, Fiber } from 'cordis';
