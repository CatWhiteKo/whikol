import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Context, hasBalancedToolMessages } from '@whikol/sdk';
import { SqliteStorageService } from '@whikol/plugin-storage-sqlite';
import { expect, it, vi } from 'vitest';

it('真实工具执行中硬终止后，启动监听前恢复未知结果，原副作用不重跑且可续聊同步', async () => {
  const root = mkdtempSync(join(tmpdir(), 'whikol-interrupted-'));
  const dbPath = join(root, 'history.sqlite');
  const marker = join(root, 'effects.txt');
  const source = `
import { appendFileSync } from 'node:fs';
import { WhikolKernel } from ${JSON.stringify(new URL('../../dist/kernel.js', import.meta.url).href)};
import { runChat } from ${JSON.stringify(new URL('../../dist/chat.js', import.meta.url).href)};
import { sqliteStoragePlugin } from ${JSON.stringify(new URL('../../../../plugins/storage-sqlite/dist/index.js', import.meta.url).href)};
const kernel = new WhikolKernel({logLevel:'silent'});
await kernel.loadPlugin('storage', sqliteStoragePlugin, {dbPath:${JSON.stringify(dbPath)}}).await();
kernel.ctx.toolRegistry.register({name:'first',description:'fixture',inputSchema:{type:'object'}}, async () => {
 appendFileSync(${JSON.stringify(marker)}, ${JSON.stringify('first\n')});
 console.log('TOOL_STARTED');
 await new Promise(() => {setInterval(() => {}, 1000);});
 return {content:'unreachable'};
});
kernel.ctx.toolRegistry.register({name:'second',description:'fixture',inputSchema:{type:'object'}}, async () => {
 appendFileSync(${JSON.stringify(marker)}, ${JSON.stringify('second\n')}); return {content:'unreachable'};
});
const provider={id:'fixture',name:'fixture',models:['model'],capabilities:{supportsVision:false,supportsToolUse:true,supportsStreaming:true,supportedModalities:['text'],maxContextTokens:10000},async healthCheck(){return {status:'healthy'};},async *chat(){yield {type:'tool_use',id:'first-call',name:'first',input:{}};yield {type:'tool_use',id:'second-call',name:'second',input:{}};yield {type:'done'};}};
await runChat(kernel,{id:'request',conversationId:'interrupted',providerId:'fixture',modelId:'model',request:{messages:[{role:'user',content:[{type:'text',text:'start'}]}]}},provider,['first','second']);
`;
  const children: { child: ChildProcessWithoutNullStreams; closed: Promise<unknown[]> }[] = [];
  const launch = (args: string[], demo = false) => {
    const child = spawn(process.execPath, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: {
      SystemRoot: process.env.SystemRoot, PATH: process.env.PATH,
      WHIKOL_DB_PATH: dbPath, WHIKOL_DESKTOP_PIPE: '1', WHIKOL_ENGINE_PORT: '0',
      WHIKOL_LOCAL_MODELS: 'interrupted-fixture', WHIKOL_APP_VERSION: '0.1.0',
      ...(demo ? { WHIKOL_DEMO_MODE: '1' } : {}),
    } });
    const closed = once(child, 'close');
    children.push({ child, closed });
    let output = '';
    child.stdout.on('data', data => { output += String(data); });
    child.stderr.on('data', data => { output += String(data); });
    return { child, closed, output: () => output };
  };
  try {
    const interrupted = launch(['--input-type=module', '-e', source]);
    await vi.waitFor(() => expect(interrupted.output()).toContain('TOOL_STARTED'), { timeout: 10000 });
    // 强制终止只针对本测试创建的子进程，确保 finally/取消配对逻辑没有执行机会。
    interrupted.child.kill('SIGKILL');
    await interrupted.closed;
    expect(readFileSync(marker, 'utf8')).toBe('first\n');
    const engine = launch([fileURLToPath(new URL('../../dist/bin.js', import.meta.url))], true);
    await vi.waitFor(() => expect(engine.output()).toContain('whikol engine listening'), { timeout: 15000 });
    const records = engine.output().split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line) as { msg: string; port?: number });
    const port = records.find(record => record.msg === 'whikol engine listening')!.port;
    const base = `http://127.0.0.1:${port}`;
    const response = await fetch(base + '/conversations/interrupted/messages');
    const initial = await response.json() as { messages: { role: string; content: unknown[] }[] };
    expect(response.status).toBe(200);
    expect(initial.messages.at(-1)?.content).toEqual(['first-call', 'second-call'].map(toolUseId => ({ type: 'tool_result', toolUseId, content: '上次运行中断，工具可能已执行，结果未知', isError: true })));
    const continuation = await fetch(base + '/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      conversationId: 'interrupted', providerId: 'demo', request: { model: 'whikol-demo', messages: [{ role: 'user', content: [{ type: 'text', text: 'continue' }] }] },
    }) });
    expect(continuation.status).toBe(200);
    expect(JSON.stringify(await continuation.json())).toContain('第 2 轮');
    engine.child.stdin.end();
    expect(await engine.closed).toEqual([0, null]);
    expect(readFileSync(marker, 'utf8')).toBe('first\n');
    const ctx = new Context();
    const sourceFiber = await ctx.use(SqliteStorageService, { dbPath }).await();
    const peerCtx = new Context();
    const peerFiber = await peerCtx.use(SqliteStorageService, { dbPath: join(root, 'peer.sqlite') }).await();
    try {
      const snapshot = ctx.storage!.exportSyncHistory();
      expect(hasBalancedToolMessages(snapshot.messages)).toBe(true);
      expect(ctx.storage!.recoverInterruptedToolCalls().recoveredCalls).toBe(0);
      // 使用真实同步应用事务，验证恢复结果能通过工具配对校验并完整传到第二库。
      peerCtx.storage!.applySyncHistory(snapshot, peerCtx.storage!.exportSyncHistory());
      expect(peerCtx.storage!.exportSyncHistory()).toEqual(snapshot);
    } finally { await sourceFiber.dispose(); await peerFiber.dispose(); }
  } finally {
    for (const { child, closed } of children) {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await closed;
    }
  }
}, 30000);
