import type { ChatChunk } from '@whikol/core';
import { describe, expect, it } from 'vitest';
import { DeepSeekProvider } from '../index.js';

describe('DeepSeekProvider', () => {
  it('exposes deepseek metadata and streams normalized chunks', async () => {
    const mockClient = {
      chat: {
        completions: {
          create: async () => ({
            async *[Symbol.asyncIterator]() {
              yield { choices: [{ index: 0, delta: { content: '你好' }, finish_reason: null }] };
              yield { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] };
            },
          }),
        },
      },
    } as unknown as ConstructorParameters<typeof DeepSeekProvider>[1];

    const provider = new DeepSeekProvider({ apiKey: 'ds-test' }, mockClient);
    expect(provider.id).toBe('deepseek');
    expect(provider.models).toContain('deepseek-chat');

    const chunks: ChatChunk[] = [];
    for await (const chunk of provider.chat({
      messages: [{ role: 'user', content: [{ type: 'text', text: 'hi' }] }],
    })) {
      chunks.push(chunk);
    }

    expect(chunks).toEqual([
      { type: 'text_delta', text: '你好' },
      { type: 'done', stopReason: 'stop' },
    ]);
  });
});
