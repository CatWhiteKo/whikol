import { Context, hasBalancedToolMessages } from '@whikol/sdk';
import type { ContentPart, MessageRole } from '@whikol/core';
import { expect, it } from 'vitest';
import { SqliteStorageService } from '../index.js';

async function fixture() {
  const ctx = new Context();
  const fiber = await ctx.use(SqliteStorageService, { dbPath: ':memory:' }).await();
  const storage = ctx.storage!;
  await storage.createConversation({ id: 'conversation' });
  const add = (role: MessageRole, content: ContentPart[]) => storage.addMessage({ conversationId: 'conversation', message: { role, content } });
  return { storage, add, close: () => fiber.dispose() };
}
const call = (id: string): ContentPart => ({ type: 'tool_use', id, name: 'fixture', input: {} });
const result = (toolUseId: string): ContentPart => ({ type: 'tool_result', toolUseId, content: 'actual result' });

it('只补末尾缺失结果，保留已执行结果与原消息，版本前进且重复恢复零写入', async () => {
  const { storage, add, close } = await fixture();
  try {
    await add('user', [{ type: 'text', text: 'start' }]);
    await add('assistant', [call('first'), call('second')]);
    await add('tool', [result('first')]);
    const before = storage.exportSyncHistory();
    expect(storage.recoverInterruptedToolCalls()).toEqual({ recoveredConversations: 1, recoveredCalls: 1, skippedConversations: 0 });
    const after = storage.exportSyncHistory();
    expect(after.messages.slice(0, 3)).toEqual(before.messages);
    expect(after.messages[3].content).toEqual([{ type: 'tool_result', toolUseId: 'second', content: '上次运行中断，工具可能已执行，结果未知', isError: true }]);
    expect(after.conversations[0].updatedAt > before.conversations[0].updatedAt).toBe(true);
    expect(hasBalancedToolMessages(after.messages)).toBe(true);
    expect(storage.recoverInterruptedToolCalls()).toEqual({ recoveredConversations: 0, recoveredCalls: 0, skippedConversations: 0 });
    expect(storage.exportSyncHistory()).toEqual(after);
  } finally { await close(); }
});

it.each(['non-tail', 'unknown-result', 'duplicate-call', 'duplicate-result', 'empty-id'])('腐坏 %s 不被当作中断修复', async mode => {
  const { storage, add, close } = await fixture();
  try {
    await add('assistant', mode === 'duplicate-call' ? [call('first'), call('first')] : [call(mode === 'empty-id' ? '' : 'first')]);
    if (mode === 'non-tail') await add('user', [{ type: 'text', text: 'unexpected' }]);
    if (mode === 'unknown-result') await add('tool', [result('unknown')]);
    if (mode === 'duplicate-result') await add('tool', [result('first'), result('first')]);
    const before = storage.exportSyncHistory();
    expect(storage.recoverInterruptedToolCalls()).toEqual({ recoveredConversations: 0, recoveredCalls: 0, skippedConversations: 1 });
    expect(storage.exportSyncHistory()).toEqual(before);
  } finally { await close(); }
});
