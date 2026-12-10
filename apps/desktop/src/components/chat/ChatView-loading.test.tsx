import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import type * as ChatStoreModule from '../../stores/chat-store.js';
import { ChatView } from './ChatView.js';

const loads = vi.hoisted(() => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  return { markdown: 0, compare: 0 };
});
vi.mock('../../stores/chat-store.js', async (loadOriginal) => {
  const { useChatStore } = await loadOriginal<typeof ChatStoreModule>();
  // SSR 默认快照不会响应测试中的会话切换，因此显式读取当前状态。
  return { useChatStore: useChatStore.getState };
});
vi.mock('../common/MarkdownRenderer.js', () => {
  loads.markdown++;
  return { MarkdownRenderer: ({ content }: { content: string }) => <div data-markdown="loaded">{content}</div> };
});
vi.mock('./CompareView.js', () => {
  loads.compare++;
  return { CompareView: () => <div>compare</div> };
});

it('空白和用户消息不加载 Markdown，首次助手消息等待期间保留安全原文', async () => {
  const { useChatStore } = await vi.importActual<typeof ChatStoreModule>('../../stores/chat-store.js');
  useChatStore.setState({ ...useChatStore.getInitialState(), loadingHistory: false, messages: [] });
  renderToStaticMarkup(<ChatView />);
  expect(loads).toEqual({ markdown: 0, compare: 0 });
  const content = '<script>secret</script> **original**';
  const message = { id: 'visible', role: 'user' as const, content: [{ type: 'text' as const, text: content }], timestamp: Date.now() };
  useChatStore.setState({ messages: [message] });
  expect(renderToStaticMarkup(<ChatView />)).toContain('&lt;script&gt;secret&lt;/script&gt; **original**');
  expect(loads).toEqual({ markdown: 0, compare: 0 });

  useChatStore.setState({ messages: [{ ...message, role: 'assistant' }] });
  const pending = renderToStaticMarkup(<ChatView />);
  expect(pending).toContain('role="status"');
  expect(pending).toContain('&lt;script&gt;secret&lt;/script&gt; **original**');
  expect(pending).not.toContain('<script>');
  await vi.waitFor(() => expect(loads.markdown).toBe(1));
  await vi.waitFor(() => expect(renderToStaticMarkup(<ChatView />)).toContain('data-markdown="loaded"'));
  expect(loads.compare).toBe(0);
});
