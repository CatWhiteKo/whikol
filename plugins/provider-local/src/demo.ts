import { setTimeout as delay } from 'node:timers/promises';
import type { ChatChunk, ChatRequest } from '@whikol/core';
import type { ProviderHandler } from '@whikol/sdk';

export const demoProvider: ProviderHandler = {
  id: 'demo',
  name: '本地演示 / Local Demo',
  models: ['whikol-demo'],
  capabilities: {
    maxContextTokens: 4096,
    supportsStreaming: true,
    supportsToolUse: false,
    supportsVision: false,
    supportedModalities: ['text'],
  },
  async healthCheck() { return { status: 'healthy' }; },
  async *chat(request: ChatRequest, signal?: AbortSignal): AsyncGenerator<ChatChunk> {
    const turns = request.messages.filter((message) => message.role === 'user');
    const input = turns.at(-1)?.content.flatMap((part) => part.type === 'text' ? [part.text] : []).join(' ').trim() ?? '';
    // 仅回显一小段输入以演示真实流式链路，避免长文本放大历史记录。
    const preview = Array.from(input).slice(0, 100).join('');
    const reply = `本地演示 · 第 ${turns.length} 轮\n\n` + (preview ? `已收到「${preview}」。` : '已收到消息。');
    const characters = Array.from(reply);
    for (let index = 0; index < characters.length; index += 4) {
      // 间隔让客户端能观察到分块到达，并在用户点击停止时及时取消。
      await delay(45, undefined, { signal });
      yield { type: 'text_delta', text: characters.slice(index, index + 4).join('') };
    }
    yield { type: 'done', stopReason: 'end_turn' };
  },
};
