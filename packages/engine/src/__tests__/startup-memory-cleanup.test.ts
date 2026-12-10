import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { sqliteStoragePlugin } from '@whikol/plugin-storage-sqlite';
import { MemoryVectorService } from '@whikol/plugin-memory-vector';
import { expect, it, vi } from 'vitest';
import { WhikolKernel } from '../kernel.js';
import { importChatHistory } from '../memories.js';

it('已导入标记不能跳过有效删除，精确撤销和未命中编辑/独立记忆保持原样', async () => {
  const root = mkdtempSync(join(tmpdir(), 'whikol-startup-memory-'));
  const kernel = new WhikolKernel({ logLevel: 'silent' });
  const memoryPath = join(root, 'memory.db');
  await kernel.loadPlugin('storage', sqliteStoragePlugin, { dbPath: join(root, 'history.db') }).await();
  await kernel.loadPlugin('memory', MemoryVectorService, { dbPath: memoryPath }).await();
  const storage = kernel.ctx.storage!, memory = kernel.ctx.memoryVector;
  try {
    for (const id of ['deleted', 'restored', 'live']) {
      await storage.createConversation({ id });
      await storage.addMessage({ id: id + '-message', conversationId: id, message: { role: 'user', content: [{ type: 'text', text: id + ' fact' }] } });
    }
    await importChatHistory(kernel);
    const restored = storage.takeConversation('restored')!;
    storage.restoreDeletedConversation(restored);
    storage.takeConversation('deleted');
    storage.takeMessage('live', 'live-message');
    const untouched = memory.put({ conversationId: 'live', messageId: 'untargeted', text: 'manually edited survivor' });
    const independent = memory.put({ conversationId: 'independent', messageId: 'live-message', text: 'independent survivor' });
    const restoredEntry = memory.list().find(entry => entry.conversationId === 'restored')!;
    const edited = memory.update(restoredEntry.id, 'restored manually edited fact')!;
    // 失败必须向启动入口传播；不能记完日志仍对外监听并暴露未清理的旧记忆。
    const raw = new DatabaseSync(memoryPath);
    raw.exec(`CREATE TRIGGER refuse_cleanup BEFORE DELETE ON memory_entries_v1 BEGIN SELECT RAISE(ABORT,'private fixture failure'); END`);
    const before = memory.list();
    const logged = vi.spyOn(kernel.logger, 'error');
    await expect(importChatHistory(kernel)).rejects.toThrow('private fixture failure');
    expect(logged).toHaveBeenCalledWith('startup memory deletion cleanup failed');
    expect(memory.list()).toEqual(before);
    raw.exec('DROP TRIGGER refuse_cleanup'); raw.close();
    await importChatHistory(kernel);
    expect(memory.list().sort((a, b) => a.id < b.id ? -1 : 1)).toEqual([untouched, independent, edited].sort((a, b) => a.id < b.id ? -1 : 1));
    const after = memory.list();
    await importChatHistory(kernel);
    expect(memory.list()).toEqual(after);
  } finally { await kernel.dispose(); }
});

