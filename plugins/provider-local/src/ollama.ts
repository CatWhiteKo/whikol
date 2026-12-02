import type { ChatChunk, ChatRequest } from '@whikol/core';
import type { ProviderHandler } from '@whikol/sdk';

export function ollamaEndpoint(baseURL = 'http://127.0.0.1:11434'): string {
  return baseURL.replace(/\/(?:v1\/?)?$/, '');
}

export async function discoverOllamaModels(baseURL?: string, fetchImpl = fetch): Promise<string[]> {
  const response = await fetchImpl(ollamaEndpoint(baseURL) + '/api/tags', { signal: AbortSignal.timeout(2000) });
  if (!response.ok) throw new Error(`Ollama 模型列表请求失败（HTTP ${response.status}）`);
  const data = await response.json() as { models: { name: string }[] };
  if (!Array.isArray(data.models)) throw new Error('Ollama 模型列表无效');
  return [...new Set(data.models.map(model => model.name).filter(name => typeof name === 'string' && name.trim()))];
}

async function* lines(body: ReadableStream<Uint8Array>) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const completed = pending.split('\n');
      pending = completed.pop()!;
      for (const line of completed) if (line.trim()) yield line;
      if (done) break;
    }
    if (pending.trim()) yield pending;
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
}

export class OllamaProvider implements ProviderHandler {
  readonly id = 'local';
  readonly name = 'Local / Ollama';
  // /api/tags 未提供逐模型能力，自动发现模式仅承诺文本流。
  readonly capabilities: ProviderHandler['capabilities'] = {
    maxContextTokens: 2048, supportsStreaming: true, supportsVision: false,
    supportsToolUse: false, supportedModalities: ['text'], pricing: { inputPerMillion: 0, outputPerMillion: 0 },
  };
  constructor(readonly models: string[], private readonly baseURL?: string, private readonly defaultModel?: string) {}

  async healthCheck(): ReturnType<ProviderHandler['healthCheck']> {
    try {
      await discoverOllamaModels(this.baseURL);
      return { status: 'healthy' };
    } catch (error) {
      return { status: 'unhealthy', error: error instanceof Error ? error.message : String(error) };
    }
  }

  async *chat(request: ChatRequest, signal?: AbortSignal): AsyncGenerator<ChatChunk> {
    const model = request.model ?? this.defaultModel ?? this.models[0];
    if (!model || !this.models.includes(model)) throw new Error('未发现指定的 Ollama 模型');
    const messages = request.messages.map(message => ({
      role: message.role, content: message.content.map(part => {
        if (part.type === 'text' || part.type === 'thinking') return part.text;
        if (part.type === 'tool_result') return part.content;
        throw new Error('当前 Ollama 模型仅支持文本消息');
      }).join('\n'),
    }));
    if (request.systemPrompt) messages.unshift({ role: 'system', content: request.systemPrompt });
    const response = await fetch(ollamaEndpoint(this.baseURL) + '/api/chat', {
      method: 'POST', signal, headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, messages, stream: true, options: { temperature: request.temperature, num_predict: request.maxTokens } }),
    });
    if (!response.ok || !response.body) throw new Error(`Ollama 对话失败（HTTP ${response.status}）`);
    for await (const line of lines(response.body)) {
      const frame = JSON.parse(line);
      if (frame.error) throw new Error(String(frame.error));
      if (frame.message?.thinking) yield { type: 'thinking_delta', text: frame.message.thinking };
      if (frame.message?.content) yield { type: 'text_delta', text: frame.message.content };
      if (frame.done === true) {
        if (typeof frame.prompt_eval_count === 'number' && typeof frame.eval_count === 'number') {
          yield { type: 'usage', usage: { inputTokens: frame.prompt_eval_count, outputTokens: frame.eval_count } };
        }
        yield { type: 'done', stopReason: frame.done_reason };
        return;
      }
    }
    throw new Error('Ollama 对话流提前结束');
  }
}
