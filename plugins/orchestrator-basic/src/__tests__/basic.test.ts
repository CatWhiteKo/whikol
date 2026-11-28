import { Context } from '@whikol/sdk';
import { expect, it, vi } from 'vitest';
import { BasicService } from '../index.js';

function task(id: string, dependsOn: string[] = [], agentId = 'writer') {
  return { id, agentId, prompt: id, dependsOn };
}

it('三个独立任务同时工作，后续任务读取依赖结果并由协调角色汇总', async () => {
  const ctx = new Context();
  await ctx.use(BasicService).await();
  const tasks = [task('a'), task('b'), task('c'), task('d', ['a', 'b', 'c'])];
  const started: string[] = [];
  vi.useFakeTimers();
  try {
    const running = ctx.basicOrchestrator.run({ goal: '综合分析', agentIds: ['coordinator', 'writer'] }, async (agent, prompt) => {
      if (agent === 'coordinator') {
        if (prompt.includes('仅返回 JSON')) return JSON.stringify({ tasks });
        expect(prompt).toContain('result-d');
        return '汇总';
      }
      const { task: id, dependencies } = JSON.parse(prompt.split('\n')[1]) as {
        task: string; dependencies: { output: string }[];
      };
      started.push(id);
      if (id === 'd') expect(dependencies.map(item => item.output)).toEqual(['result-a', 'result-b', 'result-c']);
      await new Promise(resolve => setTimeout(resolve, 100));
      return 'result-' + id;
    });
    // 虚拟时钟使并发验收独立于 CI 负载：三个独立任务只需一个时间片。
    await vi.advanceTimersByTimeAsync(0);
    expect(started).toEqual(['a', 'b', 'c']);
    await vi.advanceTimersByTimeAsync(100);
    expect(started).toEqual(['a', 'b', 'c', 'd']);
    await vi.advanceTimersByTimeAsync(100);
    const result = await running;
    expect(result.output).toBe('汇总');
    expect(result.steps.map(step => step.output)).toEqual(['result-a', 'result-b', 'result-c', 'result-d']);
  } finally {
    vi.useRealTimers();
  }
});

it.each([
  [task('ready'), task('a', ['b']), task('b', ['a'])],
  [task('ready'), task('a', ['missing'])],
  [task('ready'), task('a', [], 'unselected')],
  Array.from({ length: 13 }, (_, index) => task(String(index))),
].map(tasks => ({ tasks })))('计划不合法时不会启动任何执行角色', async ({ tasks }) => {
  const ctx = new Context();
  await ctx.use(BasicService).await();
  const invoke = vi.fn(async () => JSON.stringify({ tasks }));
  await expect(ctx.basicOrchestrator.run({ goal: '目标', agentIds: ['writer'] }, invoke)).rejects.toThrow();
  expect(invoke).toHaveBeenCalledTimes(1);
});
