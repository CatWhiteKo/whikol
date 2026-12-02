import type { Message } from '../packages/core/dist/index.js';
import { randomBytes } from 'node:crypto';
import { ClaudeProvider } from '../plugins/provider-claude/dist/index.js';
import { OpenAIProvider } from '../plugins/provider-openai/dist/index.js';
import { DeepSeekProvider } from '../plugins/provider-deepseek/dist/index.js';
import { GeminiProvider } from '../plugins/provider-gemini/dist/index.js';

// 显式选择账号可用的模型，避免模型退役或账号权限不同导致验收结果失真。
const providers = {
  claude: [ClaudeProvider, 'ANTHROPIC_API_KEY', 'WHIKOL_VERIFY_CLAUDE_MODEL'] as const,
  openai: [OpenAIProvider, 'OPENAI_API_KEY', 'WHIKOL_VERIFY_OPENAI_MODEL'] as const,
  deepseek: [DeepSeekProvider, 'DEEPSEEK_API_KEY', 'WHIKOL_VERIFY_DEEPSEEK_MODEL'] as const,
  gemini: [GeminiProvider, 'GEMINI_API_KEY', 'WHIKOL_VERIFY_GEMINI_MODEL'] as const,
};
type ProviderId = keyof typeof providers;
const selected = process.argv.slice(2);
if (!selected.length) throw new Error('请指定需要验收的 Provider：' + Object.keys(providers).join('、'));
for (const id of selected) {
  if (!Object.hasOwn(providers, id)) throw new Error('不支持该 Provider：' + id);
  for (const key of providers[id as ProviderId].slice(1) as readonly string[]) {
    if (!process.env[key]?.trim()) throw new Error('缺少环境变量 ' + key);
  }
}

for (const id of selected) {
  const [Provider, key, model] = providers[id as ProviderId];
  const provider = new Provider({ apiKey: process.env[key]!, defaultModel: process.env[model]! });
  const token = randomBytes(8).toString('hex');
  const messages: Message[] = [];
  for (const prompt of ['请记住代号 ' + token + '，只回复 OK。', '上一轮给你的代号是什么？请只回复代号。']) {
    messages.push({ role: 'user', content: [{ type: 'text', text: prompt }] });
    let reply = '';
    let complete = false;
    for await (const chunk of provider.chat({ messages, maxTokens: 128 }, AbortSignal.timeout(90000))) {
      if (chunk.type === 'text_delta') reply += chunk.text;
      if (chunk.type === 'done') complete = true;
    }
    if (!complete || !reply.trim()) throw new Error(id + ' 未返回完整的流式文本');
    messages.push({ role: 'assistant', content: [{ type: 'text', text: reply }] });
  }
  // 第二轮提示不含代号，返回代号才证明实际请求传递了上一轮的上下文。
  const last = messages.at(-1)?.content[0];
  if (last?.type !== 'text' || !last.text.includes(token)) throw new Error(id + ' 未能复述上一轮代号');
  console.log(id + ' 两轮流式对话验收通过');
}
