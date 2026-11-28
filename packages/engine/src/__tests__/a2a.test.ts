import type { ChatChunk, ChatRequest } from '@whikol/core';
import { A2AClient, A2AService } from '@whikol/plugin-a2a-bridge';
import { sqliteStoragePlugin } from '@whikol/plugin-storage-sqlite';
import { expect, it } from 'vitest';
import { WhikolKernel } from '../kernel.js';
import { startEngineServer } from '../server.js';

async function setup(allowedTools: string[]) {
  const kernel = new WhikolKernel({ logLevel: 'silent' });
  await kernel.loadPlugin('storage', sqliteStoragePlugin, { dbPath: ':memory:' }).await();
  const storage = kernel.ctx.storage!;
  const role = await storage.createAgent({
    name: 'A2A 角色', systemPrompt: '对外协作角色', providerId: 'fixture', modelId: 'stub', allowedTools: ['preview', 'publish'],
  });
  const prompts: ChatRequest[] = [];
  kernel.ctx.providerManager.register({
    id: 'fixture', name: '测试模型', models: ['stub'],
    capabilities: { maxContextTokens: 4096, supportsVision: false, supportsToolUse: true,
      supportsStreaming: true, supportedModalities: ['text'] },
    async healthCheck() { return { status: 'healthy' }; },
    async *chat(request): AsyncGenerator<ChatChunk> {
      prompts.push(request);
      const last = request.messages.at(-1)?.content[0];
      yield { type: 'text_delta', text: `已处理：${last?.type === 'text' ? last.text : ''}` };
    },
  });
  for (const name of ['preview', 'publish']) {
    kernel.ctx.toolRegistry.register({ name, description: name, inputSchema: { type: 'object' } }, async () => ({ content: name }));
  }
  const server = await startEngineServer(kernel, { port: 0, allowedTools });
  return { kernel, role, prompts, server, base: `http://127.0.0.1:${server.port}` };
}

it('未启用 A2A 服务时发现与 RPC 端点均返回 404', async () => {
  const { kernel, server, base } = await setup([]);
  try {
    expect((await fetch(`${base}/.well-known/agent.json`)).status).toBe(404);
    expect((await fetch(`${base}/a2a`, { method: 'POST', body: '{}' })).status).toBe(404);
  } finally {
    await server.close();
    await kernel.dispose();
  }
});

it('A2A 客户端经真实 HTTP 调用引擎，任务以配置角色执行且工具取三方交集', async () => {
  const { kernel, role, prompts, server, base } = await setup(['preview', 'publish']);
  try {
    await kernel.loadPlugin('a2a-server', A2AService, {
      agentId: role.id, allowedTools: ['preview'], name: '本机 Agent', description: '测试',
      skills: [{ id: 'general', name: '通用', description: '通用任务' }],
    }).await();
    const client = new A2AClient(base);
    const card = await client.card();
    expect(card).toMatchObject({ name: '本机 Agent', url: `${base}/a2a` });
    expect(JSON.stringify(card)).not.toContain(role.id);

    const result = await client.send('整理报告', { contextId: 'remote-context' });
    expect(result).toMatchObject({ state: 'completed', text: '已处理：整理报告' });
    expect(prompts).toHaveLength(1);
    expect(prompts[0].systemPrompt).toContain('对外协作角色');
    // publish 虽在引擎与角色白名单内，但未在 A2A 配置中授权。
    expect(prompts[0].tools?.map((tool) => tool.name)).toEqual(['preview']);
    expect(kernel.ctx.a2a.get(result.taskId!)?.status.state).toBe('completed');
    // 远端 contextId 不会被用作本机会话 ID。
    expect((await kernel.ctx.storage!.listConversations()).map((item) => item.id)).not.toContain('remote-context');

    const parse = await fetch(`${base}/a2a`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' });
    expect(await parse.json()).toMatchObject({ error: { code: -32700 } });
    const foreign = await fetch(`${base}/a2a`, { method: 'POST', headers: { origin: 'https://evil.test' }, body: '{}' });
    expect(foreign.status).toBe(403);
  } finally {
    await server.close();
    await kernel.dispose();
  }
});
