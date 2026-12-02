import { afterEach, expect, it, vi } from 'vitest';
import { engineClient, type ChatMessage } from '../lib/engine-client.js';
vi.hoisted(() => vi.stubGlobal('localStorage', { getItem: () => null }));
import { useChatStore } from './chat-store.js';

afterEach(() => { vi.restoreAllMocks(); useChatStore.setState(useChatStore.getInitialState()); });

it('同会话连续重读只接受最新回执，迟到失败不覆盖已加载历史', async () => {
  let fail!: (cause: Error) => void;
  const fresh: ChatMessage[] = [{ id: 'fresh', role: 'user', content: [{ type: 'text', text: '最新历史' }] }];
  vi.spyOn(engineClient, 'listMessages').mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; })).mockResolvedValueOnce(fresh);
  const old = useChatStore.getState().selectConversation('same');
  await useChatStore.getState().selectConversation('same');
  fail(new Error('旧请求失败'));
  await old;
  expect(useChatStore.getState()).toMatchObject({ messages: fresh, loadingHistory: false, error: null });
});

it('历史读取失败保留等待期间已有的明确错误', async () => {
  let fail!: (cause: Error) => void;
  vi.spyOn(engineClient, 'listMessages').mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject; }));
  const loading = useChatStore.getState().selectConversation('source');
  useChatStore.setState({ error: '稍早的操作失败' });
  fail(new Error('读取失败'));
  await loading;
  expect(useChatStore.getState()).toMatchObject({ messages: [], loadingHistory: false, error: '稍早的操作失败' });
});

it('历史旧回执不覆盖已经开始显示的流式消息', async () => {
  let finish!: (messages: ChatMessage[]) => void;
  vi.spyOn(engineClient, 'listMessages').mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
  const loading = useChatStore.getState().selectConversation('source');
  const current: ChatMessage[] = [{ id: 'stream', role: 'assistant', content: [{ type: 'text', text: '新回复' }] }];
  useChatStore.setState({ messages: current, isStreaming: true, loadingHistory: false });
  finish([]);
  await loading;
  expect(useChatStore.getState().messages).toBe(current);
});
