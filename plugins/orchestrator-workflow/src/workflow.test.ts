import { Context } from '@whikol/sdk';
import { expect, it, vi } from 'vitest';
import { WorkflowService, type Workflow } from './index.js';

const layout = { x: 10, y: 20 };
const workflow: Workflow = {
  nodes: [
    { ...layout, id: 'end', type: 'output' },
    { ...layout, id: 'start', type: 'input' },
    { ...layout, id: 'if', type: 'condition', contains: '提取' },
    { ...layout, id: 'read', type: 'tool', agentId: 'a', toolName: 'read', arguments: { file: 'notes' } },
    { ...layout, id: 'draft', type: 'agent', agentId: 'b', prompt: '起草' },
    { ...layout, id: 'join', type: 'merge' },
  ],
  edges: [
    { from: 'start', to: 'if' }, { from: 'if', to: 'read', when: 'true' },
    { from: 'if', to: 'draft', when: 'false' }, { from: 'read', to: 'join' },
    { from: 'draft', to: 'join' }, { from: 'join', to: 'end' },
  ],
};

it('按条件执行一侧，并允许跳过的分支在汇聚处重新合流', async () => {
  const ctx = new Context();
  await ctx.use(WorkflowService).await();
  const invoke = vi.fn(async () => '草稿');
  const call = vi.fn(async () => '工具结果');
  for (const [goal, output, skipped] of [['提取详情', '工具结果', 'draft'], ['创建文档', '草稿', 'read']]) {
    const result = await ctx.workflowOrchestrator.run({ goal, workflow }, invoke, call);
    expect(result.output).toBe(output);
    expect(result.steps.find(step => step.id === skipped)?.status).toBe('skipped');
  }
  expect(invoke.mock.calls).toEqual([['b', '起草\n\n创建文档']]);
  expect(call.mock.calls).toEqual([['a', 'read', { file: 'notes' }]]);
});

it('在调用模型或工具前拒绝环和悬空连线', async () => {
  const ctx = new Context();
  await ctx.use(WorkflowService).await();
  const invoke = vi.fn(), call = vi.fn();
  for (const edge of [{ from: 'join', to: 'if' }, { from: 'read', to: 'missing' }]) {
    const invalid = { ...workflow, edges: [...workflow.edges, edge] };
    await expect(ctx.workflowOrchestrator.run({ goal: '审查', workflow: invalid }, invoke, call)).rejects.toThrow();
  }
  expect(invoke).not.toHaveBeenCalled();
  expect(call).not.toHaveBeenCalled();
});