it('真实主库删除提交后硬杀，实际bin重启清理搜索及新会话模型上下文', async () => {
  const root = mkdtempSync(join(tmpdir(), 'whikol-crash-delete-'));
  const dbPath = join(root, 'history.db'), memoryPath = join(root, 'memory.db');
  const privateText = 'erasecrash confidential memory';
  let modelRequest = '';
  const model = createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += String(chunk);
    modelRequest = body;
    response.writeHead(200, { 'Content-Type': 'text/event-stream' });
    response.end('data: ' + JSON.stringify({ id: 'fixture', choices: [{ index: 0, delta: { content: 'safe answer' }, finish_reason: null }] }) + '\n\ndata: ' + JSON.stringify({ id: 'fixture', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n');
  });
  model.listen(0, '127.0.0.1'); await once(model, 'listening');
  const address = model.address();
  if (!address || typeof address === 'string') throw new Error('fixture address');
  const source = `
import {WhikolKernel} from ${JSON.stringify(new URL('../../dist/kernel.js', import.meta.url).href)};
import {sqliteStoragePlugin} from ${JSON.stringify(new URL('../../../../plugins/storage-sqlite/dist/index.js', import.meta.url).href)};
import {MemoryVectorService} from ${JSON.stringify(new URL('../../../../plugins/memory-vector/dist/index.js', import.meta.url).href)};
import {importChatHistory} from ${JSON.stringify(new URL('../../dist/memories.js', import.meta.url).href)};
const kernel=new WhikolKernel({logLevel:'silent'});
await kernel.loadPlugin('storage',sqliteStoragePlugin,{dbPath:${JSON.stringify(dbPath)}}).await();
await kernel.loadPlugin('memory',MemoryVectorService,{dbPath:${JSON.stringify(memoryPath)}}).await();
await kernel.ctx.storage.createConversation({id:'deleted'});
await kernel.ctx.storage.addMessage({id:'secret',conversationId:'deleted',message:{role:'user',content:[{type:'text',text:${JSON.stringify(privateText)}}]}});
await importChatHistory(kernel);
kernel.ctx.memoryVector.put({conversationId:'independent',messageId:'note',text:'erasecrash harmless surviving reference'});
kernel.ctx.storage.takeConversation('deleted');
console.log('DELETE_COMMITTED');setInterval(()=>{},1000);`;
  const launch = (args: string[]) => {
    const child = spawn(process.execPath, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: {
      SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, WHIKOL_DB_PATH: dbPath, WHIKOL_MEMORY_DB_PATH: memoryPath,
      WHIKOL_DESKTOP_PIPE: '1', WHIKOL_ENGINE_PORT: '0', WHIKOL_LOCAL_MODELS: 'cleanup-fixture',
      WHIKOL_LOCAL_BASE_URL: `http://127.0.0.1:${address.port}/v1`, WHIKOL_APP_VERSION: '0.1.0',
    } });
    const closed = once(child, 'close'); let output = '';
    child.stdout.on('data', data => { output += String(data); }); child.stderr.on('data', data => { output += String(data); });
    return { child, closed, output: () => output };
  };
  const children: ReturnType<typeof launch>[] = [];
  try {
    const interrupted = launch(['--input-type=module', '-e', source]); children.push(interrupted);
    await vi.waitFor(() => expect(interrupted.output()).toContain('DELETE_COMMITTED'), { timeout: 10000 });
    interrupted.child.kill('SIGKILL'); await interrupted.closed;
    const raw = new DatabaseSync(memoryPath);
    raw.exec(`CREATE TRIGGER startup_refusal BEFORE DELETE ON memory_entries_v1 BEGIN SELECT RAISE(ABORT,'private startup refusal'); END`);
    const failed = launch([fileURLToPath(new URL('../../dist/bin.js', import.meta.url))]); children.push(failed);
    try {
      await vi.waitFor(() => expect(failed.child.exitCode).toBe(1), { timeout: 15000 });
      await failed.closed;
      expect(failed.output()).not.toContain('whikol engine listening');
      expect(failed.output()).toContain('startup memory deletion cleanup failed');
      expect(failed.output()).not.toContain('private startup refusal');
      raw.exec('DROP TRIGGER startup_refusal');
    } finally { raw.close(); }
    const engine = launch([fileURLToPath(new URL('../../dist/bin.js', import.meta.url))]); children.push(engine);
    await vi.waitFor(() => expect(engine.output()).toContain('whikol engine listening'), { timeout: 15000 });
    const records = engine.output().split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line) as { msg: string; port?: number });
    const base = 'http://127.0.0.1:' + records.find(record => record.msg === 'whikol engine listening')!.port;
    expect((await fetch(base + '/conversations/deleted/messages')).status).toBe(404);
    const search = await fetch(base + '/memories?q=erasecrash');
    const results = await search.text();
    expect(search.status).toBe(200); expect(results).not.toContain(privateText); expect(results).toContain('independent');
    const answer = await fetch(base + '/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      providerId: 'local', request: { model: 'cleanup-fixture', messages: [{ role: 'user', content: [{ type: 'text', text: 'erasecrash' }] }] },
    }) });
    expect(answer.status).toBe(200);
    expect(modelRequest).toContain('harmless surviving reference');
    expect(modelRequest).not.toContain(privateText);
    engine.child.stdin.end(); expect(await engine.closed).toEqual([0, null]);
  } finally {
    for (const { child, closed } of children) {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
      await closed;
    }
    await new Promise<void>((resolve, reject) => model.close(error => error ? reject(error) : resolve()));
  }
}, 30000);
