interface Samples {
  count: number;
  totalMs: number;
  maxMs: number;
  lastMs: number;
}

export class EnginePerformance {
  private readonly samples = new Map<'firstText' | 'pluginReady' | 'sqliteQuery', Samples>();

  record(metric: 'firstText' | 'pluginReady' | 'sqliteQuery', startedAt: number) {
    const elapsed = performance.now() - startedAt;
    const values = this.samples.get(metric) ?? { count: 0, totalMs: 0, maxMs: 0, lastMs: 0 };
    values.count++;
    values.totalMs += elapsed;
    values.maxMs = Math.max(values.maxMs, elapsed);
    values.lastMs = elapsed;
    this.samples.set(metric, values);
  }

  snapshot() {
    // 常量大小的聚合值便于长时间运行；诊断信息不包含输入、密钥或会话标识。
    return {
      rssBytes: process.memoryUsage.rss(),
      uptimeSeconds: process.uptime(),
      timings: Object.fromEntries(Array.from(this.samples, ([metric, value]) => [
        metric, { count: value.count, meanMs: value.totalMs / value.count, maxMs: value.maxMs, lastMs: value.lastMs },
      ])),
    };
  }
}
