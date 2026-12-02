import type { ChatChunk, ChatRequest, ProviderInfo } from './provider.js';
import type { Message, TokenUsage } from './message.js';
import type { ToolCall, ToolResult } from './tool.js';

export interface ChatSession {
  id: string;
  conversationId: string;
  providerId: string;
  modelId: string;
  request: ChatRequest;
  /** 公共请求不能指定此字段；完整前缀只来自引擎内部或服务端分支快照。 */
  historyMode?: 'ordinary' | 'trusted-prefix';
  regenerateFrom?: string;
  editFrom?: string;
  expectConversation?: boolean;
  branchTitle?: string;
  agentId?: string;
}

export interface ChatResult {
  sessionId: string;
  message: Message;
  usage?: TokenUsage;
  latencyMs: number;
}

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

export interface WhikolEvents {
  'chat:request': (session: ChatSession) => void;
  'chat:response': (session: ChatSession, chunk: ChatChunk) => void;
  'chat:complete': (session: ChatSession, result: ChatResult) => void;
  'chat:error': (session: ChatSession, error: Error) => void;
  'provider:register': (provider: ProviderInfo) => void;
  'provider:unregister': (providerId: string) => void;
  'tool:call': (session: ChatSession, call: ToolCall) => void;
  'tool:result': (session: ChatSession, result: ToolResult) => void;
}
