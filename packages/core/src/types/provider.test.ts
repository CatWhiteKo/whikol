import { expect, it } from 'vitest';
import { ChatChunkSchema, type ChatChunk } from './provider.js';

it('六种流式分片共用运行时协议并保持原有可选字段', () => {
  const chunks: ChatChunk[] = [
    { type: 'text_delta', text: '' },
    { type: 'thinking_delta', text: 'reasoning' },
    { type: 'tool_use', id: 'call', name: 'read', input: { path: 'file' } },
    { type: 'tool_result', toolUseId: 'call', content: '', isError: false },
    { type: 'usage', usage: { inputTokens: 0, outputTokens: 1 } },
    { type: 'done', stopReason: 'end_turn' },
  ];
  for (const chunk of chunks) expect(ChatChunkSchema.parse(chunk)).toEqual(chunk);
  expect(ChatChunkSchema.parse({ type: 'done' })).toEqual({ type: 'done' });
  expect(ChatChunkSchema.parse({ type: 'tool_result', toolUseId: 'call', content: 'ok' }))
    .toEqual({ type: 'tool_result', toolUseId: 'call', content: 'ok' });
});

it('拒绝畸形类型、工具协议、用量及未知分片', () => {
  for (const chunk of [
    null, { type: 'unknown' }, { type: 'text_delta', text: 1 },
    { type: 'thinking_delta', text: null },
    { type: 'tool_use', id: '', name: 'read', input: {} },
    { type: 'tool_use', id: 'call', name: 'read', input: [] },
    { type: 'tool_result', toolUseId: 'call', content: 'ok', isError: 'false' },
    { type: 'usage', usage: { inputTokens: -1, outputTokens: 1 } },
    { type: 'usage', usage: { inputTokens: 1, outputTokens: 1.5 } },
    { type: 'done', stopReason: 1 },
  ]) expect(ChatChunkSchema.safeParse(chunk).success).toBe(false);
});
