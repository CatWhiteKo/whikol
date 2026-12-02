import { expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { countTextTokens } from '../text-tokenizer.js';

it('已支持模型的WASM编码故障直接上抛，不能降级为字节估算', () => {
  // 同步 Node 加载不会经过 Vitest 的 ESM mock；在实际 WASM 编码器原型上模拟故障。
  const { Tiktoken } = createRequire(import.meta.url)('tiktoken') as typeof import('tiktoken');
  const encode = vi.spyOn(Tiktoken.prototype, 'encode').mockImplementation(() => { throw new Error('fixture WASM unavailable'); });
  try {
    expect(() => countTextTokens('支持模型文本', 'gpt-4o')).toThrow('fixture WASM unavailable');
    expect(encode).toHaveBeenCalledWith('支持模型文本', [], []);
    expect(countTextTokens('未知模型文本', 'gpt-4o-private')).toMatchObject({ method: 'utf8-bytes', encoding: null });
  } finally {
    encode.mockRestore();
  }
});
