import type { ChatChunk } from '@whikol/core';
import type OpenAI from 'openai';
import { describe, expect, it } from 'vitest';
import { OpenAIProvider } from '../index.js';

describe('OpenAIProvider', () => {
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
