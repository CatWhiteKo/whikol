import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { ClaudeProvider } from '@whikol/plugin-provider-claude';
import { OpenAIProvider } from '@whikol/plugin-provider-openai';
import { DeepSeekProvider } from '@whikol/plugin-provider-deepseek';
import { GeminiProvider } from '@whikol/plugin-provider-gemini';
import { demoProvider, discoverOllamaModels, LlamaCppProvider, LocalProvider, OllamaProvider } from '@whikol/plugin-provider-local';
import { Service, type Context, type ProviderHandler } from '@whikol/sdk';
import { z } from 'zod';
import { Hono } from 'hono';

type Config = { defaultModel?: string; models?: string[] };
type State = { installed: boolean; enabled: boolean; config: Config };
type Action = 'install' | 'reload' | 'enable' | 'disable' | 'uninstall';
export interface CatalogItem {
  id: string;
  name: string;
  initial: State;
  local?: boolean;
  setCredential?(key: string): void;
  create(config: Config): ProviderHandler;
}

const model = z.string().trim().min(1).max(256);
const remoteConfig = z.object({ defaultModel: model.optional() }).strict();
const localConfig = remoteConfig.extend({ models: z.array(model).min(1).max(128) }).strict();
const stateSchema = z.object({ installed: z.boolean(), enabled: z.boolean(), config: z.record(z.string(), z.unknown()) }).strict();

export async function startupProviderCatalog(env: NodeJS.ProcessEnv, warn: (message: string) => void) {
  if (env.WHIKOL_LOCAL_MODELS?.trim()) return providerCatalog(env);
  // 发现是可选启动步骤，本机没有运行 Ollama 时其他 Provider 仍可使用。
  const models = await discoverOllamaModels(env.WHIKOL_LOCAL_BASE_URL).catch((error: Error) => {
    warn('未发现 Ollama 模型：' + error.message);
    return [];
  });
  return providerCatalog(env, models);
}

export function providerCatalog(env: NodeJS.ProcessEnv, discoveredModels: string[] = []): CatalogItem[] {
  const remote = (id: string, name: string, variable: string, create: (key: string, config: Config) => ProviderHandler): CatalogItem => {
    // 桌面密钥仅由当前 Provider 闭包持有，后续启动工具子进程不会继承它。
    let key = env[variable];
    return {
    id, name, initial: { installed: Boolean(env[variable]), enabled: Boolean(env[variable]), config: {} },
    setCredential(value) { key = value; },
    create(config) {
      if (!key) throw new Error('启动环境缺少 ' + variable);
      const provider = create(key, config);
      if (config.defaultModel && !provider.models.includes(config.defaultModel)) throw new Error('默认模型未列入此 Provider');
      return provider;
    },
    };
  };
  const models = env.WHIKOL_LOCAL_MODELS?.split(',').map(item => item.trim()).filter(Boolean) ?? discoveredModels;
  return [
    ...(env.WHIKOL_GGUF_MODEL_PATH ? [{
      id: 'llama-cpp', name: 'Local GGUF / llama.cpp',
      initial: { installed: true, enabled: true, config: {} },
      create(config: Config) {
        const provider = new LlamaCppProvider(env.WHIKOL_GGUF_MODEL_PATH!);
        if (config.defaultModel && !provider.models.includes(config.defaultModel)) throw new Error('未配置指定的 GGUF 模型');
        return provider;
      },
    }] : []),
    // 只有显式启动原型时才向 Cordis 注册内置演示，否则已有数据库状态也无法启用它。
    ...(env.WHIKOL_DEMO_MODE === '1' ? [{
      id: demoProvider.id, name: demoProvider.name,
      initial: { installed: true, enabled: true, config: {} },
      create(config: Config) {
        if (config.defaultModel && !demoProvider.models.includes(config.defaultModel)) throw new Error('未知的演示模型');
        return demoProvider;
      },
    }] : []),
    remote('claude', 'Anthropic Claude', 'ANTHROPIC_API_KEY', (apiKey, config) => new ClaudeProvider({ ...config, apiKey })),
    remote('deepseek', 'DeepSeek', 'DEEPSEEK_API_KEY', (apiKey, config) => new DeepSeekProvider({ ...config, apiKey })),
    remote('openai', 'OpenAI', 'OPENAI_API_KEY', (apiKey, config) => new OpenAIProvider({ ...config, apiKey })),
    remote('gemini', 'Google Gemini', 'GEMINI_API_KEY', (apiKey, config) => new GeminiProvider({ ...config, apiKey })),
    { id: 'local', name: 'Local / Ollama', local: true,
      initial: { installed: Boolean(models.length), enabled: Boolean(models.length), config: { models } },
      create(config) {
        if (discoveredModels.length) return new OllamaProvider(config.models ?? models, env.WHIKOL_LOCAL_BASE_URL, config.defaultModel);
        return new LocalProvider({ ...config, baseURL: env.WHIKOL_LOCAL_BASE_URL });
      } },
  ];
}

