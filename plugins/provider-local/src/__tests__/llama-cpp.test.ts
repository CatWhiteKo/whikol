import { expect, it, vi } from 'vitest';
import { LlamaCppProvider, type LlamaRuntime } from '../llama-cpp.js';

it('GGUF 原生模块按需加载，保留历史并在流输出结束后释放资源', async () => {
  const dispose = vi.fn();
  const history = vi.fn();
  const runtime: LlamaRuntime = {
    async getLlama(options) {
      expect(options).toEqual({
        gpu: process.platform === 'darwin' && process.arch === 'arm64' ? 'metal' : false,
        build: 'never', skipDownload: true,
      });
      return { async loadModel({ modelPath }) {
        expect(modelPath).toMatch(/example\.gguf$/);
        return { dispose, async createContext() { return { getSequence: () => ({}), dispose }; } };
      } };
    },
    LlamaChatSession: class {
      setChatHistory = history;
      dispose = dispose;
      async prompt(text: string, options: { onTextChunk(text: string): void }) {
        expect(text).toBe('下一轮');
        options.onTextChunk('你');
        options.onTextChunk('好');
        return '你好';
      }
    },
  };
  const load = vi.fn(async () => runtime);
  const provider = new LlamaCppProvider('example.gguf', load);
  expect(load).not.toHaveBeenCalled();
  const chunks = [];
  for await (const chunk of provider.chat({ messages: [
    { role: 'assistant', content: [{ type: 'text', text: '上一轮' }] },
    { role: 'user', content: [{ type: 'text', text: '下一轮' }] },
  ] })) chunks.push(chunk);
  expect(history).toHaveBeenCalledWith([{ type: 'model', response: ['上一轮'] }]);
  expect(chunks).toEqual([{ type: 'text_delta', text: '你' }, { type: 'text_delta', text: '好' }, { type: 'done', stopReason: 'end_turn' }]);
  expect(dispose).toHaveBeenCalledTimes(3);
});
