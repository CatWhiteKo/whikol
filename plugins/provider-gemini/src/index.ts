import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import type { GoogleGenAI, Content, FunctionDeclaration, Part } from '@google/genai';
import type { ChatChunk, ChatRequest, Message, ProviderCapabilities } from '@whikol/core';
import { BaseProvider, type Context } from '@whikol/sdk';

const require = createRequire(import.meta.url);

export interface GeminiPluginConfig {
  apiKey: string;
  defaultModel?: string;
}

export class GeminiProvider extends BaseProvider {
  readonly id = 'gemini';
  readonly name = 'Google Gemini';
  readonly models = ['gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.0-flash'];
  readonly capabilities: ProviderCapabilities = {
    maxContextTokens: 1000000,
    supportsStreaming: true,
    supportsToolUse: true,
    supportsVision: true,
    supportedModalities: ['text', 'image', 'audio', 'video'],
    pricing: { inputPerMillion: 1.25, outputPerMillion: 5 },
  };

  private readonly client: GoogleGenAI;
  private readonly defaultModel: string;

  constructor(config: GeminiPluginConfig, client?: GoogleGenAI) {
    super();
    // Gemini 的 SDK 及其认证依赖较重，只在 Provider 启用时同步加载。
    this.client = client ?? new (require('@google/genai') as typeof import('@google/genai')).GoogleGenAI({
      apiKey: config.apiKey,
    });
    this.defaultModel = config.defaultModel ?? this.models[1];
  }

  async *chat(request: ChatRequest, signal?: AbortSignal): AsyncGenerator<ChatChunk> {
    const systemParts: string[] = [];
    if (request.systemPrompt) systemParts.push(request.systemPrompt);

    const contents: Content[] = [];
    // Gemini 的函数结果同时需要调用标识与函数名；从本轮会话历史恢复映射。
    const names = new Map<string, string>();
    for (const msg of request.messages) {
      if (msg.role === 'system') {
        for (const p of msg.content) {
          if (p.type === 'text') systemParts.push(p.text);
        }
        continue;
      }
      contents.push(this.toGeminiContent(msg, names));
    }

    const functionDeclarations: FunctionDeclaration[] | undefined = request.tools?.map((t) => ({
      name: t.name,
      description: t.description,
      parametersJsonSchema: t.inputSchema,
    }));

    const stream = await this.client.models.generateContentStream({
      model: request.model ?? this.defaultModel,
      contents,
      config: {
        abortSignal: signal,
        systemInstruction: systemParts.length > 0 ? systemParts.join('\n') : undefined,
        maxOutputTokens: request.maxTokens,
        temperature: request.temperature,
        tools: functionDeclarations ? [{ functionDeclarations }] : undefined,
      },
    });

    for await (const chunk of stream) {
      if (chunk.text) {
        yield { type: 'text_delta', text: chunk.text };
      }

      if (chunk.functionCalls) {
        for (const fc of chunk.functionCalls) {
          yield {
            type: 'tool_use',
            id: fc.id || randomUUID(),
            name: fc.name ?? '',
            input: (fc.args as Record<string, unknown>) ?? {},
          };
        }
      }

      if (chunk.usageMetadata) {
        yield {
          type: 'usage',
          usage: {
            inputTokens: chunk.usageMetadata.promptTokenCount ?? 0,
            outputTokens: chunk.usageMetadata.candidatesTokenCount ?? 0,
          },
        };
      }

      const finishReason = chunk.candidates?.[0]?.finishReason;
      if (finishReason) {
        yield { type: 'done', stopReason: String(finishReason) };
      }
    }
  }

  private toGeminiContent(msg: Message, names: Map<string, string>): Content {
    const role = msg.role === 'assistant' ? 'model' : 'user';
    const parts: Part[] = msg.content.map((p) => {
      switch (p.type) {
        case 'text':
          return { text: p.text };
        case 'image':
          if (p.source.type === 'base64') {
            return { inlineData: { mimeType: p.source.mediaType, data: p.source.data } };
          }
          return { fileData: { fileUri: p.source.url, mimeType: 'image/png' } };
        case 'tool_use':
          names.set(p.id, p.name);
          return { functionCall: { id: p.id, name: p.name, args: p.input } };
        case 'tool_result': {
          const name = names.get(p.toolUseId);
          if (!name) throw new Error('Gemini 工具结果缺少对应的函数调用：' + p.toolUseId);
          return {
            functionResponse: {
              id: p.toolUseId,
              name,
              response: p.isError ? { error: p.content } : { result: p.content },
            },
          };
        }
        case 'thinking':
          return { text: p.text };
      }
    });
    return { role, parts };
  }
}

export const geminiPlugin = {
  name: 'provider-gemini',
  inject: ['providerManager'] as const,
  apply(ctx: Context, config: GeminiPluginConfig) {
    const provider = new GeminiProvider(config);
    const unregister = ctx.providerManager.register(provider);
    ctx.effect(() => unregister);
  },
};

export default geminiPlugin;
