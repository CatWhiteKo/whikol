import type { ChatChunk } from '@whikol/core';
import type OpenAI from 'openai';
import { describe, expect, it } from 'vitest';
import { OpenAIProvider } from '../index.js';

describe('OpenAIProvider', () => {
  it('续聊请求保留工具调用和结果之间的关联', async () => {
    const create = async ({ messages }: { messages: unknown[] }) => {
      expect(messages.slice(-2)).toMatchObject([{ role: 'assistant', tool_calls: [{ id: 'a', type: 'function', function: { name: 'lookup', arguments: '{"n":1}' } }] }, { role: 'tool', tool_call_id: 'a', content: '完成' }]);
      return [];
    };
    const provider = new OpenAIProvider({ apiKey: 'fixture' }, { chat: { completions: { create } } } as unknown as OpenAI);
    // 消费惰性迭代器后，才能检查适配器提交给 SDK 的请求。
    await provider.chat({ messages: [
      { role: 'user', content: [{ type: 'text', text: '查询' }] },
      { role: 'assistant', content: [{ type: 'tool_use', id: 'a', name: 'lookup', input: { n: 1 } }] },
      { role: 'tool', content: [{ type: 'tool_result', toolUseId: 'a', content: '完成' }] },
    ] }).next();
  });

  it('normalizes text_delta, tool_use, done, and usage chunks from OpenAI SSE', async () => {
    const mockChunks = [
      {
        choices: [{ index: 0, delta: { content: 'Checking...' }, finish_reason: null }],
      },
      {
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [
                {
                  index: 0,
                  id: 'call_1',
                  type: 'function',
                  function: { name: 'read_file', arguments: '{"path":' },
                },
              ],
            },
            finish_reason: null,
          },
        ],
      },
      {
        choices: [
          {
            index: 0,
            delta: {
              tool_calls: [
                {
                  index: 0,
                  function: { arguments: '"README.md"}' },
                },
              ],
            },
            finish_reason: 'tool_calls',
          },
        ],
      },
      {
        choices: [],
        usage: { prompt_tokens: 15, completion_tokens: 25 },
      },
    ];

    const mockClient = {
      chat: {
        completions: {
          create: async () => ({
            async *[Symbol.asyncIterator]() {
              for (const c of mockChunks) yield c;
            },
          }),
        },
      },
    } as unknown as OpenAI;

    const provider = new OpenAIProvider({ apiKey: 'test-key' }, mockClient);
    const chunks: ChatChunk[] = [];
    for await (const chunk of provider.chat({
      messages: [{ role: 'user', content: [{ type: 'text', text: 'read readme' }] }],
    })) {
      chunks.push(chunk);
    }

    expect(chunks).toEqual([
      { type: 'text_delta', text: 'Checking...' },
      { type: 'tool_use', id: 'call_1', name: 'read_file', input: { path: 'README.md' } },
      { type: 'done', stopReason: 'tool_calls' },
      { type: 'usage', usage: { inputTokens: 15, outputTokens: 25 } },
    ]);
  });
});
