import type Anthropic from '@anthropic-ai/sdk';
import { createRequire } from 'node:module';
import type { ChatChunk, ChatRequest, Message, ProviderCapabilities } from '@whikol/core';
import { BaseProvider, type Context } from '@whikol/sdk';

const require = createRequire(import.meta.url);

export interface ClaudePluginConfig {
  apiKey: string;
  baseURL?: string;
  defaultModel?: string;
}

export class ClaudeProvider extends BaseProvider {
  readonly id = 'claude';
  readonly name = 'Anthropic Claude';
  readonly models = ['claude-opus-4-20250514', 'claude-sonnet-4-20250514', 'claude-3-5-haiku-20241022'];
  readonly capabilities: ProviderCapabilities = {
    maxContextTokens: 200000,
    supportsStreaming: true,
    supportsToolUse: true,
    supportsVision: true,
    supportedModalities: ['text', 'image'],
    pricing: { inputPerMillion: 3, outputPerMillion: 15 },
  };

  private readonly client: Anthropic;
  private readonly defaultModel: string;

  constructor(config: ClaudePluginConfig, client?: Anthropic) {
    super();
    // 未启用的 Provider 不加载厂商 SDK；同步构造确保初始化失败仍发生在配置提交前。
    this.client = client ?? new (require('@anthropic-ai/sdk') as typeof import('@anthropic-ai/sdk')).Anthropic({
      apiKey: config.apiKey, baseURL: config.baseURL,
    });
    this.defaultModel = config.defaultModel ?? this.models[1];
  }

  async *chat(request: ChatRequest, signal?: AbortSignal): AsyncGenerator<ChatChunk> {
    const systemParts: string[] = [];
    if (request.systemPrompt) {
      systemParts.push(request.systemPrompt);
    }

    const messages: Anthropic.MessageParam[] = [];
    for (const msg of request.messages) {
      if (msg.role === 'system') {
        for (const part of msg.content) {
          if (part.type === 'text') systemParts.push(part.text);
        }
        continue;
      }
      messages.push(this.toAnthropicMessage(msg));
    }

    const tools: Anthropic.Tool[] | undefined = request.tools?.map((t) => ({
      name: t.name,
      description: t.description,
      input_schema: t.inputSchema as Anthropic.Tool.InputSchema,
    }));

    const stream = await this.client.messages.create({
      model: request.model ?? this.defaultModel,
      max_tokens: request.maxTokens ?? 4096,
      temperature: request.temperature,
      system: systemParts.length > 0 ? systemParts.join('\n') : undefined,
      messages,
      tools,
      stream: true,
    }, { signal });

    let inputTokens = 0;
    let activeTool: { id: string; name: string; json: string } | null = null;

    for await (const event of stream) {
      if (event.type === 'message_start') inputTokens = event.message.usage.input_tokens;
      if (event.type === 'content_block_start') {
        if (event.content_block.type === 'tool_use') {
          activeTool = {
            id: event.content_block.id,
            name: event.content_block.name,
            json: '',
          };
        }
      } else if (event.type === 'content_block_delta') {
        const delta = event.delta as { type: string; text?: string; thinking?: string; partial_json?: string };
        if (delta.type === 'text_delta' && delta.text !== undefined) {
          yield { type: 'text_delta', text: delta.text };
        } else if (delta.type === 'thinking_delta' && delta.thinking !== undefined) {
          yield { type: 'thinking_delta', text: delta.thinking };
        } else if (delta.type === 'input_json_delta' && delta.partial_json !== undefined && activeTool) {
          activeTool.json += delta.partial_json;
        }
      } else if (event.type === 'content_block_stop' && activeTool) {
        const input = activeTool.json ? (JSON.parse(activeTool.json) as Record<string, unknown>) : {};
        yield {
          type: 'tool_use',
          id: activeTool.id,
          name: activeTool.name,
          input,
        };
        activeTool = null;
      } else if (event.type === 'message_delta') {
        if (event.usage) {
          yield {
            type: 'usage',
            usage: { inputTokens, outputTokens: event.usage.output_tokens },
          };
        }
        if (event.delta.stop_reason) {
          yield { type: 'done', stopReason: event.delta.stop_reason };
        }
      }
    }
  }

  private toAnthropicMessage(msg: Message): Anthropic.MessageParam {
    const role: 'user' | 'assistant' = msg.role === 'assistant' ? 'assistant' : 'user';
    const blocks: Anthropic.ContentBlockParam[] = msg.content.map((part) => {
      switch (part.type) {
        case 'text':
          return { type: 'text', text: part.text };
        case 'image':
          if (part.source.type === 'base64') {
            return {
              type: 'image',
              source: {
                type: 'base64',
                media_type: part.source.mediaType as 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp',
                data: part.source.data,
              },
            };
          }
          return {
            type: 'image',
            source: {
              type: 'url',
              url: part.source.url,
            } as unknown as Anthropic.ImageBlockParam['source'],
          };
        case 'tool_use':
          return {
            type: 'tool_use',
            id: part.id,
            name: part.name,
            input: part.input,
          };
        case 'tool_result':
          return {
            type: 'tool_result',
            tool_use_id: part.toolUseId,
            content: part.content,
            is_error: part.isError,
          };
        case 'thinking':
          return { type: 'text', text: part.text };
      }
    });

    return { role, content: blocks };
  }
}

export const claudePlugin = {
  name: 'provider-claude',
  inject: ['providerManager'] as const,
  apply(ctx: Context, config: ClaudePluginConfig) {
    const provider = new ClaudeProvider(config);
    const unregister = ctx.providerManager.register(provider);
    ctx.effect(() => unregister);
  },
};

export default claudePlugin;
