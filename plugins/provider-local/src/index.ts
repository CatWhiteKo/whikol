import type { ProviderCapabilities } from '@whikol/core';
import { OpenAIProvider } from '@whikol/plugin-provider-openai';
import type { Context } from '@whikol/sdk';

export interface LocalPluginConfig {
  id?: string;
  name?: string;
  baseURL?: string;
  apiKey?: string;
  models?: string[];
  defaultModel?: string;
}

export class LocalProvider extends OpenAIProvider {
  override readonly capabilities: ProviderCapabilities = {
    maxContextTokens: 32768,
    supportsStreaming: true,
    supportsToolUse: true,
    supportsVision: false,
    supportedModalities: ['text'],
    pricing: { inputPerMillion: 0, outputPerMillion: 0 },
  };

  private readonly endpoint: string;

  constructor(
    config: LocalPluginConfig = {},
    client?: ConstructorParameters<typeof OpenAIProvider>[1],
  ) {
    const baseURL = config.baseURL ?? 'http://127.0.0.1:11434/v1';
    super(
      {
        id: config.id ?? 'local',
        name: config.name ?? 'Local Model (Ollama / OpenAI-Compatible)',
        apiKey: config.apiKey ?? 'local-no-key',
        baseURL,
        models: config.models ?? ['qwen2.5:latest', 'llama3.2:latest'],
        defaultModel: config.defaultModel,
      },
      client,
    );
    this.endpoint = baseURL.replace(/\/v1\/?$/, '');
  }

  async discoverOllamaModels(fetchImpl: typeof fetch = fetch): Promise<string[]> {
    const res = await fetchImpl(`${this.endpoint}/api/tags`);
    if (!res.ok) {
      throw new Error(`Failed to discover Ollama models: ${res.status}`);
    }
    const data = (await res.json()) as { models?: Array<{ name: string }> };
    return (data.models ?? []).map((m) => m.name);
  }
}

export const localPlugin = {
  name: 'provider-local',
  inject: ['providerManager'] as const,
  apply(ctx: Context, config: LocalPluginConfig = {}) {
    const provider = new LocalProvider(config);
    const unregister = ctx.providerManager.register(provider);
    ctx.effect(() => unregister);
  },
};

export default localPlugin;
