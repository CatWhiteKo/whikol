import { Context } from '@whikol/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  A2AClient,
  A2AServerConfigSchema,
  A2AService,
  A2A_TOOL_NAME,
  AgentCardSchema,
  RpcErrorCode,
  a2aClientPlugin,
  type A2AExecutor,
  type A2AServerConfig,
  type A2ATask,
} from '../index.js';

const config: A2AServerConfig = {
  agentId: 'role-secret-id',
  allowedTools: ['preview'],
  name: '测试 Agent',
  description: '原样回声',
  skills: [{ id: 'echo', name: '回声', description: '返回输入文本' }],
};

const message = (text: string, extra: Record<string, unknown> = {}) => ({
  kind: 'message' as const,
  messageId: 'm-1',
  role: 'user' as const,
  parts: [{ kind: 'text' as const, text }],
  ...extra,
});

const rpc = (method: string, params?: unknown, id: number | string = 1) => ({ jsonrpc: '2.0', id, method, params });
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const echo: A2AExecutor = async ({ text }) => `回声：${text}`;

async function serve(overrides: Partial<A2AServerConfig> = {}) {
  const ctx = new Context();
  await ctx.use(A2AService, { ...config, ...overrides });
  return ctx;
}

// 用 fetch 替身把客户端请求转给另一个 Context 中的服务，模拟独立进程间的 HTTP 往返。
function remoteFetch(ctx: Context, base: string, executor: A2AExecutor, log: RequestInit[] = []): typeof fetch {
  return async (input, init = {}) => {
    log.push(init);
    const url = new URL(String(input));
    if (url.pathname === '/.well-known/agent.json')
      return Response.json(ctx.a2a.card(new URL('/a2a', base).href));
    if (url.pathname === '/a2a' && init.method === 'POST')
      return Response.json(await ctx.a2a.handle(JSON.parse(String(init.body)), executor));
    return new Response('not found', { status: 404 });
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Agent Card', () => {
  it('序列化结果符合协议结构且不暴露本地角色与工具配置', async () => {
    const ctx = await serve();
    const card = ctx.a2a.card('http://127.0.0.1:19831/a2a');
    const json = JSON.stringify(card);
    expect(AgentCardSchema.parse(JSON.parse(json))).toEqual(card);
    expect(card).toMatchObject({
      name: '测试 Agent',
      url: 'http://127.0.0.1:19831/a2a',
      preferredTransport: 'JSONRPC',
      capabilities: { streaming: false, pushNotifications: false },
      defaultInputModes: ['text/plain'],
      skills: [{ id: 'echo', tags: [] }],
    });
    expect(json).not.toContain('role-secret-id');
    expect(json).not.toContain('preview');
  });

  it('配置缺少技能或带未知字段时拒绝加载，工具默认不开放', () => {
    expect(A2AServerConfigSchema.safeParse({ ...config, skills: [] }).success).toBe(false);
    expect(A2AServerConfigSchema.safeParse({ ...config, token: 'x' }).success).toBe(false);
    const { allowedTools: _omitted, ...rest } = config;
    expect(A2AServerConfigSchema.parse(rest).allowedTools).toEqual([]);
  });
});

