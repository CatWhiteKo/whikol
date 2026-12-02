import type { Message } from '@whikol/core';
import type { MemoryInput } from '@whikol/plugin-memory-vector';
import { activeDeletionTargets } from '@whikol/sdk';
import { Hono } from 'hono';
import { z } from 'zod';
import type { WhikolKernel } from './kernel.js';

export function memoryText(message: Message | undefined): string {
  if (!message || !['user', 'assistant'].includes(message.role)) return '';
  // 工具、附件和中间调用都不应作为用户历史事实参与检索。
  if (message.content.some(part => part.type === 'tool_use')) return '';
  return Array.from(message.content.flatMap(part => part.type === 'text' ? [part.text] : []).join('\n').trim()).slice(0, 4000).join('');
}

export async function importChatHistory(kernel: WhikolKernel) {
  const { memoryVector, storage } = kernel.ctx;
  if (!storage) return;
  try {
    // 两库提交之间硬中断会留下旧向量；每次启动都先服从有效墓碑，不能被一次导入标记短路。
    memoryVector.purgeDeletedTargets(activeDeletionTargets(storage.exportSyncHistory().deletionEvents));
  } catch (error) {
    kernel.logger.error('startup memory deletion cleanup failed');
    throw error;
  }
  if (memoryVector.hasImportedHistory()) return;
  const entries: MemoryInput[] = [];
  for (const conversation of await storage.listConversations({ includeArchived: true })) {
    for (const message of await storage.listMessages(conversation.id)) {
      const text = memoryText(message);
      if (text) entries.push({ conversationId: conversation.id, messageId: message.id, text });
    }
  }
  memoryVector.importHistoryOnce(() => entries);
}

export function memoryRoutes(kernel: WhikolKernel) {
  const app = new Hono();
  app.use('*', async (c, next) => {
    if (!kernel.ctx.memoryVector) return c.json({ error: '记忆服务未启用' }, 503);
    await next();
  });
  app.get('/', c => {
    const query = c.req.query('q')?.trim();
    const memory = kernel.ctx.memoryVector;
    return c.json({ memories: query ? memory.search(query, 100) : memory.list() });
  });
  app.patch('/:id', async c => {
    const body = z.object({ text: z.string().trim().min(1).max(16000) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return c.json({ error: '记忆正文须为 1 至 16000 个字符' }, 400);
    const memory = kernel.ctx.memoryVector.update(c.req.param('id'), body.data.text);
    return memory ? c.json({ memory }) : c.json({ error: '记忆不存在' }, 404);
  });
  app.delete('/:id', c => kernel.ctx.memoryVector.remove(c.req.param('id'))
    ? c.json({ deleted: true }) : c.json({ error: '记忆不存在' }, 404));
  return app;
}