class OperationError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 409 | 422) { super(message); }
}

export class PluginManager extends Service {
  static readonly inject = ['providerManager'];
  private readonly db: DatabaseSync;
  private readonly items: Map<string, CatalogItem>;
  private readonly states = new Map<string, State>();
  private readonly cleanups = new Map<string, () => void>();

  constructor(ctx: Context, options: { catalog: CatalogItem[]; dbPath: string }) {
    super(ctx, 'pluginManager');
    this.items = new Map(options.catalog.map(item => [item.id, item]));
    if (options.dbPath !== ':memory:') mkdirSync(dirname(options.dbPath), { recursive: true });
    this.db = new DatabaseSync(options.dbPath);
    ctx.effect(() => () => {
      for (const cleanup of this.cleanups.values()) cleanup();
      this.db.close();
    });
    this.db.exec('CREATE TABLE IF NOT EXISTS managed_plugins (id TEXT PRIMARY KEY, state TEXT NOT NULL)');
    for (const item of this.items.values()) {
      const row = this.db.prepare('SELECT state FROM managed_plugins WHERE id=?').get(item.id);
      const saved = row ? stateSchema.parse(JSON.parse(String(row.state))) : item.initial;
      const state = { ...saved, config: this.validate(item, saved.config, saved.installed) };
      if (state.enabled) {
        // 缺失启动凭据时保留配置，用户可在重新提供凭据后启用。
        try { this.activate(item, state.config); }
        catch { state.enabled = false; this.save(item.id, state); }
      }
      this.states.set(item.id, state);
    }
  }

  list() {
    return Array.from(this.items.values(), item => this.describe(item));
  }

  applyCredential(id: string, key: string | null) {
    const item = this.items.get(id);
    if (!item?.setCredential) throw new Error('不支持此凭据类型');
    const state = this.states.get(id)!;
    if (key === null) {
      if (state.enabled) this.change(id, 'disable');
      item.setCredential('');
      return;
    }
    item.setCredential(key);
    this.change(id, !state.installed ? 'install' : state.enabled ? 'reload' : 'enable');
  }

  private describe(item: CatalogItem) {
    return {
      id: item.id, name: item.name, ...structuredClone(this.states.get(item.id)!),
      configSchema: {
        type: 'object', additionalProperties: false, required: item.local ? ['models'] : [],
        properties: {
          defaultModel: { type: 'string', title: 'Default model' },
          ...(item.local ? { models: { type: 'array', items: { type: 'string' }, title: 'Models' } } : {}),
        },
      },
    };
  }

  private validate(item: CatalogItem, config: unknown, installed: boolean): Config {
    const schema = item.local
      ? installed ? localConfig : remoteConfig.extend({ models: z.array(model).max(128).optional() }).strict()
      : remoteConfig;
    const result = schema.safeParse(config);
    if (!result.success) throw new OperationError('插件配置字段或类型不受支持', 400);
    const parsed: Config = result.data;
    if (item.local && parsed.defaultModel && !parsed.models?.includes(parsed.defaultModel)) {
      throw new OperationError('默认模型必须在模型列表中', 400);
    }
    return parsed;
  }

  private save(id: string, state: State) {
    this.db.prepare('INSERT OR REPLACE INTO managed_plugins (id,state) VALUES (?,?)').run(id, JSON.stringify(state));
  }

  private activate(item: CatalogItem, config: Config) {
    const provider = item.create(config);
    this.cleanups.set(item.id, this.ctx.providerManager.register(provider));
  }

