import { Context } from '@whikol/sdk';
import { expect, it, vi } from 'vitest';
import { DebateService } from './index.js';

it('两轮辩论依序传递上下文，裁判在最后一次发言后总结', async () => {
  const ctx = new Context();
  await ctx.use(DebateService).await();
  let turns = 0;
  const invoke = vi.fn(async (_id: string, _prompt: string) => `发言 ${++turns}`);
  const result = await ctx.debateOrchestrator.run({ goal: '审阅方案', rounds: 2, agentIds: ['甲', '乙'], judgeId: '裁判' }, invoke);
  expect(invoke.mock.calls.map(([id]) => id)).toEqual(['甲', '乙', '甲', '乙', '裁判']);
  invoke.mock.calls.forEach(([, prompt], index) => {
    for (let turn = 1; turn <= index; turn++) expect(prompt).toContain(`发言 ${turn}`);
  });
  expect(result.output).toBe('发言 5');
  expect(result.steps).toHaveLength(5);
});
