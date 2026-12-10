import { afterEach, expect, it, vi } from 'vitest';
import { ConversationUndoError, engineClient, type Conversation } from '../lib/engine-client.js';

vi.hoisted(() => vi.stubGlobal('localStorage', { getItem: () => null }));
import { useChatStore } from './chat-store.js';

const conversation = (id: string): Conversation => ({ id, title: id, createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z', pinned: false, archived: false });
afterEach(() => { vi.restoreAllMocks(); useChatStore.setState(useChatStore.getInitialState()); });

it('恢复只合并一条，保留等待期间的新会话、同步内容、当前选择和消息', async () => {
  const removed = conversation('removed');
  const existing = conversation('existing');
  useChatStore.setState({ ...useChatStore.getInitialState(), conversations: [removed, existing], activeConversationId: existing.id });
  vi.spyOn(engineClient, 'deleteConversation').mockResolvedValue('undo-token');
  await useChatStore.getState().deleteConversation(removed.id);
  let resolve!: (value: Conversation) => void;
  vi.spyOn(engineClient, 'undoDeleteConversation').mockImplementation(() => new Promise(done => { resolve = done; }));
  const pending = useChatStore.getState().undoDeleteConversation();
  const created = conversation('created-later');
  const synced = { ...existing, title: '同步修改后' };
  const messages = [{ id: 'new-message', role: 'user' as const, content: [{ type: 'text' as const, text: '新输入' }] }];
  useChatStore.setState({ conversations: [created, synced], activeConversationId: created.id, messages });
  resolve({ ...removed, updatedAt: '2026-12-01T00:00:01Z' });
  await pending;
  expect(useChatStore.getState().conversations).toEqual(expect.arrayContaining([created, synced, expect.objectContaining({ id: removed.id })]));
  expect(useChatStore.getState().activeConversationId).toBe(created.id);
  expect(useChatStore.getState().messages).toBe(messages);
  expect(useChatStore.getState().deletedConversationToken).toBeNull();
});

it('删除失败保留旧槽，撤销冲突可重试而过期令牌被清空', async () => {
  useChatStore.setState({ ...useChatStore.getInitialState(), deletedConversationToken: 'old-token' });
  vi.spyOn(engineClient, 'deleteConversation').mockRejectedValue(new Error('fixture failure'));
  await useChatStore.getState().deleteConversation('missing');
  expect(useChatStore.getState().deletedConversationToken).toBe('old-token');
  const undo = vi.spyOn(engineClient, 'undoDeleteConversation').mockRejectedValueOnce(new ConversationUndoError(409))
    .mockRejectedValueOnce(new ConversationUndoError(404));
  await useChatStore.getState().undoDeleteConversation();
  expect(useChatStore.getState().deletedConversationToken).toBe('old-token');
  await useChatStore.getState().undoDeleteConversation();
  expect(undo).toHaveBeenCalledTimes(2);
  expect(useChatStore.getState().deletedConversationToken).toBeNull();
});
