import { MemoryVectorService } from '@whikol/plugin-memory-vector';
import { sqliteStoragePlugin } from '@whikol/plugin-storage-sqlite';
import type { ChatChunk, ChatRequest } from '@whikol/core';
import { expect, it, vi } from 'vitest';
import { WhikolKernel } from '../kernel.js';
import { startEngineServer } from '../server.js';
import { ConversationUndo } from '../conversation-undo.js';
import { resolveChat } from '../resolve-chat.js';
import { runChat } from '../chat.js';
import { once } from 'node:events';
import { WebSocket } from 'ws';

async function fixture() {
  const kernel = new WhikolKernel({ logLevel: 'silent' });
  await kernel.loadPlugin('storage', sqliteStoragePlugin, { dbPath: ':memory:' }).await();
  await kernel.loadPlugin('memory', MemoryVectorService, { dbPath: ':memory:' }).await();
  const seen: ChatRequest[] = [];
  kernel.ctx.providerManager.register({
    id: 'fixture', name: 'fixture', models: ['model'],
    capabilities: { supportsVision: true, supportsToolUse: false, supportsStreaming: true,
      supportedModalities: ['text', 'image'], maxContextTokens: 10000 },
    async healthCheck() { return { status: 'healthy' }; },
    async *chat(request: ChatRequest): AsyncGenerator<ChatChunk> {
      seen.push(request);
      yield { type: 'text_delta', text: 'reply' };
      yield { type: 'done' };
    },
  });
  const storage = kernel.ctx.storage!;
  const conversation = await storage.createConversation({ title: 'source' });
  const add = (text: string, role: 'user' | 'assistant' = 'user') => storage.addMessage({
    conversationId: conversation.id, message: { role, content: [{ type: 'text', text }] },
  });
  return { kernel, storage, conversation, add, seen, memory: kernel.ctx.memoryVector };
}

it('编辑使用持久历史、保留图片和来源，独立快照不受源会话后续删除影响', async () => {
  const { kernel, storage, conversation, add, seen } = await fixture();
  try {
    await add('first'); await add('answer', 'assistant');
    const original = await add('old'); await add('later', 'assistant');
    const content = [{ type: 'text', text: ' edited ' }, { type: 'image', source: { type: 'url', url: 'https://example.com/image.png' } }];
    const selected = await resolveChat(kernel, { providerId: 'fixture', conversationId: conversation.id,
      editFrom: { messageId: original.id, content }, request: { model: 'model', messages: [{ role: 'user', content: [{ type: 'text', text: 'forged' }] }] } });
    expect(selected.ok).toBe(true);
    if (!selected.ok) throw new Error(JSON.stringify(selected.error));
    const before = await storage.listMessages(conversation.id);
    expect(before).toHaveLength(4);
    storage.takeConversation(conversation.id);
    const result = await runChat(kernel, selected.session, selected.provider, [], undefined, undefined, false);
    const history = await storage.listMessages(result.conversationId);
    expect(history.map(message => message.content)).toEqual([before[0].content, before[1].content, content, [{ type: 'text', text: 'reply' }]]);
    expect(history[2].parentId).toBe(original.id);
    expect(history[3].parentId).toBe(original.id);
    expect(history.every(message => !before.some(old => old.id === message.id))).toBe(true);
    expect(seen[0].messages).toHaveLength(3);
    expect((await storage.getConversation(result.conversationId))?.title).toBe('source');
  } finally { await kernel.dispose(); }
});

