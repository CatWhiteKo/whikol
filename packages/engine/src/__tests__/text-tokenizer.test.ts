import type { ChatRequest } from '@whikol/core';
import { expect, it } from 'vitest';
import { countTextTokens } from '../text-tokenizer.js';
import { measureMemoryContext, prepareMemoryContext } from '../memory-context.js';

it('使用实际WASM按gpt-4o的o200k编码计算中英文，特殊标记按普通文本编码', () => {
  expect(countTextTokens('hello world', 'gpt-4o')).toEqual({ textTokens: 2, method: 'tiktoken-wasm', encoding: 'o200k_base' });
  expect(countTextTokens('你好，世界', 'gpt-4o')).toEqual({ textTokens: 3, method: 'tiktoken-wasm', encoding: 'o200k_base' });
  // 同一标记作为协议 token 通常只占一个；这里必须按用户输入的字面符号得到七个普通 token。
  expect(countTextTokens('<|endoftext|>', 'gpt-4o')).toEqual({ textTokens: 7, method: 'tiktoken-wasm', encoding: 'o200k_base' });
});

it('只接受官方精确模型名，未知前缀别名、原型属性与缺失模型严格使用UTF8字节', () => {
  const text = '你好，世界 <|endoftext|>';
  for (const model of [undefined, '', 'gpt-4o-private', 'openai/gpt-4o', 'GPT-4o', 'constructor', '__proto__']) {
    expect(countTextTokens(text, model)).toEqual({ textTokens: Buffer.byteLength(text, 'utf8'), method: 'utf8-bytes', encoding: null });
  }
  expect(countTextTokens(text, 'gpt-4o-2024-08-06')).toMatchObject({ method: 'tiktoken-wasm', encoding: 'o200k_base' });
});

it('支持模型可容纳真实长文本，未知模型保持保守拒绝且不改变原请求', () => {
  const request: ChatRequest = { model: 'gpt-4o', maxTokens: 64,
    messages: [{ role: 'user', content: [{ type: 'text', text: 'hello world '.repeat(300) }] }] };
  const original = structuredClone(request);
  const prepared = prepareMemoryContext(request, 2000, []);
  expect(prepared.messages).toEqual(request.messages);
  expect(measureMemoryContext(prepared)).toMatchObject({ textTokenMethod: 'tiktoken-wasm', textEncoding: 'o200k_base' });
  expect(measureMemoryContext(prepared).totalTokens).toBeLessThanOrEqual(1600);
  expect(() => prepareMemoryContext({ ...request, model: 'gpt-4o-private' }, 2000, [])).toThrow(/80%/);
  expect(request).toEqual(original);
});

it('WASM计数仍按80%整体预算压缩旧轮，保留系统及完整当前工具配对和输出上限', () => {
  const request: ChatRequest = { model: 'gpt-4o', maxTokens: 80, systemPrompt: '保留系统约束。', messages: [
    { role: 'user', content: [{ type: 'text', text: '旧事实：项目编号蓝色123。' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'detail '.repeat(4000) }] },
    { role: 'user', content: [{ type: 'text', text: '读取当前项目' }] },
    { role: 'assistant', content: [{ type: 'tool_use', id: 'current-tool', name: 'read', input: { path: 'project.md' } }] },
    { role: 'tool', content: [{ type: 'tool_result', toolUseId: 'current-tool', content: '项目内容' }] },
  ] };
  const original = structuredClone(request);
  const prepared = prepareMemoryContext(request, 2250, []);
  expect(prepared.messages.length).toBeLessThan(request.messages.length);
  expect(prepared.messages[0].content).toContainEqual(request.messages[2].content[0]);
  expect(prepared.messages.slice(-2)).toEqual(request.messages.slice(-2));
  expect(prepared.systemPrompt).toBe(request.systemPrompt);
  expect(prepared.maxTokens).toBe(80);
  expect(measureMemoryContext(prepared).totalTokens).toBeLessThanOrEqual(1800);
  expect(request).toEqual(original);
  const short: ChatRequest = { model: 'gpt-4o', messages: [{ role: 'user', content: [{ type: 'text', text: '当前问题' }] }] };
  expect(prepareMemoryContext(short, 2000, []).maxTokens).toBe(250);
  const allowedOutput = 1600 - measureMemoryContext(short).inputTokens;
  expect(measureMemoryContext(prepareMemoryContext({ ...short, maxTokens: allowedOutput }, 2000, [])).totalTokens).toBe(1600);
  expect(() => prepareMemoryContext({ ...short, maxTokens: allowedOutput + 1 }, 2000, [])).toThrow(/80%/);
});

it('文本分词不包含图片Base64，图像4096与协议及输出预留仍独立计入', () => {
  const request: ChatRequest = { model: 'gpt-4o', maxTokens: 128, messages: [{ role: 'user', content: [
    { type: 'text', text: '查看图片。' }, { type: 'image', source: { type: 'base64', mediaType: 'image/png', data: 'AAAA' } },
  ] }] };
  const result = measureMemoryContext(request);
  expect(result.inputTokens).toBe(result.textTokens + 24 + 8 + 4096);
  expect(result.totalTokens).toBe(result.inputTokens + 128);
  expect(measureMemoryContext({ ...request, messages: [{ role: 'user', content: [
    request.messages[0].content[0], { type: 'image', source: { type: 'base64', mediaType: 'image/jpeg', data: 'BBBB'.repeat(3000) } },
  ] }] })).toEqual(result);
});
