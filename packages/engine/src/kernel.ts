import { WorkflowService } from '@whikol/plugin-orchestrator-workflow';
import { DebateService } from '@whikol/plugin-orchestrator-debate';
import { BasicService } from '@whikol/plugin-orchestrator-basic';
import { Context, type Component, type Fiber } from '@whikol/sdk';
import { ToolRegistryService } from '@whikol/plugin-tool-registry';
import { RouterService, type RouterConfig } from '@whikol/plugin-router';
import pino, { type Logger } from 'pino';
import { ProviderManagerService } from './services/provider-manager.js';

export interface KernelOptions {
  logLevel?: string;
  router?: RouterConfig;
}

export class WhikolKernel {
  readonly ctx: Context;
  readonly logger: Logger;
  private readonly fibers = new Map<string, Fiber>();

  constructor(options: KernelOptions = {}) {
    this.logger = pino({
      level: options.logLevel ?? process.env['LOG_LEVEL'] ?? 'info',
    });
    this.ctx = new Context();
    this.ctx.use(ProviderManagerService);
    this.ctx.use(ToolRegistryService);
    this.ctx.use(WorkflowService);
    this.ctx.use(DebateService);
    this.ctx.use(BasicService);
    this.ctx.use(RouterService, options.router ?? {});

    this.ctx.on('provider:register', (info) => {
      this.logger.info({ providerId: info.id, models: info.models }, 'provider registered');
    });

    this.ctx.on('provider:unregister', (providerId) => {
      this.logger.info({ providerId }, 'provider unregistered');
    });
  }

  loadPlugin<T>(name: string, plugin: Component<T>, config?: T): Fiber {
    if (this.fibers.has(name)) {
      throw new Error(`Plugin "${name}" is already loaded`);
    }
    const fiber = config !== undefined
      ? this.ctx.use(plugin as Component<unknown>, config)
      : this.ctx.use(plugin as Component<void>);
    this.fibers.set(name, fiber);
    return fiber;
  }

  async unloadPlugin(name: string): Promise<boolean> {
    const fiber = this.fibers.get(name);
    if (!fiber) {
      return false;
    }
    this.fibers.delete(name);
    await fiber.dispose();
    return true;
  }

  async dispose(): Promise<void> {
    const fibers = Array.from(this.fibers.values());
    this.fibers.clear();
    await Promise.all(fibers.map((fiber) => fiber.dispose()));
  }
}
