import { engineClient, type ChatMessage, type StreamChunk } from './engine-client.js';

export interface ModelOption {
  providerId: string;
  providerName: string;
  modelId: string;
}

export interface CompareColumn {
  model: ModelOption;
  conversationId: string;
  state: 'running' | 'done' | 'stopped' | 'failed';
  text: string;
  error?: string;
  tokens?: { inputTokens: number; outputTokens: number };
  elapsedMs?: number;
  costUsd?: number;
}

export function startComparison(
  models: ModelOption[],
  messages: ChatMessage[],
  publish: (columns: CompareColumn[]) => void,
  agentId?: string,
) {
  // 每列拥有独立会话、连接和终止状态；晚到的事件不能复活已停止的列。
  const columns: CompareColumn[] = models.map((model) => ({
    model, conversationId: crypto.randomUUID(), state: 'running', text: '',
  }));
  const stops: (() => void)[] = [];
  const startedAt = performance.now();
  function patch(index: number, changes: Partial<CompareColumn>) {
    if (columns[index].state !== 'running') return;
    columns[index] = { ...columns[index], ...changes };
    publish([...columns]);
  }
  publish([...columns]);
  columns.forEach((column, index) => {
    const { providerId, modelId } = column.model;
    const onChunk = (chunk: StreamChunk) => {
      if (chunk.type === 'text_delta') patch(index, { text: columns[index].text + chunk.text });
      if (chunk.type === 'usage') patch(index, { tokens: chunk.usage });
    };
    try {
      stops[index] = engineClient.streamChat({ conversationId: column.conversationId, providerId, model: modelId, messages, agentId }, {
        onChunk, onRoute: () => {},
        onError: (error) => patch(index, { error, state: 'failed', elapsedMs: performance.now() - startedAt }),
        onComplete: (result) => {
          const metadata = result?.message.metadata;
          patch(index, {
            state: 'done', conversationId: result?.conversationId ?? column.conversationId,
            elapsedMs: metadata?.latencyMs ?? performance.now() - startedAt,
            tokens: metadata?.tokens ?? columns[index].tokens, costUsd: metadata?.estimatedCostUsd,
          });
        },
      });
    } catch (cause) {
      patch(index, { state: 'failed', error: String(cause), elapsedMs: performance.now() - startedAt });
    }
  });
  function stop(index: number) {
    if (columns[index].state !== 'running') return;
    patch(index, { state: 'stopped', elapsedMs: performance.now() - startedAt });
    stops[index]?.();
  }
  return { stop, close: () => columns.forEach((_, index) => stop(index)) };
}
