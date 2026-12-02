import { once } from 'node:events';
import type { ChatChunk, ChatRequest } from '@whikol/core';
import { sqliteStoragePlugin } from '@whikol/plugin-storage-sqlite';
import { expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { WhikolKernel } from '../kernel.js';
import { startEngineServer } from '../server.js';

it('会话角色约束 HTTP 与 WS 的默认模型、工具发现和执行，重生成分支继承同一角色', async () => {
  const kernel = new WhikolKernel({ logLevel: 'silent' });
  await kernel.loadPlugin('storage', sqliteStoragePlugin, { dbPath: ':memory:' }).await();
  const handled: string[] = [];
  const calls: ChatRequest[] = [];
  // 三种工具分别代表双方都允许、仅引擎允许和仅角色允许，三者都有实际执行回调。
  const names = ['shared', 'engine_only', 'role_only'];
  const definitions = names.map(name => ({ name, description: name, inputSchema: { type: 'object' } }));
  for (const definition of definitions) {
    kernel.ctx.toolRegistry.register(definition, async () => {
      handled.push(definition.name);
      return { content: definition.name };
    });
  }
  kernel.ctx.providerManager.register({
    id: 'fixture', name: 'fixture', models: ['first', 'role-default'],
    capabilities: { maxContextTokens: 2048, supportsVision: false, supportsToolUse: true,
      supportsStreaming: true, supportedModalities: ['text'] },
    async healthCheck() { return { status: 'healthy' }; },
    async *chat(request): AsyncGenerator<ChatChunk> {
      calls.push(structuredClone(request));
      if (request.messages.at(-1)?.content.some(p => p.type === 'text' && p.text === '断流')) {
        yield { type: 'tool_use', id: 'partial', name: 'shared', input: {} };
        return;
      }
      if (request.messages.at(-1)?.role === 'user') {
        // 模型即使生成从未公开的调用，执行器也必须按服务端角色和引擎配置重新授权。
        for (const name of names) yield { type: 'tool_use', id: name, name, input: {} };
      } else {
        yield { type: 'text_delta', text: '完成' };
      }
      yield { type: 'done' };
    },
  });
  const server = await startEngineServer(kernel, { port: 0, allowedTools: ['shared', 'engine_only'] });
  const base = `http://127.0.0.1:${server.port}`;
  const request = (path: string, method = 'GET', body?: unknown) => fetch(base + path, {
    method, headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const prompt = { messages: [{ role: 'user', content: [{ type: 'text', text: '使用工具' }] }], tools: definitions };
  let socket: WebSocket | undefined;
  try {
    const presets = await request('/agents/templates');
    expect(presets.status).toBe(200);
    expect((await presets.json() as { templates: unknown[] }).templates).toHaveLength(3);

    const role = { name: '角色', systemPrompt: '角色指令', providerId: 'fixture', modelId: 'role-default',
      allowedTools: ['shared', 'role_only'] };
    const created = await request('/agents', 'POST', role);
    expect(created.status).toBe(201);
    const { agent } = await created.json() as { agent: { id: string } };
    const edited = await request(`/agents/${agent.id}`, 'PUT', { ...role, systemPrompt: '修订后的角色指令' });
    expect(edited.ok).toBe(true);
    const linked = await request('/conversations', 'POST', { agentId: agent.id });
    expect(linked.status).toBe(201);
    const { conversation } = await linked.json() as { conversation: { id: string; agentId: string } };
    expect(conversation.agentId).toBe(agent.id);

    // 在独立会话模拟模型发出工具片段后掉线，核对真实执行器及数据库。
    const broken = await request('/conversations', 'POST', { agentId: agent.id });
    const brokenId = (await broken.json() as { conversation: { id: string } }).conversation.id;
    const failed = await request('/chat', 'POST', { providerId: 'auto', conversationId: brokenId,
      request: { messages: [{ role: 'user', content: [{ type: 'text', text: '断流' }] }] } });
    expect(failed.ok).toBe(false);
    expect(handled).toEqual([]);
    expect((await kernel.ctx.storage!.listMessages(brokenId)).map(row => row.role)).toEqual(['user']);
    calls.length = 0;

    const original = await request('/chat', 'POST', {
      providerId: 'auto', conversationId: conversation.id, request: prompt,
    });
    expect(original.status).toBe(200);
    const result = await original.json() as { message: { id: string } };
    socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
    await once(socket, 'open');
    const branch = new Promise<string>((resolve, reject) => {
      socket!.on('message', raw => {
        const event = JSON.parse(raw.toString());
        if (event.type === 'complete') resolve(event.conversationId);
        if (event.type === 'error') reject(new Error(event.error));
      });
      socket!.once('error', reject);
      socket!.once('close', () => reject(new Error('分支完成前连接已关闭')));
    });
    socket.send(JSON.stringify({ type: 'chat', providerId: 'auto', conversationId: conversation.id,
      regenerateFrom: result.message.id, request: { messages: [] } }));
    const branchId = await branch;
    expect(branchId).not.toBe(conversation.id);
    expect((await kernel.ctx.storage!.getConversation(branchId))?.agentId).toBe(agent.id);
    expect(calls).toHaveLength(4);
    for (const call of calls) {
      expect(call.model).toBe('role-default');
      expect(call.systemPrompt).toContain('修订后的角色指令');
      expect(call.tools?.map(tool => tool.name)).toEqual(['shared']);
    }
    for (const round of [calls[1], calls[3]]) {
      const results = round.messages.at(-1)?.content;
      expect(results).toEqual([
        expect.objectContaining({ type: 'tool_result', toolUseId: 'shared', content: 'shared' }),
        expect.objectContaining({ type: 'tool_result', toolUseId: 'engine_only', isError: true }),
        expect.objectContaining({ type: 'tool_result', toolUseId: 'role_only', isError: true }),
      ]);
    }
    expect(handled).toEqual(['shared', 'shared']);
    for (const id of [conversation.id, branchId, brokenId]) {
      expect((await request(`/conversations/${id}`, 'PATCH', { agentId: null })).ok).toBe(true);
      expect((await kernel.ctx.storage!.getConversation(id))?.agentId).toBeFalsy();
    }
    expect((await request(`/agents/${agent.id}`, 'DELETE')).ok).toBe(true);
    expect((await request(`/agents/${agent.id}`)).status).toBe(404);
  } finally {
    socket?.terminate();
    await server.close();
    await kernel.dispose();
  }
});
