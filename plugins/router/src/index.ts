import type { ChatRequest } from '@whikol/core';
import { Service, type Context } from '@whikol/sdk';
import { z } from 'zod';

export const RouterStrategySchema = z.enum(['quality_first', 'cost_first', 'speed_first', 'balanced']);
export type RouterStrategy = z.infer<typeof RouterStrategySchema>;

const ProfileSchema = z.object({
  providerId: z.string().min(1),
  modelId: z.string().min(1),
  quality: z.number().min(0).max(100).optional(),
  latencyMs: z.number().finite().positive().optional(),
}).strict();

export const RouterConfigSchema = z.object({
  strategy: RouterStrategySchema.optional(),
  profiles: z.array(ProfileSchema).optional(),
}).strict().superRefine(({ profiles }, ctx) => {
  const known = new Set<string>();
  for (const [index, profile] of (profiles ?? []).entries()) {
    // 同一个模型的多份评分会使结果依赖配置书写顺序。
    const key = JSON.stringify([profile.providerId, profile.modelId]);
    if (known.has(key)) ctx.addIssue({ code: 'custom', path: ['profiles', index], message: '模型路由配置重复' });
    known.add(key);
  }
});

export type RouterConfig = z.infer<typeof RouterConfigSchema>;

export interface RouteSelection {
  providerId: string;
  modelId: string;
  strategy: RouterStrategy;
}

export class NoRouteError extends Error {
  override readonly name = 'NoRouteError';
}

interface Candidate {
  providerId: string;
  modelId: string;
  quality_first?: number;
  cost_first?: number;
  speed_first?: number;
}

type Metric = Exclude<RouterStrategy, 'balanced'>;

function rankMetric(candidates: Candidate[], metric: Metric) {
  const measured = new Set(candidates.map(item => item[metric]).filter(value => value !== undefined));
  const ascending = Array.from(measured).sort((a, b) => a - b);
  // 不同量纲统一为名次；完全缺失的指标不影响任何模型，有依据的指标优先于未知。
  return new Map(ascending.map((value, rank) => [value, 1 - rank / ascending.length]));
}

function compareId(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}

declare module 'cordis' {
  interface Context {
    router: RouterService;
  }
}

export class RouterService extends Service {
  static readonly inject = ['providerManager'];
  private readonly config: RouterConfig;
  private readonly profiles = new Map<string, z.infer<typeof ProfileSchema>>();
  private readonly counts = new Map<string, RouteSelection & { count: number }>();
  private total = 0;

  constructor(ctx: Context, config: RouterConfig = {}) {
    super(ctx, 'router');
    this.config = RouterConfigSchema.parse(config);
    for (const profile of this.config.profiles ?? []) {
      this.profiles.set(JSON.stringify([profile.providerId, profile.modelId]), profile);
    }
  }

  select(request: ChatRequest, strategy: RouterStrategy = this.config.strategy ?? 'balanced'): RouteSelection {
    const parts = request.messages.flatMap(message => message.content);
    const needsVision = parts.some(part => part.type === 'image');
    const needsTools = Boolean(request.tools?.length) || parts.some(part => part.type === 'tool_use' || part.type === 'tool_result');
    const candidates: Candidate[] = [];
    // 每次读取活跃 Provider，可立即响应插件注册与卸载。
    for (const { id: providerId, models, capabilities } of this.ctx.providerManager.list()) {
      if (needsVision && !capabilities.supportsVision) continue;
      if (needsTools && !capabilities.supportsToolUse) continue;
      if (request.maxTokens && request.maxTokens > capabilities.maxContextTokens) continue;
      for (const modelId of models) {
        if (request.model !== undefined && request.model !== modelId) continue;
        const profile = this.profiles.get(JSON.stringify([providerId, modelId]));
        const pricing = capabilities.pricing;
        candidates.push({
          providerId, modelId,
          // 缺少实际 token 比例时，将输入和输出单价等权比较，不估算本次账单。
          cost_first: pricing && pricing.inputPerMillion + pricing.outputPerMillion,
          quality_first: profile?.quality === undefined ? undefined : -profile.quality,
          speed_first: profile?.latencyMs,
        });
      }
    }
    if (!candidates.length) throw new NoRouteError('没有符合指定模型和请求能力的可用 Provider');

    const metrics: Metric[] = strategy === 'balanced' ? ['quality_first', 'cost_first', 'speed_first'] : [strategy];
    const ranks = metrics.map(metric => ({ metric, scores: rankMetric(candidates, metric) }));
    const scored = candidates.map(candidate => {
      let score = 0;
      for (const { metric, scores } of ranks) {
        const value = candidate[metric];
        if (value !== undefined) score += scores.get(value) ?? 0;
      }
      return { candidate, score };
    });
    // 同分使用固定标识排序，避免插件启动的先后顺序改变结果。
    scored.sort((a, b) => b.score - a.score || compareId(a.candidate.providerId, b.candidate.providerId)
      || compareId(a.candidate.modelId, b.candidate.modelId));
    const { providerId, modelId } = scored[0].candidate;
    const selection = { providerId, modelId, strategy };
    const key = JSON.stringify([providerId, modelId, strategy]);
    this.counts.set(key, { ...selection, count: (this.counts.get(key)?.count ?? 0) + 1 });
    this.total += 1;
    return selection;
  }

  stats() {
    // 返回快照，避免调用方修改统计对象。
    return { total: this.total, hits: Array.from(this.counts.values(), hit => ({ ...hit })) };
  }
}
