import type { ProviderInfo } from '@whikol/core';
import type { Context, ProviderHandler, ProviderRegistry } from '@whikol/sdk';
import { Service } from '@whikol/sdk';

export class ProviderManagerService extends Service implements ProviderRegistry {
  private readonly providers = new Map<string, ProviderHandler>();

  constructor(ctx: Context) {
    super(ctx, 'providerManager');
  }

  register(provider: ProviderHandler): () => void {
    this.providers.set(provider.id, provider);
    const info: ProviderInfo = {
      id: provider.id,
      name: provider.name,
      models: provider.models,
      capabilities: provider.capabilities,
    };
    this.ctx.emit('provider:register', info);
    return () => {
      // 旧版本的清理回调不能撤销刚热重载成功的同名版本。
      if (this.providers.get(provider.id) === provider) this.unregister(provider.id);
    };
  }

  unregister(providerId: string): void {
    if (this.providers.delete(providerId)) {
      this.ctx.emit('provider:unregister', providerId);
    }
  }

  get(providerId: string): ProviderHandler | undefined {
    return this.providers.get(providerId);
  }

  list(): ProviderInfo[] {
    return Array.from(this.providers.values()).map((p) => ({
      id: p.id,
      name: p.name,
      models: p.models,
      capabilities: p.capabilities,
    }));
  }
}