describe('任务生命周期', () => {
  it('按 submitted → working → completed 流转并保存产物', async () => {
    const ctx = await serve();
    const states: string[] = [];
    ctx.a2a.watch((task) => states.push(task.status.state));
    let release!: (text: string) => void;
    const { task, done } = ctx.a2a.submit(message('你好'), () => new Promise((resolve) => (release = resolve)));
    expect(task.status.state).toBe('submitted');
    await tick();
    expect(ctx.a2a.get(task.id)?.status.state).toBe('working');
    release('完成');
    const finished = await done;
    expect(states).toEqual(['submitted', 'working', 'completed']);
    expect(finished.status.state).toBe('completed');
    expect(finished.artifacts[0].parts).toEqual([{ kind: 'text', text: '完成' }]);
    expect(finished.history.map((item) => item.role)).toEqual(['user', 'agent']);
    expect(ctx.a2a.get(task.id, 0)?.history).toEqual([]);
  });

  it('执行失败时进入 failed 且不回传内部错误细节', async () => {
    const ctx = await serve();
    const { done } = ctx.a2a.submit(message('x'), async () => {
      throw new Error('C:/Users/secret/provider-key');
    });
    const failed = await done;
    expect(failed.status.state).toBe('failed');
    expect(JSON.stringify(failed)).not.toContain('secret');
    expect(failed.status.message?.parts[0].text).toBe('任务执行失败');
  });

  it('JSON-RPC 支持阻塞提交、非阻塞提交后查询，并返回规范错误码', async () => {
    const ctx = await serve();
    const blocking = await ctx.a2a.handle(rpc('message/send', { message: message('一') }), echo);
    expect(blocking).toMatchObject({ id: 1, result: { kind: 'task', status: { state: 'completed' } } });

    const queued = (await ctx.a2a.handle(
      rpc('message/send', { message: message('二'), configuration: { blocking: false } }, 'q'),
      echo,
    )) as { result: A2ATask };
    expect(queued.result.status.state).toBe('submitted');
    await tick();
    const fetched = await ctx.a2a.handle(rpc('tasks/get', { id: queued.result.id }), echo);
    expect(fetched).toMatchObject({ result: { status: { state: 'completed' }, artifacts: [{ parts: [{ text: '回声：二' }] }] } });

    const code = async (body: unknown) => ((await ctx.a2a.handle(body, echo)) as { error?: { code: number } }).error?.code;
    expect(await code({ foo: 1 })).toBe(RpcErrorCode.InvalidRequest);
    expect(await code(rpc('tasks/cancel', { id: 'x' }))).toBe(RpcErrorCode.MethodNotFound);
    expect(await code(rpc('message/send', { message: { ...message('x'), role: 'agent' } }))).toBe(RpcErrorCode.InvalidParams);
    expect(await code(rpc('tasks/get', { id: 'missing' }))).toBe(RpcErrorCode.TaskNotFound);
    expect(await code(rpc('message/send', { message: message('x', { taskId: queued.result.id }) }))).toBe(
      RpcErrorCode.UnsupportedOperation,
    );
  });

  it('达到容量上限时淘汰已结束任务，全部运行中则拒绝新任务', async () => {
    const ctx = await serve({ maxTasks: 1 });
    const first = ctx.a2a.submit(message('a'), echo);
    await first.done;
    let release!: (text: string) => void;
    const second = ctx.a2a.submit(message('b'), () => new Promise((resolve) => (release = resolve)));
    expect(ctx.a2a.get(first.task.id)).toBeUndefined();
    const rejected = await ctx.a2a.handle(rpc('message/send', { message: message('c') }), echo);
    expect(rejected).toMatchObject({ error: { code: RpcErrorCode.CapacityExceeded } });
    await tick();
    release('ok');
    expect((await second.done).status.state).toBe('completed');
  });
});

