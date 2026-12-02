import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { engineClient } from '../../lib/engine-client.js';
import type * as ChatStoreModule from '../../stores/chat-store.js';
import { ChatView } from './ChatView.js';

vi.hoisted(() => vi.stubGlobal('localStorage', { getItem: () => null }));
vi.mock('../../stores/chat-store.js', async (loadOriginal) => {
  const { useChatStore } = await loadOriginal<typeof ChatStoreModule>();
  // 服务端渲染默认使用初始快照，测试需要读取当前流已经生成的消息。
  return { useChatStore: useChatStore.getState };
});

it('按 ID 配对逆序返回的结果，并保留后续回复和协议角色', async () => {
  const { useChatStore } = await vi.importActual<typeof ChatStoreModule>('../../stores/chat-store.js');
  useChatStore.setState({ activeConversationId: 'example' });
  vi.spyOn(engineClient, 'streamChat').mockImplementation((_request, { onChunk, onComplete }) => {
    onChunk({ type: 'tool_use', id: 'first', name: 'read_file', input: { path: 'alpha' } });
    onChunk({ type: 'tool_use', id: 'second', name: 'read_file', input: { path: 'beta' } });
    onChunk({ type: 'tool_result', toolUseId: 'second', content: 'denied', isError: true });
    onChunk({ type: 'tool_result', toolUseId: 'first', content: 'alpha-content' });
    onChunk({ type: 'text_delta', text: '最终答复' });
    onComplete();
    return () => {};
  });
  await useChatStore.getState().sendMessage('读取文件');
  expect(useChatStore.getState().messages.map((message) => message.role)).toEqual(['user', 'assistant', 'tool', 'assistant']);
  const html = renderToStaticMarkup(<ChatView />);
  const cards = html.match(/<details\b[^>]*>[\s\S]*?<\/details>/g) ?? [];
  expect(cards).toHaveLength(2);
  expect(cards[0]).toMatch(/完成[\s\S]*alpha[\s\S]*alpha-content/);
  expect(cards[1]).toMatch(/失败[\s\S]*beta[\s\S]*denied/);
  expect(html).toContain('最终答复');
});

it('断流后保留错误并撤回半条消息，迟到的历史不会覆盖下一次发送', async () => {
  const { useChatStore } = await vi.importActual<typeof ChatStoreModule>('../../stores/chat-store.js');
  useChatStore.setState({ ...useChatStore.getInitialState(), activeConversationId: 'interrupted' });
  let restore!: () => void;
  vi.spyOn(engineClient, 'listMessages').mockImplementationOnce(() => new Promise(resolve => { restore = () => resolve([]); }));
  vi.spyOn(engineClient, 'streamChat').mockImplementationOnce((_request, callbacks) => {
    callbacks.onChunk({ type: 'text_delta', text: '不完整' });
    callbacks.onError('连接中断');
    return () => {};
  }).mockImplementationOnce((request, callbacks) => {
    expect(request.messages.map(message => message.role)).toEqual(['user']);
    expect(request.messages[0].content).toEqual([{ type: 'text', text: '重新发送' }]);
    callbacks.onChunk({ type: 'text_delta', text: '完整回复' });
    callbacks.onComplete();
    return () => {};
  });
  await useChatStore.getState().sendMessage('第一次');
  expect(useChatStore.getState().error).toBe('连接中断');
  await useChatStore.getState().sendMessage('重新发送');
  restore();
  await Promise.resolve();
  expect(useChatStore.getState().messages.at(-1)?.content).toEqual([{ type: 'text', text: '完整回复' }]);
});

it('自动请求交给引擎选择模型，返回的命中信息只属于本轮回复', async () => {
  const { useChatStore } = await vi.importActual<typeof ChatStoreModule>('../../stores/chat-store.js');
  useChatStore.setState({ activeConversationId: 'routing', messages: [] });
  useChatStore.getState().setModel('auto', '', 'cost_first');
  vi.spyOn(engineClient, 'streamChat').mockImplementation((request, callbacks) => {
    expect(request).toMatchObject({ providerId: 'auto', strategy: 'cost_first' });
    expect(request).not.toHaveProperty('model');
    useChatStore.getState().setModel('local', 'my-model');
    callbacks.onRoute({ providerId: 'deepseek', modelId: 'chosen-model', strategy: 'cost_first' });
    callbacks.onChunk({ type: 'text_delta', text: '已回答' });
    callbacks.onComplete();
    return () => {};
  });
  await useChatStore.getState().sendMessage('自动路由');
  expect(useChatStore.getState().selectedModelId).toBe('my-model');
  expect(renderToStaticMarkup(<ChatView />)).toContain('成本优先 · deepseek / chosen-model');
});

it('原型启动时选中演示模型，首条消息使用真实会话，再次打开可读取历史', async () => {
  const { useChatStore } = await vi.importActual<typeof ChatStoreModule>('../../stores/chat-store.js');
  const state = () => useChatStore.getState();
  useChatStore.setState({ ...useChatStore.getInitialState() });
  vi.stubGlobal('document', { documentElement: { setAttribute: vi.fn() } });
  vi.spyOn(engineClient, 'health').mockResolvedValue({ status: 'ok', providers: 2, storage: true });
  vi.spyOn(engineClient, 'listProviders').mockResolvedValue([
    { id: 'cloud', name: 'Cloud', models: ['cloud-model'] },
    { id: 'demo', name: 'Demo', models: ['whikol-demo'] },
  ]);
  vi.spyOn(engineClient, 'listAgents').mockResolvedValue([]);
  const conversation = { id: 'saved', title: '你好', createdAt: '', updatedAt: '', pinned: false, archived: false };
  vi.spyOn(engineClient, 'listConversations').mockResolvedValueOnce([]).mockResolvedValue([conversation]);
  vi.spyOn(engineClient, 'createConversation').mockResolvedValue(conversation);
  vi.spyOn(engineClient, 'streamChat').mockImplementation((request, callbacks) => {
    expect(request).toMatchObject({ providerId: 'demo', model: 'whikol-demo', conversationId: 'saved' });
    callbacks.onChunk({ type: 'text_delta', text: '演示答复' });
    callbacks.onComplete();
    return () => {};
  });
  await state().loadInitial();
  await state().sendMessage('你好');
  const history = state().messages;
  expect(history[1]?.content).toEqual([{ type: 'text', text: '演示答复' }]);
  vi.spyOn(engineClient, 'listMessages').mockResolvedValue(history);
  useChatStore.setState({ ...useChatStore.getInitialState() });
  await state().loadInitial();
  expect(state().activeConversationId).toBe('saved');
  expect(renderToStaticMarkup(<ChatView />)).toContain('演示答复');
  state().setModel('cloud', 'cloud-model', 'cost_first');
  vi.mocked(engineClient.listProviders).mockResolvedValue([{ id: 'demo', name: 'Demo', models: ['whikol-demo'] }]);
  await state().loadInitial();
  expect(state()).toMatchObject({ selectedProviderId: 'auto', selectedModelId: '', routeStrategy: 'cost_first', activeConversationId: 'saved' });
});
