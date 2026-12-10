import { expect, it, vi } from 'vitest';
import { startComparison, type CompareColumn } from './compare-streams.js';
import { engineClient } from './engine-client.js';

it('两列发送同一角色和提示至不同会话，停止第一列不影响第二列用量及完成状态', () => {
  const callbacks: Parameters<typeof engineClient.streamChat>[1][] = [];
  const cancel = [vi.fn(), vi.fn()];
  const stream = vi.spyOn(engineClient, 'streamChat').mockImplementation((_request, handlers) => {
    callbacks.push(handlers);
    return cancel[callbacks.length - 1];
  });
  let columns: CompareColumn[] = [];
  const handle = startComparison(
    ['first', 'second'].map((id) => ({ modelId: id, providerId: id, providerName: id })),
    [{ id: 'question', role: 'user', content: [{ type: 'text', text: '同一问题' }] }],
    (state) => { columns = state; }, 'writer',
  );
  const [first, second] = stream.mock.calls.map(([request]) => request);
  expect(first.messages).toEqual(second.messages);
  expect(first.messages).toEqual([{ id: 'question', role: 'user', content: [{ type: 'text', text: '同一问题' }] }]);
  expect([first.agentId, second.agentId]).toEqual(['writer', 'writer']);
  expect(first.conversationId).not.toBe(second.conversationId);
  callbacks[1].onChunk({ type: 'text_delta', text: 'second answer' });
  handle.stop(0);
  callbacks[0].onChunk({ type: 'text_delta', text: 'late' });
  callbacks[1].onComplete({ conversationId: second.conversationId, message: {
    id: 'answer', role: 'assistant', content: [], metadata: { tokens: { inputTokens: 4, outputTokens: 8 }, estimatedCostUsd: 0, latencyMs: 300 },
  } });
  expect(columns[0]).toMatchObject({ state: 'stopped', text: '' });
  expect(columns[1]).toMatchObject({ state: 'done', text: 'second answer', costUsd: 0, elapsedMs: 300, tokens: { inputTokens: 4, outputTokens: 8 } });
  expect(cancel[0]).toHaveBeenCalledOnce();
  expect(cancel[1]).not.toHaveBeenCalled();
});