describe('A2A 客户端（模拟跨进程）', () => {
  it('先发现 Agent Card，再向其 RPC 端点提交任务并取回结果', async () => {
    const remote = await serve();
    const log: RequestInit[] = [];
    const client = new A2AClient('http://peer.test', { fetch: remoteFetch(remote, 'http://peer.test', echo, log) });
    expect((await client.card()).name).toBe('测试 Agent');
    const result = await client.send('你好');
    expect(result).toMatchObject({ state: 'completed', text: '回声：你好' });
    expect(remote.a2a.get(result.taskId!)?.status.state).toBe('completed');
    expect(log.every((init) => init.redirect === 'error')).toBe(true);
    const body = JSON.parse(String(log.at(-1)?.body));
    expect(body).toMatchObject({ jsonrpc: '2.0', method: 'message/send', params: { configuration: { blocking: true } } });
  });

  it('远端返回中间态时轮询 tasks/get 直到终态', async () => {
    const calls: string[] = [];
    let polls = 0;
    const task = (state: string) => ({
      kind: 'task', id: 't-1', contextId: 'c-1', status: { state },
      artifacts: state === 'completed' ? [{ artifactId: 'a', parts: [{ kind: 'text', text: '晚到的结果' }] }] : [],
    });
    const fetcher: typeof fetch = async (input, init = {}) => {
      if (String(input).endsWith('/.well-known/agent.json'))
        return Response.json({
          protocolVersion: '0.2.5', name: 'slow', description: '', url: 'http://slow.test/rpc', version: '1',
          capabilities: {}, defaultInputModes: ['text/plain'], defaultOutputModes: ['text/plain'], skills: [],
        });
      const body = JSON.parse(String(init.body));
      calls.push(body.method);
      const state = body.method === 'tasks/get' && ++polls >= 2 ? 'completed' : 'working';
      return Response.json({ jsonrpc: '2.0', id: body.id, result: task(state) });
    };
    const result = await new A2AClient('http://slow.test', { fetch: fetcher, pollMs: 1 }).send('慢任务');
    expect(result).toEqual({ state: 'completed', text: '晚到的结果', taskId: 't-1', contextId: 'c-1' });
    expect(calls).toEqual(['message/send', 'tasks/get', 'tasks/get']);
  });

  it('拒绝端点与配置来源不一致的 Agent Card 以及远端 RPC 错误', async () => {
    const remote = await serve();
    const hijacked = new A2AClient('http://peer.test', { fetch: remoteFetch(remote, 'http://evil.test', echo) });
    await expect(hijacked.send('x')).rejects.toThrow('来源不一致');

    const failing: typeof fetch = async (input, init = {}) =>
      String(input).endsWith('agent.json')
        ? Response.json(remote.a2a.card('http://peer.test/a2a'))
        : Response.json({ jsonrpc: '2.0', id: JSON.parse(String(init.body)).id, error: { code: -32000, message: '忙' } });
    await expect(new A2AClient('http://peer.test', { fetch: failing }).send('x')).rejects.toThrow('-32000');
  });

  it('客户端插件只向配置的远端注册一个工具，卸载后注销', async () => {
    const remote = await serve();
    vi.stubGlobal('fetch', remoteFetch(remote, 'http://peer.test', echo));
    const registered: Array<{ name: string; handler: (input: Record<string, unknown>) => Promise<{ content: string; isError?: boolean }> }> = [];
    let unregistered = 0;
    const ctx = new Context();
    ctx.provide('toolRegistry', {
      register(definition: { name: string }, handler: (input: Record<string, unknown>) => Promise<{ content: string; isError?: boolean }>) {
        registered.push({ name: definition.name, handler });
        return () => void unregistered++;
      },
    });
    const fiber = ctx.use(a2aClientPlugin, { remotes: [{ id: 'peer', url: 'http://peer.test' }] });
    await fiber.await();
    expect(registered.map((tool) => tool.name)).toEqual([A2A_TOOL_NAME]);
    const call = registered[0].handler;
    expect(await call({ agent: 'peer', text: '你好' })).toEqual({ content: '回声：你好' });
    expect(await call({ agent: 'other', text: '你好' })).toMatchObject({ isError: true, content: '远程 Agent 未授权' });
    expect(await call({ agent: 'peer', text: '', url: 'http://evil.test' })).toMatchObject({ isError: true });
    await fiber.dispose();
    expect(unregistered).toBe(1);
  });

  it('客户端配置拒绝重复 ID 与非 HTTP 地址', () => {
    const ctx = new Context();
    const apply = (remotes: Array<{ id: string; url: string }>) => () => a2aClientPlugin.apply(ctx, { remotes });
    expect(apply([{ id: 'a', url: 'http://a.test' }, { id: 'a', url: 'http://b.test' }])).toThrow('重复');
    expect(apply([{ id: 'a', url: 'file:///etc/passwd' }])).toThrow();
  });
});
