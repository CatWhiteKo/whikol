import { MemoryVectorService } from '@whikol/plugin-memory-vector';
import { sqliteStoragePlugin } from '@whikol/plugin-storage-sqlite';
import { SyncCloudService, type SyncSnapshot } from '@whikol/plugin-sync-cloud';
import { expect, it, vi } from 'vitest';
import { beginConversationActivity, ConversationBusy } from '../conversation-activity.js';
import { ConversationUndo } from '../conversation-undo.js';
import { WhikolKernel } from '../kernel.js';

async function fixture() {
  const kernel = new WhikolKernel({ logLevel: 'silent' });
  await kernel.loadPlugin('storage', sqliteStoragePlugin, { dbPath: ':memory:' }).await();
  await kernel.loadPlugin('memory', MemoryVectorService, { dbPath: ':memory:' }).await();
  await kernel.loadPlugin('sync', SyncCloudService, { type: 'webdav', url: 'https://fixture.invalid/history.json' }).await();
  return { kernel, storage: kernel.ctx.storage!, memory: kernel.ctx.memoryVector, sync: kernel.ctx.sync };
}

function cloud(...devices: Awaited<ReturnType<typeof fixture>>[]) {
  let snapshot: SyncSnapshot | undefined;
  for (const { sync } of devices) {
    vi.spyOn(sync.backend, 'pull').mockImplementation(async () => structuredClone(snapshot));
    vi.spyOn(sync.backend, 'push').mockImplementation(async value => { snapshot = structuredClone(value); });
  }
  return { read: () => snapshot, write: (value: SyncSnapshot) => { snapshot = structuredClone(value); } };
}

async function seed(device: Awaited<ReturnType<typeof fixture>>, id: string) {
  await device.storage.createConversation({ id, title: id });
  const message = await device.storage.addMessage({ id: `${id}-message`, conversationId: id,
    message: { role: 'user', content: [{ type: 'text', text: id }] } });
  device.memory.put({ conversationId: id, messageId: message.id, text: `人工记忆 ${id}` });
  return message;
}

it('三设备跨轮同步持续压制旧消息和会话，精确撤销恢复历史但不重建其他设备记忆', async () => {
  const one = await fixture(), two = await fixture(), stale = await fixture();
  const remote = cloud(one, two, stale);
  const undo = new ConversationUndo();
  try {
    const message = await seed(one, 'source');
    await seed(one, 'whole');
    await one.sync.sync(); await two.sync.sync(); await stale.sync.sync();
    two.memory.put({ conversationId: 'source', messageId: message.id, text: '设备二人工改稿' });
    two.memory.put({ conversationId: 'whole', messageId: 'whole-message', text: '整会话记忆' });
    await undo.removeMessage(one.storage, one.memory, 'source', message.id, one.kernel);
    const token = (await undo.remove(one.storage, one.memory, 'whole', one.kernel))!;
    await one.sync.sync(); await two.sync.sync(); await stale.sync.sync(); await one.sync.sync();
    expect(await two.storage.listMessages('source')).toEqual([]);
    expect(await stale.storage.getConversation('whole')).toBeUndefined();
    expect(two.memory.list()).toEqual([]);
    expect(remote.read()!.deletionEvents).toHaveLength(2);
    await undo.restore(one.storage, one.memory, token, one.kernel);
    await one.sync.sync(); await two.sync.sync(); await stale.sync.sync();
    expect(await two.storage.getConversation('whole')).toBeDefined();
    expect((await stale.storage.listMessages('whole')).map(item => item.id)).toEqual(['whole-message']);
    expect(await two.storage.listMessages('source')).toEqual([]);
    expect(one.memory.list().map(entry => entry.conversationId)).toEqual(['whole']);
    expect(two.memory.list()).toEqual([]);
  } finally { await Promise.all([one.kernel.dispose(), two.kernel.dispose(), stale.kernel.dispose()]); }
});

it('云端已接受后第二库失败，主库业务和事件及先前清理的向量完整补偿，重试成功', async () => {
  const device = await fixture();
  const remote = cloud(device);
  try {
    await seed(device, 'first'); await seed(device, 'second');
    const before = device.storage.exportSyncHistory(), memories = device.memory.list();
    remote.write({ protocolVersion: 2, deletionEvents: [
      { id: 'delete-first', type: 'delete', target: { kind: 'conversation', conversationId: 'first' } },
      { id: 'delete-second', type: 'delete', target: { kind: 'conversation', conversationId: 'second' } },
    ], conversations: [], messages: [] });
    const take = device.memory.takeConversation.bind(device.memory);
    vi.spyOn(device.memory, 'takeConversation').mockImplementationOnce(take).mockImplementationOnce(() => { throw new Error('vector failure'); });
    await expect(device.sync.sync()).rejects.toThrow('vector failure');
    expect(device.storage.exportSyncHistory()).toEqual(before);
    expect(device.memory.list()).toEqual(memories);
    expect(remote.read()!.conversations).toEqual([]);
    // 普通失败释放上传锁，允许用户重试，不能把云端已写误报成尚未发生。
    beginConversationActivity(device.kernel, 'first')();
    await device.sync.sync();
    expect(await device.storage.listConversations()).toEqual([]);
    expect(device.memory.list()).toEqual([]);
  } finally { await device.kernel.dispose(); }
});

