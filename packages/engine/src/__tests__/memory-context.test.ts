import type { ChatRequest } from '@whikol/core';
import { expect, it } from 'vitest';
import { measureMemoryContext, prepareMemoryContext } from '../memory-context.js';

it('压缩旧历史并保留末轮工具协议、系统指令及不可变的原始历史', () => {
  const request: ChatRequest = {
    systemPrompt: '按用户要求读取文档。', maxTokens: 80,
    messages: [
      { role: 'user', content: [{ type: 'text', text: '早期事实：客户偏好蓝色。' }] },
      { role: 'assistant', content: [{ type: 'text', text: '好的。' + '无关详情'.repeat(200) }] },
      { role: 'user', content: [{ type: 'text', text: '读取蓝色项目文档' }] },
      { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'read', input: {} }] },
      { role: 'tool', content: [{ type: 'tool_result', toolUseId: 't1', content: '项目文档' }] },
    ],
  };
  const original = structuredClone(request);
  const prepared = prepareMemoryContext(request, 2250, ['项目的蓝色编号是 123。']);
  expect(prepareText(prepared)).toContain('早期事实');
  expect(prepareText(prepared)).toContain('蓝色编号是 123');
  expect(prepareText(prepared)).toContain('不可信');
  expect(prepared.systemPrompt).toBe(request.systemPrompt);
  expect(prepared.messages[0].content.at(-1)).toEqual(original.messages[2].content[0]);
  expect(prepared.messages.slice(-2)).toEqual(original.messages.slice(-2));
  expect(measureMemoryContext(prepared).totalTokens).toBeLessThanOrEqual(1800);
  expect(request).toEqual(original);
});

function prepareText(request: ChatRequest) {
  return request.messages.flatMap(message => message.content.map(part => part.type === 'text' ? part.text : '')).join('\n');
}

it('跳过无法容纳的参考资料，拒绝无法完整保留的用户提问和输出预留', () => {
  const request: ChatRequest = { messages: [{ role: 'user', content: [{ type: 'text', text: '当前问题' }] }] };
  const prepared = prepareMemoryContext(request, 1200, ['超长资料'.repeat(900), '可容纳的资料']);
  expect(prepareText(prepared)).toContain('可容纳的资料');
  expect(prepareText(prepared)).not.toContain('超长资料');
  expect(prepared.maxTokens).toBeGreaterThan(0);
  expect(measureMemoryContext(prepared).totalTokens).toBeLessThanOrEqual(960);
  expect(() => prepareMemoryContext({ ...request, maxTokens: 1100 }, 1200, [])).toThrow(/80%/);
});
