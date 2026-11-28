import { Hono } from 'hono';
import { RpcErrorCode, rpcError, type A2AExecutor, type A2AService } from '@whikol/plugin-a2a-bridge';
import { resolveChat } from './resolve-chat.js';
import { runChat } from './chat.js';
import type { WhikolKernel } from './kernel.js';

export function a2aRoutes(kernel: WhikolKernel, allowedTools: readonly string[]) {
  const app = new Hono();
  // 服务仅在启动配置声明 a2a.server 时加载，未启用时端点表现为不存在。
  const service = () => kernel.ctx.a2a as A2AService | undefined;

  const executor: A2AExecutor = async ({ text, signal }) => {
    const a2a = service();
    if (!a2a) throw new Error('A2A 服务未启用');
    // 远端任务的工具权限是引擎白名单、A2A 配置与角色白名单三者的交集。
    const tools = allowedTools.filter((name) => a2a.config.allowedTools.includes(name));
    // 不把远端 contextId 当作会话 ID，避免远端向本机已有会话追加消息。
    const chat = await resolveChat(
      kernel,
      {
        agentId: a2a.config.agentId,
        providerId: 'auto',
        request: { messages: [{ role: 'user', content: [{ type: 'text', text }] }] },
      },
      tools,
    );
    if (!chat.ok) throw new Error(typeof chat.error === 'string' ? chat.error : '模型请求无效');
    const result = await runChat(kernel, chat.session, chat.provider, tools, undefined, signal, false);
    return result.message.content.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('');
  };

  app.get('/.well-known/agent.json', (c) => {
    const a2a = service();
    if (!a2a) return c.json({ error: 'A2A 服务未启用' }, 404);
    // Host 已由引擎中间件限制为回环地址，可直接用于拼接对外端点。
    return c.json(a2a.card(new URL('/a2a', `http://${c.req.header('host')}`).href));
  });

  app.post('/a2a', async (c) => {
    const a2a = service();
    if (!a2a) return c.json({ error: 'A2A 服务未启用' }, 404);
    const body = await c.req.json().catch(() => undefined);
    if (body === undefined) return c.json(rpcError(null, RpcErrorCode.ParseError, 'Parse error'));
    return c.json(await a2a.handle(body, executor));
  });

  return app;
}