it('HTTP 单删按双 ID 隔离、更新版本、精确清理记忆，并拒绝破坏工具配对', async () => {
  const { kernel, storage, conversation, add, memory } = await fixture();
  const server = await startEngineServer(kernel, { port: 0 });
  const base = `http://127.0.0.1:${server.port}`;
  const remove = (id: string, messageId: string) => fetch(`${base}/conversations/${id}/messages/${messageId}`, { method: 'DELETE' });
  try {
    const user = await add('target'); const reply = await add('answer', 'assistant');
    const other = await storage.createConversation();
    memory.put({ conversationId: conversation.id, messageId: user.id, text: 'edited memory' });
    memory.put({ conversationId: other.id, messageId: user.id, text: 'same id foreign memory' });
    const before = (await storage.getConversation(conversation.id))!;
    const baseline = storage.exportSyncHistory();
    expect((await remove(other.id, user.id)).status).toBe(404);
    const response = await remove(conversation.id, user.id);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ deleted: true, messages: [reply] });
    expect((await storage.getConversation(conversation.id))!.updatedAt > before.updatedAt).toBe(true);
    const deletedVersion = (await storage.getConversation(conversation.id))!.updatedAt;
    await storage.importSyncHistory({ ...baseline, conversations: [{ ...before, title: 'in-flight remote title' }] }, baseline);
    expect(await storage.listMessages(conversation.id)).toEqual([reply]);
    expect(await storage.getConversation(conversation.id)).toMatchObject({ title: before.title, updatedAt: deletedVersion });
    expect(memory.list().map(entry => entry.conversationId)).toEqual([other.id]);
    const call = await storage.addMessage({ conversationId: conversation.id,
      message: { role: 'assistant', content: [{ type: 'tool_use', id: 'call', name: 'tool', input: {} }] } });
    const result = await storage.addMessage({ conversationId: conversation.id,
      message: { role: 'tool', content: [{ type: 'tool_result', toolUseId: 'call', content: 'ok' }] } });
    const exact = storage.snapshotConversation(conversation.id);
    expect((await remove(conversation.id, call.id)).status).toBe(409);
    expect((await remove(conversation.id, result.id)).status).toBe(409);
    expect(storage.snapshotConversation(conversation.id)).toEqual(exact);
    expect((await remove(conversation.id, reply.id)).status).toBe(200);
  } finally { await server.close(); await kernel.dispose(); }
});

it('第二库删除失败精确补偿消息顺序、元数据和版本，不消费整会话撤销槽', async () => {
  const { kernel, storage, conversation, add, memory } = await fixture();
  try {
    const undo = new ConversationUndo();
    const discarded = await storage.createConversation();
    const token = (await undo.remove(storage, memory, discarded.id))!;
    const first = await add('first'); await add('middle', 'assistant'); await add('last');
    memory.put({ conversationId: conversation.id, messageId: first.id, text: 'manual edit' });
    const exact = storage.snapshotConversation(conversation.id);
    const memories = memory.list();
    vi.spyOn(memory, 'takeMessage').mockImplementationOnce(() => { throw new Error('second database failure'); });
    await expect(undo.removeMessage(storage, memory, conversation.id, first.id, kernel)).rejects.toThrow('second database failure');
    expect(storage.snapshotConversation(conversation.id)).toEqual(exact);
    expect(memory.list()).toEqual(memories);
    expect((await undo.restore(storage, memory, token)).id).toBe(discarded.id);
  } finally { await kernel.dispose(); }
});

it('runChat 活动期间 HTTP 整删和单删都返回409，结束或异常后释放计数', async () => {
  const { kernel, storage, conversation, add } = await fixture();
  const target = await add('old');
  const server = await startEngineServer(kernel, { port: 0 });
  const base = `http://127.0.0.1:${server.port}`;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const selected = await resolveChat(kernel, { providerId: 'fixture', conversationId: conversation.id,
    request: { messages: [{ role: 'user', content: [{ type: 'text', text: 'new' }] }] } });
  if (!selected.ok) throw new Error('fixture resolve');
  const pending = runChat(kernel, selected.session, { ...selected.provider,
    async *chat(): AsyncGenerator<ChatChunk> { await gate; yield { type: 'text_delta', text: 'partial' }; throw new Error('stream failed'); } }, []);
  const failure = expect(pending).rejects.toThrow('stream failed');
  try {
    expect((await fetch(`${base}/conversations/${conversation.id}`, { method: 'DELETE' })).status).toBe(409);
    expect((await fetch(`${base}/conversations/${conversation.id}/messages/${target.id}`, { method: 'DELETE' })).status).toBe(409);
    expect(await storage.getConversation(conversation.id)).toBeDefined();
    release(); await failure;
    expect((await fetch(`${base}/conversations/${conversation.id}/messages/${target.id}`, { method: 'DELETE' })).status).toBe(200);
  } finally { release(); await server.close(); await kernel.dispose(); }
});

