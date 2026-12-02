import { afterEach, expect, it, vi } from 'vitest';
import { engineClient, type ChatMessage } from './engine-client.js';

class Socket {
  static instances: Socket[] = [];
  onopen?: () => void;
  send = vi.fn();
  close = vi.fn();
  constructor() { Socket.instances.push(this); }
}
const callbacks = { onChunk: vi.fn(), onRoute: vi.fn(), onComplete: vi.fn(), onError: vi.fn() };
afterEach(() => { vi.unstubAllGlobals(); Socket.instances = []; });

it('普通线上请求只序列化本轮用户role/content，不包含本地ID或元数据', () => {
  vi.stubGlobal('WebSocket', Socket);
  const message: ChatMessage = { id: 'local-only', role: 'user', createdAt: '2026-12-01T00:00:00Z', metadata: { modelId: 'not-input' }, content: [{ type: 'text', text: '本轮' }] };
  engineClient.streamChat({ providerId: 'alpha', conversationId: 'existing', messages: [message] }, callbacks);
  const socket = Socket.instances[0];
  socket.onopen!();
  expect(JSON.parse(socket.send.mock.calls[0][0]).request).toEqual({ messages: [{ role: 'user', content: [{ type: 'text', text: '本轮' }] }] });
});

it('旧历史或非用户内容在连接前拒绝，编辑与重生成继续发送空messages', () => {
  vi.stubGlobal('WebSocket', Socket);
  const user: ChatMessage = { id: 'u', role: 'user', content: [{ type: 'text', text: '本轮' }] };
  const send = (messages: ChatMessage[]) => engineClient.streamChat({ providerId: 'alpha', conversationId: 'existing', messages }, callbacks);
  expect(() => send([user, { ...user, role: 'assistant' }])).toThrow();
  expect(() => send([{ ...user, role: 'system' }])).toThrow();
  expect(() => send([{ ...user, content: [{ type: 'tool_result', toolUseId: 'call', content: 'result' }] }])).toThrow();
  expect(Socket.instances).toHaveLength(0);
  for (const branch of [{ regenerateFrom: 'answer' }, { editFrom: { messageId: 'u', content: user.content } }]) {
    engineClient.streamChat({ providerId: 'alpha', conversationId: 'existing', messages: [], ...branch }, callbacks);
    const socket = Socket.instances.at(-1)!;
    socket.onopen!();
    expect(JSON.parse(socket.send.mock.calls[0][0]).request.messages).toEqual([]);
  }
});