  change(id: string, action: Action, config?: unknown) {
    const item = this.items.get(id);
    if (!item) throw new OperationError('目录中没有此插件', 404);
    const old = this.states.get(id)!;
    if (action === 'install' ? old.installed : !old.installed) throw new OperationError('当前安装状态不允许此操作', 409);
    if ((action === 'enable' && old.enabled) || (action === 'disable' && !old.enabled)) throw new OperationError('插件已经处于目标状态', 409);
    const installed = action !== 'uninstall';
    const enabled = action === 'reload' ? old.enabled : action === 'install' || action === 'enable';
    const next = { installed, enabled, config: this.validate(item, installed ? config ?? old.config : item.initial.config, installed) };
    // 先构建候选实例，再持久化配置，最后同步发布。三个步骤之间没有异步切换点。
    // 已开始的会话持有原 Provider 实例，重载仅替换后续会话查询到的注册项。
    let replacement: ProviderHandler | undefined;
    if (enabled) {
      try { replacement = item.create(next.config); }
      catch (error) { throw new OperationError(error instanceof Error ? error.message : '插件初始化失败', 422); }
    }
    this.db.exec('BEGIN IMMEDIATE');
    const previous = this.ctx.providerManager.get(id);
    try {
      this.save(id, next);
      if (replacement) this.cleanups.set(id, this.ctx.providerManager.register(replacement));
      else { this.cleanups.get(id)?.(); this.cleanups.delete(id); }
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      if (previous) this.cleanups.set(id, this.ctx.providerManager.register(previous));
      else { this.ctx.providerManager.unregister(id); this.cleanups.delete(id); }
      throw error;
    }
    this.states.set(id, next);
    return this.describe(item);
  }
}

declare module 'cordis' {
  interface Context { pluginManager?: PluginManager }
}

export function providerConfigRoutes(ctx: Context) {
  const app = new Hono();
  app.put('/', async c => {
    const manager = ctx.pluginManager;
    if (!manager) return c.json({ error: '插件管理服务不可用' }, 503);
    const parsed = z.object({
      id: z.string().trim().min(1),
      config: z.object({ defaultModel: z.string().optional(), models: z.array(z.string()).optional() }).strict(),
    }).strict().safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: 'Provider 配置请求格式无效' }, 400);
    try {
      // Provider 配置与插件配置必须共用持久化和回滚路径，不能绕过目录校验或改变启停状态。
      return c.json({ plugin: manager.change(parsed.data.id, 'reload', parsed.data.config) });
    } catch (error) {
      if (error instanceof OperationError) {
        // 初始化错误可能来自厂商 SDK，不能把异常正文中的认证信息回传给客户端。
        return c.json({ error: error.status === 422 ? 'Provider 初始化失败' : error.message }, error.status);
      }
      // 未知错误交给引擎统一固定日志及通用500处理，不暴露数据库或SDK异常文本。
      throw error;
    }
  });
  return app;
}

export function pluginRoutes(ctx: Context) {
  const app = new Hono();
  app.get('/', c => c.json({ plugins: ctx.pluginManager?.list() ?? [] }));
  app.on(['POST', 'DELETE'], ['/:id/:action', '/:id'], async c => {
    const manager = ctx.pluginManager;
    if (!manager) return c.json({ error: '插件管理服务不可用' }, 503);
    const name = c.req.param('action');
    const action = c.req.method === 'DELETE' && !name ? 'uninstall' : c.req.method === 'POST' ? name : undefined;
    if (!action || !['install', 'reload', 'enable', 'disable', 'uninstall'].includes(action)
      || (action === 'uninstall' && c.req.method !== 'DELETE')) return c.json({ error: '未知插件操作' }, 404);
    const raw = await c.req.text();
    let body: unknown = {};
    if (raw) {
      try { body = JSON.parse(raw); }
      catch { return c.json({ error: '需要有效的 JSON 对象' }, 400); }
    }
    const parsed = (action === 'install' || action === 'reload'
      ? z.object({ config: z.record(z.string(), z.unknown()).optional() }).strict() : z.object({}).strict()).safeParse(body);
    if (!parsed.success) return c.json({ error: '插件请求格式无效' }, 400);
    try {
      const plugin = manager.change(c.req.param('id')!, action as Action, 'config' in parsed.data ? parsed.data.config : undefined);
      return c.json({ plugin });
    } catch (error) {
      if (error instanceof OperationError) return c.json({ error: error.message }, error.status);
      throw error;
    }
  });
  return app;
}
