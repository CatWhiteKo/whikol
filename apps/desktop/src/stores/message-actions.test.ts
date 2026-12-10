import { afterEach, expect, it, vi } from 'vitest';
import { engineClient, type ChatMessage } from '../lib/engine-client.js';

vi.hoisted(() => vi.stubGlobal('localStorage', { getItem: () => null }));
import { useChatStore } from './chat-store.js';

const original: ChatMessage = { id: 'question', persisted: true, role: 'user', content: [
  { type: 'text', text: '旧问题' }, { type: 'image', source: { type: 'url', url: 'https://example.test/image.png' } },
] };
const seed = () => useChatStore.setState({ ...useChatStore.getInitialState(), engineHealthy: true, activeConversationId: 'source', messages: [original] });
afterEach(() => { vi.restoreAllMocks(); useChatStore.setState(useChatStore.getInitialState()); });

it('编辑只提交目标与修改内容，保留图片与原记录，迟到分支不抢回当前会话', async () => {
  seed();
  const stream = vi.spyOn(engineClient, 'streamChat').mockReturnValue(() => {});
  vi.spyOn(engineClient, 'listConversations').mockResolvedValue([]);
  useChatStore.getState().editMessage(original.id, ' 新问题 ');
  const [input, handlers] = stream.mock.calls[0];
  expect(input).toMatchObject({ conversationId: 'source', providerId: 'auto', messages: [],
    editFrom: { messageId: original.id, content: [{ type: 'text', text: ' 新问题 ' }, original.content[1]] } });
  expect(useChatStore.getState().messages).toEqual([original]);
  const later: ChatMessage[] = [{ id: 'later', role: 'assistant', content: [{ type: 'text', text: '另一会话' }] }];
  useChatStore.setState({ activeConversationId: 'later', messages: later });
  handlers.onComplete({ conversationId: 'branch', message: { id: 'answer', role: 'assistant', content: [] } });
  await Promise.resolve();
  expect(useChatStore.getState().activeConversationId).toBe('later');
  expect(useChatStore.getState().messages).toBe(later);
});

it('删除等待期间阻止新发送与重复删除，迟到回执不覆盖后来载入的历史', async () => {
  seed();
  let resolve!: (messages: ChatMessage[]) => void;
  const remove = vi.spyOn(engineClient, 'deleteMessage').mockImplementation(() => new Promise(done => { resolve = done; }));
  vi.spyOn(engineClient, 'listConversations').mockResolvedValue([]);
  const stream = vi.spyOn(engineClient, 'streamChat');
  const pending = useChatStore.getState().deleteMessage(original.id);
  await useChatStore.getState().sendMessage('不能抢跑');
  expect(stream).not.toHaveBeenCalled();
  expect(await useChatStore.getState().deleteMessage(original.id)).toBe(false);
  expect(remove).toHaveBeenCalledTimes(1);
  const later = [{ ...original, id: 'later', content: [{ type: 'text' as const, text: '重新载入的新记录' }] }];
  useChatStore.setState({ messages: [...later, original] });
  resolve([]);
  expect(await pending).toBe(true);
  expect(useChatStore.getState().messages).toEqual(later);
  expect(useChatStore.getState().messageMutationPending).toBe(false);
});

it('删除失败保留原内容，已成功删除后的列表刷新失败不冒充删除失败', async () => {
  seed();
  vi.spyOn(engineClient, 'deleteMessage').mockRejectedValueOnce(new Error('配对工具不能拆开')).mockResolvedValueOnce([]);
  vi.spyOn(engineClient, 'listConversations').mockRejectedValue(new Error('刷新失败'));
  expect(await useChatStore.getState().deleteMessage(original.id)).toBe(false);
  expect(useChatStore.getState().messages).toEqual([original]);
  expect(useChatStore.getState().error).toContain('配对工具');
  expect(await useChatStore.getState().deleteMessage(original.id)).toBe(true);
  expect(useChatStore.getState().messages).toEqual([]);
});

it('发送完成回读持久ID，迟到回读不能覆盖下一轮输入', async () => {
  seed();
  const stream = vi.spyOn(engineClient, 'streamChat').mockReturnValue(() => {});
  let resolve!: (messages: ChatMessage[]) => void;
  vi.spyOn(engineClient, 'listMessages').mockImplementation(() => new Promise(done => { resolve = done; }));
  await useChatStore.getState().sendMessage('第二轮');
  const handlers = stream.mock.calls[0][1];
  handlers.onComplete({ conversationId: 'source', message: { id: 'saved-answer', role: 'assistant', content: [] } });
  const persisted: ChatMessage[] = [original, { id: 'saved-question', persisted: true, role: 'user', content: [{ type: 'text', text: '第二轮' }] }];
  resolve(persisted);
  await Promise.resolve();
  expect(useChatStore.getState().messages).toBe(persisted);
  await useChatStore.getState().sendMessage('第三轮');
  stream.mock.calls[1][1].onComplete({ conversationId: 'source', message: { id: 'third-answer', role: 'assistant', content: [] } });
  const late = resolve;
  await useChatStore.getState().sendMessage('第四轮');
  const current = useChatStore.getState().messages;
  late(persisted);
  await Promise.resolve();
  expect(useChatStore.getState().messages).toBe(current);
});

it('编辑保留首图位置，源会话迟到失败不污染新会话', async () => {
  seed();
  useChatStore.setState({ messages: [{ ...original, content: [original.content[1], original.content[0]] }] });
  const stream = vi.spyOn(engineClient, 'streamChat').mockReturnValue(() => {});
  useChatStore.getState().editMessage(original.id, '看上图');
  expect(stream.mock.calls[0][0].editFrom?.content).toEqual([original.content[1], { type: 'text', text: '看上图' }]);
  useChatStore.setState({ activeConversationId: 'other', error: '当前会话提示' });
  stream.mock.calls[0][1].onError('源会话失败');
  expect(useChatStore.getState().error).toBe('当前会话提示');
  expect(useChatStore.getState().isStreaming).toBe(false);
});
