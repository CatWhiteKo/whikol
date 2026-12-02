import type { ChatChunk, ChatRequest, Message, ProviderCapabilities } from '@whikol/core';
import { BaseProvider, type Context } from '@whikol/sdk';
import type OpenAI from 'openai';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export interface OpenAIPluginConfig {
  apiKey: string;
  baseURL?: string;
  defaultModel?: string;
  id?: string;
  name?: string;
  models?: string[];
}

export class OpenAIProvider extends BaseProvider {
  readonly id: string;
  readonly name: string;
  readonly models: string[];
  readonly capabilities: ProviderCapabilities = {
    maxContextTokens: 128000,
    supportsStreaming: true,
    supportsToolUse: true,
    supportsVision: true,
    supportedModalities: ['text', 'image'],
    pricing: { inputPerMillion: 2.5, outputPerMillion: 10 },
  };

  private readonly client: OpenAI;
  private readonly defaultModel: string;

  constructor(config: OpenAIPluginConfig, client?: OpenAI) {
    super();
    this.id = config.id ?? 'openai';
    this.name = config.name ?? 'OpenAI';
    this.models = config.models ?? ['gpt-4o', 'gpt-4o-mini', 'o3-mini'];
    this.defaultModel = config.defaultModel ?? this.models[0];
    // 未启用的 Provider 不加载厂商 SDK；同步初始化保留插件配置提交的原子性。
    this.client = client ?? new (require('openai') as typeof import('openai')).OpenAI({
      apiKey: config.apiKey, baseURL: config.baseURL,
    });
  }

  async *chat(request: ChatRequest, signal?: AbortSignal): AsyncGenerator<ChatChunk> {
    const messages: OpenAI.ChatCompletionMessageParam[] = [];
    if (request.systemPrompt) {
      messages.push({ role: 'system', content: request.systemPrompt });
    }
    for (const msg of request.messages) {
      messages.push(...this.toOpenAIMessages(msg));
    }

    const tools: OpenAI.ChatCompletionTool[] | undefined = request.tools?.map((t) => ({
      type: 'function',
      function: {
        name: t.name,
        description: t.description,
        parameters: t.inputSchema,
      },
    }));

    const stream = await this.client.chat.completions.create({
      model: request.model ?? this.defaultModel,
      max_tokens: request.maxTokens,
      temperature: request.temperature,
      messages,
      tools,
      stream: true,
      stream_options: { include_usage: true },
    }, { signal });

    const toolCalls = new Map<number, { id: string; name: string; arguments: string }>();

    for await (const chunk of stream) {
      const choice = chunk.choices[0];
      if (choice?.delta?.content) {
        yield { type: 'text_delta', text: choice.delta.content };
      }

      if (choice?.delta?.tool_calls) {
        for (const tc of choice.delta.tool_calls) {
          const existing = toolCalls.get(tc.index) ?? {
            id: tc.id ?? '',
            name: tc.function?.name ?? '',
            arguments: '',
          };
          if (tc.id) existing.id = tc.id;
          if (tc.function?.name) existing.name = tc.function.name;
          if (tc.function?.arguments) existing.arguments += tc.function.arguments;
          toolCalls.set(tc.index, existing);
        }
      }

      if (choice?.finish_reason) {
        for (const tc of toolCalls.values()) {
          const input = tc.arguments
            ? (JSON.parse(tc.arguments) as Record<string, unknown>)
            : {};
          yield {
            type: 'tool_use',
            id: tc.id,
            name: tc.name,
            input,
          };
        }
        toolCalls.clear();
        yield { type: 'done', stopReason: choice.finish_reason };
      }

      if (chunk.usage) {
        yield {
          type: 'usage',
          usage: {
            inputTokens: chunk.usage.prompt_tokens,
            outputTokens: chunk.usage.completion_tokens,
          },
        };
      }
    }
  }

  private toOpenAIMessages(msg: Message): OpenAI.ChatCompletionMessageParam[] {
    if (msg.role === 'system') {
      const text = msg.content
        .filter((p) => p.type === 'text')
        .map((p) => p.text)
        .join('\n');
      return [{ role: 'system', content: text }];
    }

    if (msg.role === 'tool') {
      return msg.content
        .filter((p) => p.type === 'tool_result')
        .map((p) => ({
          role: 'tool' as const,
          tool_call_id: p.toolUseId,
          content: p.content,
        }));
    }

    if (msg.role === 'assistant') {
      const text = msg.content
        .filter((p) => p.type === 'text')
        .map((p) => p.text)
        .join('');
      const toolCalls = msg.content
        .filter((p) => p.type === 'tool_use')
        .map((p) => ({
          id: p.id,
          type: 'function' as const,
          function: {
            name: p.name,
            arguments: JSON.stringify(p.input),
          },
        }));

      return [
        {
          role: 'assistant',
          content: text || null,
          ...(toolCalls.length > 0 ? { tool_calls: toolCalls } : {}),
        },
      ];
    }

    const parts: OpenAI.ChatCompletionContentPart[] = msg.content
      .filter((p) => p.type === 'text' || p.type === 'image')
      .map((p) => {
        if (p.type === 'text') {
          return { type: 'text' as const, text: p.text };
        }
        const url =
          p.source.type === 'url'
            ? p.source.url
            : `data:${p.source.mediaType};base64,${p.source.data}`;
        return { type: 'image_url' as const, image_url: { url } };
      });

    return [{ role: 'user', content: parts }];
  }
}

export const openaiPlugin = {
  name: 'provider-openai',
  inject: ['providerManager'] as const,
  apply(ctx: Context, config: OpenAIPluginConfig) {
    const provider = new OpenAIProvider(config);
    const unregister = ctx.providerManager.register(provider);
    ctx.effect(() => unregister);
  },
};

export default openaiPlugin;
