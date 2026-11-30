#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { parseArgs, stripVTControlCharacters } from 'node:util';
import { createInterface } from 'node:readline';
import { EngineClient } from './client.js';

const help = `Whikol CLI
  whikol chat <消息> [--conversation ID] [--provider ID] [--model ID]
  whikol repl                     交互对话；单独运行 whikol 或 whikol chat 也可进入
  whikol run <工作流.json> --goal <目标>    也可直接运行包含 mode 和 goal 的编排请求
  whikol plugin list | install <ID> | enable <ID> | disable <ID> | reload <ID> | uninstall <ID>
  whikol plugin install/reload <ID> --config <配置.json>
  whikol sync                     将本机和已配置的 S3 会话快照合并并同步
  whikol --url http://127.0.0.1:19831       指定本机引擎，也可设置 WHIKOL_ENGINE_URL
  whikol --help
REPL 命令：/help、/sessions、/use <会话 ID>、/new、/exit。`;

async function jsonFile(path: string): Promise<Record<string, unknown>> {
  const data: unknown = JSON.parse((await readFile(path, 'utf8')).replace(/^\uFEFF/, ''));
  if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new Error('JSON 文件必须包含对象');
  return data as Record<string, unknown>;
}

async function main() {
  const { positionals, values } = parseArgs({ allowPositionals: true, options: {
    help: { type: 'boolean', short: 'h' }, url: { type: 'string' }, conversation: { type: 'string' },
    provider: { type: 'string' }, model: { type: 'string' }, goal: { type: 'string' }, config: { type: 'string' },
  } });
  if (values.help || positionals[0] === 'help') { console.log(help); return; }
  const client = new EngineClient(values.url ?? process.env['WHIKOL_ENGINE_URL'] ?? 'http://127.0.0.1:19831');
  const [command = 'repl', ...args] = positionals;
  if (command === 'sync') {
    if (args.length) throw new Error('whikol sync 不接受位置参数');
    console.log(JSON.stringify(await client.request('/sync', 'POST', undefined, { 'x-whikol-action': 'sync' }), null, 2));
    return;
  }
  if (command === 'plugin') {
    const [action = 'list', pluginId] = args;
    if (action === 'list' && !pluginId) { console.log(JSON.stringify(await client.request('/plugins'), null, 2)); return; }
    if (!pluginId || args.length !== 2 || !['install', 'enable', 'disable', 'reload', 'uninstall', 'remove'].includes(action)) {
      throw new Error('用法：whikol plugin list | install/enable/disable/reload/uninstall <ID>');
    }
    const path = '/plugins/' + encodeURIComponent(pluginId);
    const deleting = action === 'uninstall' || action === 'remove';
    if (values.config && action !== 'install' && action !== 'reload') throw new Error('--config 仅适用于 install 或 reload');
    const result = deleting ? await client.request(path, 'DELETE') :
      await client.request(path + '/' + action, 'POST', values.config ? { config: await jsonFile(values.config) } : {});
    console.log(JSON.stringify(result ?? { ok: true }, null, 2));
    return;
  }
  if (command === 'run') {
    if (args.length !== 1) throw new Error('用法：whikol run <工作流或编排请求.json> [--goal 目标]');
    const file = await jsonFile(args[0]);
    const payload = file.mode ? { ...file, ...(values.goal !== undefined ? { goal: values.goal } : {}) }
      : { mode: 'workflow', goal: values.goal, workflow: file };
    if (typeof payload.goal !== 'string' || !payload.goal.trim()) throw new Error('请使用 --goal 指定任务目标');
    const result = await client.request<{ output: string }>('/orchestrations/run', 'POST', payload);
    console.log(stripVTControlCharacters(result.output));
    return;
  }
  if (!['chat', 'repl'].includes(command)) throw new Error(`未知命令 ${command}，运行 whikol --help 查看用法`);
  let conversationId = values.conversation;
  async function send(text: string) {
    conversationId = await client.chat(text, { conversationId, providerId: values.provider ?? 'auto', model: values.model }, chunk => {
      // 模型返回的控制序列不应操纵终端；文本分片到达时立即输出。
      if (chunk.type === 'text_delta') process.stdout.write(stripVTControlCharacters(chunk.text));
    });
    process.stdout.write('\n');
    process.stderr.write(`会话 ${conversationId}\n`);
  }
  if (command === 'chat' && args.length) { await send(args.join(' ')); return; }
  if (args.length) throw new Error('交互模式不接受位置参数');
  const lines = createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
  if (process.stdin.isTTY) { lines.setPrompt('whikol> '); lines.prompt(); }
  try {
    for await (const line of lines) {
      const text = line.trim();
      if (text === '/exit' || text === '/quit') break;
      try {
        if (text === '/help') console.log(help);
        else if (text === '/new') conversationId = undefined;
        else if (text.startsWith('/use ')) conversationId = text.slice(5).trim();
        else if (text === '/sessions') console.log(JSON.stringify(await client.request('/conversations'), null, 2));
        else if (text.startsWith('/')) throw new Error('未知交互命令，输入 /help 查看帮助');
        else if (text) await send(text);
      } catch (error) {
        // 一次模型或网络错误不应丢掉当前交互会话。
        console.error(error instanceof Error ? error.message : String(error));
      }
      if (process.stdin.isTTY) lines.prompt();
    }
  } finally { lines.close(); }
}

void main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
