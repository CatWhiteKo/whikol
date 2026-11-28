import { AGENT_TEMPLATES, AgentInputSchema, AgentInUseError } from '@whikol/core';
import { Hono } from 'hono';
import type { WhikolKernel } from './kernel.js';

export function agentRoutes(kernel: WhikolKernel) {
  const app = new Hono();
  app.get('/templates', (c) => c.json({ templates: AGENT_TEMPLATES }));
  app.get('/', async (c) => {
    const storage = kernel.ctx.storage;
    return storage
      ? c.json({ agents: await storage.listAgents() })
      : c.json({ error: 'Storage service unavailable' }, 503);
  });
  app.get('/:id', async (c) => {
    const storage = kernel.ctx.storage;
    if (!storage) return c.json({ error: 'Storage service unavailable' }, 503);
    const agent = await storage.getAgent(c.req.param('id'));
    return agent ? c.json({ agent }) : c.json({ error: '角色不存在' }, 404);
  });
  app.on(['POST', 'PUT'], ['/', '/:id'], async (c) => {
    const id = c.req.param('id');
    if ((c.req.method === 'POST') !== !id) return c.notFound();
    const storage = kernel.ctx.storage;
    if (!storage) return c.json({ error: 'Storage service unavailable' }, 503);
    // 创建、编辑以及从 JSON 导入使用同一份角色定义，外部文件不能指定数据库主键。
    const parsed = AgentInputSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: parsed.error.message }, 400);
    if (!id) return c.json({ agent: await storage.createAgent(parsed.data) }, 201);
    const agent = await storage.updateAgent(id, parsed.data);
    return agent ? c.json({ agent }) : c.json({ error: '角色不存在' }, 404);
  });
  app.delete('/:id', async (c) => {
    const storage = kernel.ctx.storage;
    if (!storage) return c.json({ error: 'Storage service unavailable' }, 503);
    try {
      return (await storage.deleteAgent(c.req.param('id')))
        ? c.json({ deleted: true })
        : c.json({ error: '角色不存在' }, 404);
    } catch (error) {
      if (error instanceof AgentInUseError) return c.json({ error: error.message }, 409);
      throw error;
    }
  });
  return app;
}

export async function conversationTools(
  kernel: WhikolKernel,
  global: readonly string[],
  conversationId: unknown,
) {
  if (conversationId === undefined) return global;
  if (typeof conversationId !== 'string') return [];
  const storage = kernel.ctx.storage;
  const conversation = await storage?.getConversation(conversationId);
  if (!conversation) return [];
  if (!conversation.agentId) return global;
  const agent = await storage?.getAgent(conversation.agentId);
  return global.filter((name) => agent?.allowedTools.includes(name));
}
