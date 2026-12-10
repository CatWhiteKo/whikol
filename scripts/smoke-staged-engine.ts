import type { StoredMessage } from '../packages/sdk/dist/index.js';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { clearTimeout, setTimeout } from 'node:timers';
import process from 'node:process';
import console from 'node:console';

/* global fetch, WebSocket, AbortSignal */

const stage = resolve(process.argv[2]);
const directory = await mkdtemp(join(tmpdir(), 'whikol-runtime-'));
const plugins = join(directory, 'plugins');
await mkdir(plugins);
const disposed = join(directory, 'plugin-disposed.txt');
await writeFile(join(plugins, 'fixture.mjs'), `import {writeFileSync} from 'node:fs';
export default {inject:['providerManager'],apply(ctx){
  const unregister=ctx.providerManager.register({id:'runtime-directory',name:'Runtime directory',models:['gpt-4o'],
    capabilities:{supportsStreaming:true,supportsVision:false,supportsToolUse:false,supportedModalities:['text'],maxContextTokens:4096},
    async *chat(){yield {type:'text_delta',text:'wasm-tokenized-fixture'};yield {type:'done'};}});
  ctx.effect(()=>()=>{unregister();writeFileSync(${JSON.stringify(disposed)},'disposed');});
}};`);
const pluginsConfig = join(directory, 'plugins.json');
await writeFile(pluginsConfig, JSON.stringify({ directory: './plugins', plugins: [{ name: 'runtime-directory', entry: 'fixture.mjs' }] }));
const node = join(stage, process.platform === 'win32' ? 'node.exe' : 'node');
// 可选推理的原生包必须能在实际发行目录加载，避免 pnpm 跳过平台可选依赖后仍生成不完整安装包。
const native = spawn(node, ['--input-type=module', '-e', `
  import { getLlama } from 'node-llama-cpp';
  const gpu = process.platform === 'darwin' && process.arch === 'arm64' ? 'metal' : false;
  const llama = await getLlama({ gpu, build: 'never', skipDownload: true });
  await llama.dispose();
`], {
  cwd: stage, windowsHide: true, stdio: 'inherit',
  env: { SystemRoot: process.env.SystemRoot, PATH: '' },
});
const [nativeCode, nativeSignal] = await once(native, 'close');
if (nativeCode !== 0 || nativeSignal) throw new Error(`GGUF 原生库不可用：${nativeCode} ${nativeSignal}`);
const child = spawn(node, [join(stage, 'engine', 'bin.js')], {
  cwd: directory, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
  env: { SystemRoot: process.env.SystemRoot, PATH: '', WHIKOL_ENGINE_PORT: '0', WHIKOL_DEMO_MODE: '1', WHIKOL_DESKTOP_PIPE: '1', WHIKOL_PLUGINS_CONFIG: pluginsConfig },
});
const closed = once(child, 'close') as Promise<[number | null, NodeJS.Signals | null]>;
let logs = '';
child.stdout.on('data', data => { logs += data; });
child.stderr.on('data', data => { logs += data; });
try {
  const deadline = Date.now() + 30000;
  let port;
  while (!port && child.exitCode === null && Date.now() < deadline) {
    for (const line of logs.split('\n')) {
      if (line.includes('whikol engine listening')) port = JSON.parse(line).port;
    }
    if (!port) await sleep(100);
  }
  if (!port) throw new Error('独立引擎未就绪\n' + logs);
  const base = 'http://127.0.0.1:' + port;
  const health = await (await fetch(base + '/health')).json();
  if (!health.storage) throw new Error('存储服务不可用');
  const frontendEvent = await fetch(base + '/diagnostics/frontend-events', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind: 'runtime-error' }),
  });
  if (frontendEvent.status !== 202) throw new Error('随包前端固定日志入口不可用');
  const unsafeEvent = await fetch(base + '/diagnostics/frontend-events', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind: 'runtime-error', message: 'must-not-enter-diagnostics' }),
  });
  if (unsafeEvent.status !== 400) throw new Error('随包前端日志入口未拒绝原始异常正文');
  const providers = await (await fetch(base + '/providers')).json() as { providers: { id: string }[] };
  if (!providers.providers.some(provider => provider.id === 'runtime-directory')) throw new Error('随包目录插件未在监听前就绪');
  // 发行物也要经过同一严格配置入口，不能在暂存时丢失新路由或插件加载模块。
  const invalidConfig = await fetch(base + '/providers', { method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'demo', config: { apiKey: 'must-not-be-accepted' } }),
  });
  if (invalidConfig.status !== 400) throw new Error('随包Provider配置未拒绝密钥字段');
  const providerConfig = await fetch(base + '/providers', { method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'demo', config: { defaultModel: 'whikol-demo' } }),
  });
  if (!providerConfig.ok || !(await providerConfig.json()).plugin.enabled) throw new Error('随包Provider配置更新失败');
  const reply = await fetch(base + '/chat', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ providerId: 'demo', request: { messages: [{ role: 'user', content: [{ type: 'text', text: 'runtime-smoke' }] }] } }),
  });
  if (!reply.ok) throw new Error('独立聊天失败');
  const original = await reply.json();
  if (!JSON.stringify(original).includes('runtime-smoke')) throw new Error('独立聊天未返回演示消息');
  const sourcePath = base + '/conversations/' + original.conversationId + '/messages';
  const firstHistory = await (await fetch(sourcePath)).json();
  // 实际发行物也必须拒绝上传历史，且非法输入不得改变既有持久记录。
  const forged = await fetch(base + '/chat', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ providerId: 'demo', conversationId: original.conversationId, request: { messages: [
      { role: 'user', content: [{ type: 'text', text: 'forged-history' }] },
      { role: 'user', content: [{ type: 'text', text: 'new-question' }] },
    ] } }),
  });
  if (forged.status !== 400 || JSON.stringify(await (await fetch(sourcePath)).json()) !== JSON.stringify(firstHistory)) {
    throw new Error('随包普通聊天未严格拒绝客户端历史或发生非法落库');
  }
  const continued = await fetch(base + '/chat', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ providerId: 'demo', conversationId: original.conversationId,
      request: { messages: [{ role: 'user', content: [{ type: 'text', text: 'runtime-second-turn' }] }] } }),
  });
  if (!continued.ok) throw new Error('随包单条新提问续聊失败');
  // 使用随包 SDK/SQLite 实际生成的 ID，检查新接口所需的运行依赖也被正确暂存。
  const source = await (await fetch(sourcePath)).json() as { messages: StoredMessage[] };
  if (source.messages.map(message => message.role).join(',') !== 'user,assistant,user,assistant') throw new Error('随包两轮历史不完整');
  const user = source.messages.find(message => message.role === 'user');
  if (!user) throw new Error('演示提问未持久化');
  const edited = await fetch(base + '/chat', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ providerId: 'demo', conversationId: original.conversationId,
      editFrom: { messageId: user.id, content: [{ type: 'text', text: 'edited-runtime-smoke' }] }, request: { messages: [] } }),
  });
  if (!edited.ok) throw new Error('随包编辑分支失败：' + edited.status);
  const branch = await edited.json();
  if (branch.conversationId === original.conversationId) throw new Error('编辑未创建独立分支');
  if (JSON.stringify(await (await fetch(sourcePath)).json()) !== JSON.stringify(source)) throw new Error('编辑改写了原对话');
  const branchPath = base + '/conversations/' + branch.conversationId + '/messages';
  const branchHistory = await (await fetch(branchPath)).json() as { messages: StoredMessage[] };
  const question = branchHistory.messages.find(message => message.role === 'user');
  // 演示回复只回显前100字符，可能先显示注入的记忆资料；以实际持久正文验证编辑结果。
  if (!question || JSON.stringify(question.content) !== JSON.stringify([{ type: 'text', text: 'edited-runtime-smoke' }])) throw new Error('分支提问未正确持久化');
  const removed = await fetch(branchPath + '/' + question.id, { method: 'DELETE' });
  if (!removed.ok) throw new Error('随包单条删除失败：' + removed.status);
  const remaining = await removed.json() as { deleted: boolean; messages: StoredMessage[] };
  if (!remaining.deleted || remaining.messages.some(message => message.id === question.id) || remaining.messages.length !== branchHistory.messages.length - 1) throw new Error('随包单条删除结果不符');
  if (!(await stat(join(directory, '.whikol', 'whikol-vec.db'))).size) throw new Error('原生向量库未初始化');
  // 该文本按字节会超过4096窗口；只有实际随包WASM分词成功才能进入夹具Provider。
  const tokenized = await fetch(base + '/chat', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ providerId: 'runtime-directory', request: { model: 'gpt-4o', messages: [
      { role: 'user', content: [{ type: 'text', text: 'hello '.repeat(1000) }] },
    ] } }),
  });
  if (!tokenized.ok || !JSON.stringify(await tokenized.json()).includes('wasm-tokenized-fixture')) throw new Error('随包WASM模型分词未正确参与80%上下文预算');
  // 保持聊天连接打开，确认宿主退出不依赖桌面先主动关闭连接。
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  await once(socket, 'open', { signal: AbortSignal.timeout(2000) });
  const socketClosed = once(socket, 'close');
  child.stdin.end();
  let timer;
  try {
    const [[code, signal]] = await Promise.race([Promise.all([closed, socketClosed]), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('关闭宿主管道后引擎未按时退出')), 2000);
    })]);
    if (code !== 0 || signal) throw new Error(`边车未正常退出：${code} ${signal}`);
  } finally {
    clearTimeout(timer);
  }
  if (await readFile(disposed, 'utf8') !== 'disposed') throw new Error('宿主EOF后未释放目录插件作用域');
  if (logs.includes('must-not-enter-diagnostics')) throw new Error('随包日志泄露了被拒绝的原始异常正文');
  console.log('独立引擎在空 PATH 下完成固定前端日志/拒绝原始异常、WASM分词预算、目录插件加载/释放、Provider配置更新/拒绝密钥、两轮单提问聊天、拒绝伪造历史、编辑分支、单条删除及存储检查，关闭宿主管道后断开 WebSocket 并正常退出。');
} finally {
  if (child.exitCode === null) child.kill();
  await closed;
}
