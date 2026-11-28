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
