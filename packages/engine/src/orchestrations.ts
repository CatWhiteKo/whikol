import { randomUUID } from 'node:crypto';
import type { Agent } from '@whikol/core';
import { WorkflowSchema } from '@whikol/plugin-orchestrator-workflow';
import { Hono } from 'hono';
import { z } from 'zod';
import { resolveChat } from './resolve-chat.js';
import { runChat } from './chat.js';
import type { WhikolKernel } from './kernel.js';

const goal = z.string().trim().min(1);
const agentId = z.string().min(1);
const agents = z
  .array(agentId)
  .nonempty()
  .refine((ids) => new Set(ids).size === ids.length, '角色重复');
const requestSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('basic'), goal, agentIds: agents }),
  z.object({
    mode: z.literal('debate'),
    goal,
    agentIds: agents,
    judgeId: agentId,
    rounds: z.number().int().positive(),
  }),
  z.object({ mode: z.literal('workflow'), goal, workflow: WorkflowSchema }),
]);

export function orchestrationRoutes(kernel: WhikolKernel, allowedTools: readonly string[]) {
  const app = new Hono();
  app.post('/run', async (c) => {
    const parsed = requestSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: parsed.error.message }, 400);
    const input = parsed.data;
    const storage = kernel.ctx.storage;
    if (!storage) return c.json({ error: '角色存储不可用' }, 503);
    const ids =
      input.mode === 'workflow'
        ? input.workflow.nodes.flatMap((n) => (n.agentId ? [n.agentId] : []))
        : input.mode === 'debate'
          ? [...input.agentIds, input.judgeId]
          : input.agentIds;
    const roles = new Map<string, Agent>();
    for (const id of new Set(ids)) {
      const agent = await storage.getAgent(id);
      if (!agent) return c.json({ error: '所选角色不存在' }, 404);
      roles.set(id, agent);
    }
    const permitted = (id: string) =>
      allowedTools.filter((name) => roles.get(id)?.allowedTools.includes(name));
    if (input.mode === 'workflow') {
      // 先检查整张图的显式工具节点，避免执行一半才发现下一步无法授权。
      for (const node of input.workflow.nodes) {
        if (
          node.type === 'tool' &&
          !kernel.ctx.toolRegistry
            .list(permitted(node.agentId!))
            .some((t) => t.name === node.toolName)
        ) {
          return c.json({ error: '工具未获授权或未注册' }, 403);
        }
      }
    }
    const signal = c.req.raw.signal;
    const invoke = async (id: string, prompt: string) => {
      signal.throwIfAborted();
      if (!roles.has(id)) throw new Error('角色不在此次编排中');
      const chat = await resolveChat(
        kernel,
        {
          agentId: id,
          providerId: 'auto',
          request: {
            messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
          },
        },
        allowedTools,
      );
      if (!chat.ok) throw new Error(typeof chat.error === 'string' ? chat.error : '模型请求无效');
      const result = await runChat(
        kernel,
        chat.session,
        chat.provider,
        allowedTools,
        undefined,
        signal,
        false,
      );
      return result.message.content.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('');
    };
    const callTool = async (id: string, name: string, args: Record<string, unknown>) => {
      signal.throwIfAborted();
      // 执行前再次读取角色权限，运行期间撤销的直接工具授权随即生效。
      const agent = await storage.getAgent(id);
      const result = await kernel.ctx.toolRegistry.execute(
        { id: randomUUID(), name, input: args },
        permitted(id).filter((tool) => agent?.allowedTools.includes(tool)),
      );
      if (result.isError) throw new Error(result.content);
      return result.content;
    };
    try {
      switch (input.mode) {
        case 'basic':
          return c.json(await kernel.ctx.basicOrchestrator.run(input, invoke));
        case 'debate':
          return c.json(await kernel.ctx.debateOrchestrator.run(input, invoke));
        case 'workflow':
          return c.json(await kernel.ctx.workflowOrchestrator.run(input, invoke, callTool));
      }
    } catch (error) {
      kernel.logger.warn({ mode: input.mode }, 'orchestration failed');
      return c.json({ error: error instanceof Error ? error.message : '编排运行失败' }, 422);
    }
  });
  return app;
}