it('编辑拒绝错误目标、伪造工具块、互斥参数及未注册模型，不写入新会话', async () => {
  const { kernel, storage, conversation, add } = await fixture();
  try {
    const user = await add('source'); const assistant = await add('reply', 'assistant');
    const base = { providerId: 'fixture', conversationId: conversation.id, request: { model: 'model', messages: [] } };
    for (const extra of [
      { editFrom: { messageId: assistant.id, content: [{ type: 'text', text: 'bad' }] } },
      { editFrom: { messageId: user.id, content: [{ type: 'tool_use', id: 'x', name: 'x', input: {} }] } },
      { editFrom: { messageId: user.id, content: [{ type: 'text', text: 'ok' }] }, regenerateFrom: assistant.id },
      { editFrom: { messageId: user.id, content: [{ type: 'text', text: 'ok' }] }, request: { model: 'missing', messages: [] } },
    ]) expect((await resolveChat(kernel, { ...base, ...extra })).ok).toBe(false);
    expect(await storage.listConversations()).toHaveLength(1);
    expect(await storage.listMessages(conversation.id)).toHaveLength(2);
  } finally { await kernel.dispose(); }
});

it('HTTP 与 WS 编辑均继承服务端角色，遵循模型与视觉能力限制并保留完整工具历史', async () => {
  const { kernel, storage, conversation, add, seen } = await fixture();
  const agent = await storage.createAgent({ name: 'role', systemPrompt: 'trusted system', allowedTools: [] });
  await storage.updateConversation(conversation.id, { agentId: agent.id });
  await add('first');
  await storage.addMessage({ conversationId: conversation.id, message: { role: 'assistant', content: [{ type: 'tool_use', id: 'c', name: 'tool', input: {} }] } });
  await storage.addMessage({ conversationId: conversation.id, message: { role: 'tool', content: [{ type: 'tool_result', toolUseId: 'c', content: 'done' }] } });
  const target = await add('old');
  const exact = storage.snapshotConversation(conversation.id);
  const server = await startEngineServer(kernel, { port: 0 });
  const base = `http://127.0.0.1:${server.port}`;
  const body = { providerId: 'fixture', agentId: 'forged', conversationId: conversation.id,
    editFrom: { messageId: target.id, content: [{ type: 'text', text: 'modified' }] }, request: { messages: [] } };
  const socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
  const opened = once(socket, 'open');
  try {
    const response = await fetch(`${base}/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    expect(response.status).toBe(200);
    const result = await response.json() as { conversationId: string };
    expect((await storage.getConversation(result.conversationId))?.agentId).toBe(agent.id);
    await opened;
    const complete = new Promise<{ conversationId: string }>((resolve, reject) => {
      socket.on('message', raw => {
        const event = JSON.parse(raw.toString()) as { type: string; conversationId: string; error?: string };
        if (event.type === 'complete') resolve(event);
        if (event.type === 'error') reject(new Error(event.error));
      });
    });
    socket.send(JSON.stringify({ ...body, type: 'chat' }));
    const ws = await complete;
    expect((await storage.getConversation(ws.conversationId))?.agentId).toBe(agent.id);
    expect(seen.map(request => request.systemPrompt)).toEqual(['trusted system', 'trusted system']);
    expect(seen[0].messages.map(message => message.role)).toEqual(['user', 'assistant', 'tool', 'user']);
    expect(storage.snapshotConversation(conversation.id)).toEqual(exact);
    const provider = kernel.ctx.providerManager.get('fixture')!;
    const noVision = vi.spyOn(kernel.ctx.providerManager, 'get').mockReturnValue({ ...provider, capabilities: { ...provider.capabilities, supportsVision: false } });
    const rejected = await resolveChat(kernel, { ...body, editFrom: { messageId: target.id,
      content: [{ type: 'image', source: { type: 'url', url: 'https://example.com/image.png' } }] } });
    expect(rejected).toMatchObject({ ok: false, status: 422 });
    noVision.mockRestore();
  } finally { socket.close(); await server.close(); await kernel.dispose(); }
});
