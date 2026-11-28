import type { GoogleGenAI } from '@google/genai';
import type { ChatChunk } from '@whikol/core';
import { describe, expect, it } from 'vitest';
import { GeminiProvider } from '../index.js';

describe('GeminiProvider', () => {
  it('normalizes text_delta, tool_use, usage, and done from Gemini stream', async () => {
    const mockStream = [
      { text: 'Analyzing...' },
      {
        functionCalls: [{ id: 'fc_1', name: 'read_file', args: { path: 'package.json' } }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 20 },
        candidates: [{ finishReason: 'STOP' }],
      },
    ];

    const mockClient = {
      models: {
        generateContentStream: async () => ({
          async *[Symbol.asyncIterator]() {
            for (const c of mockStream) yield c;
          },
        }),
      },
    } as unknown as GoogleGenAI;

    const provider = new GeminiProvider({ apiKey: 'gm-test' }, mockClient);
    const chunks: ChatChunk[] = [];
    for await (const chunk of provider.chat({
      messages: [{ role: 'user', content: [{ type: 'text', text: 'check pkg' }] }],
    })) {
      chunks.push(chunk);
    }

    expect(chunks).toEqual([
      { type: 'text_delta', text: 'Analyzing...' },
      { type: 'tool_use', id: 'fc_1', name: 'read_file', input: { path: 'package.json' } },
      { type: 'usage', usage: { inputTokens: 10, outputTokens: 20 } },
      { type: 'done', stopReason: 'STOP' },
    ]);
  });
});
