import type Anthropic from '@anthropic-ai/sdk';
import type { ChatChunk } from '@whikol/core';
import { describe, expect, it } from 'vitest';
import { ClaudeProvider } from '../index.js';

describe('ClaudeProvider', () => {
  it('续聊请求保留工具调用和结果之间的关联', async () => {
    const create = async ({ messages }: { messages: unknown[] }) => {
      expect(messages.slice(-2)).toMatchObject([{ role: 'assistant', content: [{ type: 'tool_use', id: 'a', name: 'lookup', input: { n: 1 } }] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'a', content: '完成' }] }]);
      return [];
    };
    const provider = new ClaudeProvider({ apiKey: 'fixture' }, { messages: { create } } as unknown as Anthropic);
    // 消费惰性迭代器后，才能检查适配器提交给 SDK 的请求。
    await provider.chat({ messages: [
      { role: 'user', content: [{ type: 'text', text: '查询' }] },
      { role: 'assistant', content: [{ type: 'tool_use', id: 'a', name: 'lookup', input: { n: 1 } }] },
      { role: 'tool', content: [{ type: 'tool_result', toolUseId: 'a', content: '完成' }] },
    ] }).next();
  });

  it('normalizes text_delta, tool_use, usage, and done chunks from Anthropic SSE', async () => {
    const mockEvents = [
      {
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'text', text: '' },
      },
      {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: 'Checking file...' },
      },
      {
        type: 'content_block_stop',
        index: 0,
      },
      {
        type: 'content_block_start',
        index: 1,
        content_block: { type: 'tool_use', id: 'tu_1', name: 'read_file', input: {} },
      },
      {
        type: 'content_block_delta',
        index: 1,
        delta: { type: 'input_json_delta', partial_json: '{"path":"README.md"}' },
      },
      {
        type: 'content_block_stop',
        index: 1,
      },
      {
        type: 'message_delta',
        delta: { stop_reason: 'tool_use' },
        usage: { output_tokens: 42 },
      },
    ];

    const mockClient = {
      messages: {
        create: async () => ({
          async *[Symbol.asyncIterator]() {
            for (const e of mockEvents) yield e;
          },
        }),
      },
    } as unknown as Anthropic;

    const provider = new ClaudeProvider({ apiKey: 'test-key' }, mockClient);
    const chunks: ChatChunk[] = [];
    for await (const chunk of provider.chat({
      messages: [{ role: 'user', content: [{ type: 'text', text: 'read readme' }] }],
    })) {
      chunks.push(chunk);
    }

    expect(chunks).toEqual([
      { type: 'text_delta', text: 'Checking file...' },
      { type: 'tool_use', id: 'tu_1', name: 'read_file', input: { path: 'README.md' } },
      { type: 'usage', usage: { inputTokens: 0, outputTokens: 42 } },
      { type: 'done', stopReason: 'tool_use' },
    ]);
  });
});
