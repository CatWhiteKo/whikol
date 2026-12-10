import { createRequire } from 'node:module';
import type { Tiktoken, TiktokenEncoding } from 'tiktoken';
import modelToEncoding from 'tiktoken/model_to_encoding.json' with { type: 'json' };

const require = createRequire(import.meta.url);
export type TextTokenMeasurement = {
  textTokens: number;
  method: 'tiktoken-wasm';
  encoding: TiktokenEncoding;
} | {
  textTokens: number;
  method: 'utf8-bytes';
  encoding: null;
};

const mapping: Readonly<Record<string, string>> = modelToEncoding;
const encodings = ['gpt2', 'r50k_base', 'p50k_base', 'p50k_edit', 'cl100k_base', 'o200k_base'] as const satisfies readonly TiktokenEncoding[];
const cache = new Map<TiktokenEncoding, Tiktoken>();

export function countTextTokens(text: string, model?: string): TextTokenMeasurement {
  // 只有官方映射中的精确模型名可选择编码；未知别名、继承属性和缺失模型均不能猜测厂商分词器。
  if (model === undefined || !Object.hasOwn(mapping, model)) {
    return { textTokens: Buffer.byteLength(text, 'utf8'), method: 'utf8-bytes', encoding: null };
  }
  const encoding = encodings.find(name => name === mapping[model]);
  if (!encoding) throw new Error('模型映射包含不支持的文本分词编码');
  let tokenizer = cache.get(encoding);
  if (!tokenizer) {
    // 编码种类固定，按编码缓存而非按任意模型名缓存，避免长期运行时无限创建 WASM 实例。
    // Node 发行入口在加载时即初始化 WASM；只有命中已支持模型才承担这项成本。
    const { get_encoding } = require('tiktoken') as typeof import('tiktoken');
    tokenizer = get_encoding(encoding);
    cache.set(encoding, tokenizer);
  }
  // 用户文本中的特殊标记属于字面内容；禁止按协议特殊 token 编码或拒绝。WASM 错误直接上抛，不冒充正常估算。
  return { textTokens: tokenizer.encode(text, [], []).length, method: 'tiktoken-wasm', encoding };
}
