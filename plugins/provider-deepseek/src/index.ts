import type { ProviderCapabilities } from '@whikol/core';
import { OpenAIProvider } from '@whikol/plugin-provider-openai';
import type { Context } from '@whikol/sdk';

export interface DeepSeekPluginConfig {
  apiKey: string;
  baseURL?: string;
  defaultModel?: string;
}

export class DeepSeekProvider extends OpenAIProvider {
  override readonly capabilities: ProviderCapabilities = {
    maxContextTokens: 128000,
    supportsStreaming: true,
    supportsToolUse: true,
    supportsVision: false,
    supportedModalities: ['text'],
    pricing: { inputPerMillion: 0.27, outputPerMillion: 1.1 },
  };

  constructor(config: DeepSeekPluginConfig, client?: ConstructorParameters<typeof OpenAIProvider>[1]) {
    super(
      {
        id: 'deepseek',
        name: 'DeepSeek',
        apiKey: config.apiKey,
        baseURL: config.baseURL ?? 'https://api.deepseek.com/v1',
        models: ['deepseek-chat', 'deepseek-coder', 'deepseek-reasoner'],
        defaultModel: config.defaultModel ?? 'deepseek-chat',
      },
      client,
    );
  }
}

export const deepseekPlugin = {
  name: 'provider-deepseek',
  inject: ['providerManager'] as const,
  apply(ctx: Context, config: DeepSeekPluginConfig) {
    const provider = new DeepSeekProvider(config);
    const unregister = ctx.providerManager.register(provider);
    ctx.effect(() => unregister);
  },
};

export default deepseekPlugin;