it('生成期间在上传前拒绝删除同步；上传锁阻止目标聊天及撤销，允许无关会话', async () => {
  const device = await fixture();
  const remote = cloud(device);
  const undo = new ConversationUndo();
  try {
    await seed(device, 'source');
    remote.write({ protocolVersion: 2, deletionEvents: [
      { id: 'remote-delete', type: 'delete', target: { kind: 'conversation', conversationId: 'source' } },
    ], conversations: [], messages: [] });
    const stop = beginConversationActivity(device.kernel, 'source');
    await expect(device.sync.sync()).rejects.toBeInstanceOf(ConversationBusy);
    expect(device.sync.backend.push).not.toHaveBeenCalled();
    stop();
    // 用本机本次删除测试撤销锁，避免独立远端删除本身就使撤销无效。
    const token = (await undo.remove(device.storage, device.memory, 'source', device.kernel))!;
    remote.write(device.storage.exportSyncHistory());
    let uploaded!: () => void, proceed!: () => void;
    const entered = new Promise<void>(resolve => { uploaded = resolve; });
    const gate = new Promise<void>(resolve => { proceed = resolve; });
    vi.mocked(device.sync.backend.push).mockImplementationOnce(async () => { uploaded(); await gate; });
    const syncing = device.sync.sync();
    await entered;
    expect(() => beginConversationActivity(device.kernel, 'source')).toThrow(ConversationBusy);
    await expect(undo.restore(device.storage, device.memory, token, device.kernel)).rejects.toBeInstanceOf(ConversationBusy);
    await expect(undo.remove(device.storage, device.memory, 'source', device.kernel)).rejects.toBeInstanceOf(ConversationBusy);
    beginConversationActivity(device.kernel, 'unrelated')();
    proceed(); await syncing;
    expect((await undo.restore(device.storage, device.memory, token, device.kernel)).id).toBe('source');
  } finally { await device.kernel.dispose(); }
});

it('拉取等待中的删除本轮上传，上传等待中的新删除仍保留本地并在下一轮传播', async () => {
  const device = await fixture();
  const remote = cloud(device);
  const undo = new ConversationUndo();
  try {
    await seed(device, 'pull-delete'); await seed(device, 'push-delete');
    await device.sync.sync();
    const old = remote.read()!;
    let pulled!: () => void, continuePull!: () => void;
    const entered = new Promise<void>(resolve => { pulled = resolve; });
    const gate = new Promise<void>(resolve => { continuePull = resolve; });
    vi.mocked(device.sync.backend.pull).mockImplementationOnce(async () => { pulled(); await gate; return structuredClone(old); });
    const pulling = device.sync.sync(); await entered;
    await undo.remove(device.storage, device.memory, 'pull-delete', device.kernel);
    continuePull(); await pulling;
    expect(remote.read()!.conversations.map(item => item.id)).toEqual(['push-delete']);
    let pushed!: () => void, continuePush!: () => void;
    const enteredPush = new Promise<void>(resolve => { pushed = resolve; });
    const pushGate = new Promise<void>(resolve => { continuePush = resolve; });
    vi.mocked(device.sync.backend.push).mockImplementationOnce(async snapshot => { remote.write(snapshot); pushed(); await pushGate; });
    const pushing = device.sync.sync(); await enteredPush;
    await undo.remove(device.storage, device.memory, 'push-delete', device.kernel);
    continuePush(); await pushing;
    expect(await device.storage.listConversations()).toEqual([]);
    expect(device.storage.exportSyncHistory().deletionEvents).toHaveLength(2);
    await device.sync.sync();
    expect(remote.read()!.conversations).toEqual([]);
    expect(remote.read()!.deletionEvents).toHaveLength(2);
  } finally { await device.kernel.dispose(); }
});

it('向量补偿再次失败仍回滚主库，并封锁后续同步、聊天和删除，不能假报成功', async () => {
  const device = await fixture();
  const remote = cloud(device);
  const undo = new ConversationUndo();
  try {
    await seed(device, 'first'); await seed(device, 'second');
    const before = device.storage.exportSyncHistory();
    remote.write({ protocolVersion: 2, deletionEvents: [
      { id: 'delete-first', type: 'delete', target: { kind: 'conversation', conversationId: 'first' } },
      { id: 'delete-second', type: 'delete', target: { kind: 'conversation', conversationId: 'second' } },
    ], conversations: [], messages: [] });
    const take = device.memory.takeConversation.bind(device.memory);
    vi.spyOn(device.memory, 'takeConversation').mockImplementationOnce(take).mockImplementationOnce(() => { throw new Error('take failed'); });
    vi.spyOn(device.memory, 'restoreConversation').mockImplementationOnce(() => { throw new Error('restore failed'); });
    await expect(device.sync.sync()).rejects.toBeInstanceOf(AggregateError);
    expect(device.storage.exportSyncHistory()).toEqual(before);
    expect(device.memory.list().map(entry => entry.conversationId)).toEqual(['second']);
    const uploaded = vi.mocked(device.sync.backend.push).mock.calls.length;
    await expect(device.sync.sync()).rejects.toBeInstanceOf(AggregateError);
    expect(device.sync.backend.push).toHaveBeenCalledTimes(uploaded);
    expect(() => beginConversationActivity(device.kernel, 'first')).toThrow(AggregateError);
    expect(() => beginConversationActivity(device.kernel, 'unrelated')).toThrow(AggregateError);
    await expect(undo.remove(device.storage, device.memory, 'second', device.kernel)).rejects.toBeInstanceOf(AggregateError);
  } finally { await device.kernel.dispose(); }
});
