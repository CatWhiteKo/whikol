import type { ChatChunk, ChatRequest } from '@whikol/core';
import { sqliteStoragePlugin } from '@whikol/plugin-storage-sqlite';
import { expect, it } from 'vitest';
import { WhikolKernel } from '../kernel.js';
import { startEngineServer } from '../server.js';

it('编排 HTTP 在图运行前校验所有节点的工具权限，授权后才能执行并汇总', async () => {
  const kernel = new WhikolKernel({ logLevel: 'silent' });
  await kernel.loadPlugin('storage', sqliteStoragePlugin, { dbPath: ':memory:' }).await();
  const storage = kernel.ctx.storage!;
  const role = await storage.createAgent({
    name: '测试分析师', systemPrompt: '检查报告', providerId: 'fixture', modelId: 'stub', allowedTools: ['preview'],
  });
  const prompts: ChatRequest[] = [];
  const handled: string[] = [];
  kernel.ctx.providerManager.register({
    id: 'fixture', name: '测试模型', models: ['stub'],
    capabilities: { maxContextTokens: 4096, supportsVision: false, supportsToolUse: true,
      supportsStreaming: true, supportedModalities: ['text'] },
    async healthCheck() { return { status: 'healthy' }; },
    async *chat(request): AsyncGenerator<ChatChunk> {
      prompts.push(request);
      yield { type: 'text_delta', text: '模型已检查' };
      yield { type: 'done' };
    },
  });
  for (const name of ['preview', 'publish']) {
    kernel.ctx.toolRegistry.register({ name, description: name, inputSchema: { type: 'object' } }, async () => {
      handled.push(name);
      return { content: name };
    });
  }
  const server = await startEngineServer(kernel, { port: 0, allowedTools: ['preview', 'publish'] });
  try {
    // 未授权步骤故意放在末尾，确保之前的模型节点和已授权工具都未经执行。
    const nodes = [
      { id: 'goal', type: 'input' },
      { id: 'review', type: 'agent', agentId: role.id },
      { id: 'preview', type: 'tool', agentId: role.id, toolName: 'preview' },
      { id: 'publish', type: 'tool', agentId: role.id, toolName: 'publish' },
      { id: 'result', type: 'output' },
    ].map((node, index) => ({ ...node, x: index * 100, y: 0 }));
    const workflow = { nodes, edges: nodes.slice(1).map((node, index) => ({ from: nodes[index].id, to: node.id })) };
    const run = () => fetch('http://127.0.0.1:' + server.port + '/orchestrations/run', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ mode: 'workflow', goal: '生成报告', workflow }),
    });
    expect((await run()).status).toBe(403);
    expect(prompts).toHaveLength(0);
    expect(handled).toEqual([]);
    expect(await storage.listConversations()).toEqual([]);

    // 通过同一入口重跑相同图，以确认拒绝确实源自角色权限。
    await storage.updateAgent(role.id, { name: role.name, systemPrompt: role.systemPrompt,
      providerId: role.providerId, modelId: role.modelId, allowedTools: ['preview', 'publish'] });
    const response = await run();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ output: 'publish', steps: nodes.map(node => ({ id: node.id, status: 'done' })) });
    expect(prompts).toHaveLength(1);
    expect(prompts[0].systemPrompt).toContain(role.systemPrompt);
    expect(handled).toEqual(['preview', 'publish']);
  } finally {
    await server.close();
    await kernel.dispose();
  }
});
