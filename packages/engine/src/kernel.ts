import { WorkflowService } from '@whikol/plugin-orchestrator-workflow';
import { DebateService } from '@whikol/plugin-orchestrator-debate';
import { BasicService } from '@whikol/plugin-orchestrator-basic';
import { Context, Inject, type Component, type Fiber } from '@whikol/sdk';
import { ToolRegistryService } from '@whikol/plugin-tool-registry';
import { RouterService, type RouterConfig } from '@whikol/plugin-router';
import pino, { type DestinationStream, type Logger } from 'pino';
import { ProviderManagerService } from './services/provider-manager.js';
import { EnginePerformance } from './performance.js';
import { HistorySyncCoordinator } from './history-sync.js';

export interface KernelOptions {
  logOutput?: DestinationStream;
  logLevel?: string;
  router?: RouterConfig;
  toolPolicy?: { allows: (name: string) => boolean };
}

export class WhikolKernel {
  readonly ctx: Context;
  readonly logger: Logger;
  readonly performance = new EnginePerformance();
  private readonly fibers = new Map<string, Fiber>();
  private readonly startingServices = new Map<string, Fiber>();

  constructor(options: KernelOptions = {}) {
    this.logger = pino({
      level: options.logLevel ?? process.env['LOG_LEVEL'] ?? 'info',
    }, options.logOutput);
    this.ctx = new Context();
    this.ctx.provide('historySyncCoordinator', new HistorySyncCoordinator(this));
    this.startingServices.set('providerManager', this.ctx.use(ProviderManagerService));
    this.startingServices.set('toolRegistry', this.ctx.use(ToolRegistryService, options.toolPolicy ?? {}));
    this.startingServices.set('workflowOrchestrator', this.ctx.use(WorkflowService));
    this.startingServices.set('debateOrchestrator', this.ctx.use(DebateService));
    this.startingServices.set('basicOrchestrator', this.ctx.use(BasicService));
    this.startingServices.set('router', this.ctx.use(RouterService, options.router ?? {}));
    for (const [name, fiber] of this.startingServices) {
      void fiber.await().then(
        () => this.startingServices.delete(name),
        (error: unknown) => {
          this.startingServices.delete(name);
          this.logger.error({ service: name, err: error }, '核心服务启动失败');
        },
      );
    }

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
    // 手动加载的调用方等候可用插件。提前指出缺少的服务，避免返回一直等待依赖的 Fiber。
    const missing = Object.keys(Inject.resolve(plugin.inject)).filter(
      // 已提供但仍在启动的服务交由 Cordis 等待；只有未注册才应当拒绝加载。
      (service) => !this.startingServices.has(service) && this.ctx.get(service, false) === undefined,
    );
    if (missing.length) throw new Error(`插件 "${name}" 缺少依赖服务：${missing.join('、')}`);
    const started = performance.now();
    const fiber = config !== undefined
      ? this.ctx.use(plugin as Component<unknown>, config)
      : this.ctx.use(plugin as Component<void>);
    this.fibers.set(name, fiber);
    // 只有真正进入 ACTIVE 的插件才计入就绪时间，失败信息仍由原调用方处理。
    void fiber.await().then(() => {
      if (fiber.committed) this.performance.record('pluginReady', started);
    }, () => {});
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
    // 先释放业务插件，让注销事件仍可访问核心服务；最后释放根作用域拥有的服务和监听器。
    try {
      await Promise.all(fibers.map((fiber) => fiber.dispose()));
    } finally {
      await this.ctx.fiber.dispose();
    }
  }
}
