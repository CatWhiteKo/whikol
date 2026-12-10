import type { GoogleGenAI } from '@google/genai';
import type { ChatChunk } from '@whikol/core';
import { describe, expect, it } from 'vitest';
import { GeminiProvider } from '../index.js';

describe('GeminiProvider', () => {
  it('同名并行调用可以逆序回传结果，并保留单次工具错误', async () => {
    const requests: { contents: unknown[] }[] = [];
    const provider = new GeminiProvider({ apiKey: 'fixture' }, { models: {
      generateContentStream: async (request: { contents: unknown[] }) => {
        requests.push(request);
        return requests.length === 1 ? [{ functionCalls: [{ name: 'lookup' }, { name: 'lookup' }] }] : [];
      },
    } } as unknown as GoogleGenAI);
    const calls: Extract<ChatChunk, { type: 'tool_use' }>[] = [];
    for await (const chunk of provider.chat({ messages: [] })) if (chunk.type === 'tool_use') calls.push(chunk);
    expect(calls).toHaveLength(2);
    expect(calls[0].id).not.toBe(calls[1].id);
    await provider.chat({ messages: [
      { role: 'assistant', content: calls },
      { role: 'tool', content: [
        { type: 'tool_result', toolUseId: calls[1].id, content: '失败', isError: true },
        { type: 'tool_result', toolUseId: calls[0].id, content: '完成' },
      ] },
    ] }).next();
    expect(requests[1].contents[1]).toEqual({ role: 'user', parts: [
      { functionResponse: { id: calls[1].id, name: 'lookup', response: { error: '失败' } } },
      { functionResponse: { id: calls[0].id, name: 'lookup', response: { result: '完成' } } },
    ] });
  });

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
