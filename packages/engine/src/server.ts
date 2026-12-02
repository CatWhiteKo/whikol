import { serve, type ServerType } from '@hono/node-server';
import { orchestrationRoutes } from './orchestrations.js';
import { marketplaceRoutes } from './marketplace.js';
import { pluginRoutes, providerConfigRoutes } from './plugins.js';
import { agentRoutes, conversationTools } from './agents.js';
import { z } from 'zod';
import { ConversationRestoreConflict, MessageProtocolConflict } from '@whikol/sdk';
import { ConversationBusy } from './conversation-activity.js';
import { MemoryRestoreConflict } from '@whikol/plugin-memory-vector';
import { ConversationUndo, ConversationUndoUnavailable } from './conversation-undo.js';
import { PreferencesSchema, type PreferenceVersions } from '@whikol/core';
import { resolveChat } from './resolve-chat.js';
import { runChat } from './chat.js';
import { memoryRoutes } from './memories.js';
import { a2aRoutes } from './a2a.js';
import { cors } from 'hono/cors';
import { bodyLimit } from 'hono/body-limit';
import { Hono } from 'hono';

import { randomUUID } from 'node:crypto';
import { WebSocketServer, type WebSocket } from 'ws';
import type { WhikolKernel } from './kernel.js';
import type { ToolPermissions } from './tool-permissions.js';
import type { CrashReports } from './crash-reports.js';

export interface EngineServerOptions {
  crashReports?: CrashReports;
  exportLogs?: () => string;
  host?: string;
  port?: number;
  allowedTools?: readonly string[];
  permissions?: ToolPermissions;
  permissionToken?: string;
}

export interface EngineServer {
  app: Hono;
  port: number;
  close(): Promise<void>;
}

export async function startEngineServer(
  kernel: WhikolKernel,
  options: EngineServerOptions = {},
): Promise<EngineServer> {
  const host = options.host ?? '127.0.0.1';
  // Host/Origin 校验不等于传输鉴权；禁止集成调用方把拥有本机权限的接口暴露到外部网卡。
  if (host !== '127.0.0.1') throw new Error('引擎只允许监听 127.0.0.1');
  const port = options.port ?? 19831;
  const app = new Hono();
  app.onError(() => {
    // Provider 异常可能携带响应正文和认证头，禁止走 Hono 默认 console.error(err)。
    kernel.logger.error('engine http request failed');
    return new Response(JSON.stringify({ error: '引擎处理请求失败，请重试或查看本机日志' }), {
      status: 500, headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    });
  });
  const conversationUndo = new ConversationUndo();

  const allowlist = [...(options.allowedTools ?? [])];
  const origins = new Set([
    'tauri://localhost',
    'http://tauri.localhost',
    'https://tauri.localhost',
    'http://localhost:1420',
    'http://127.0.0.1:1420',
  ]);
  // 同时检查目标主机与来源，避免外部网页借本机引擎使用已授权工具。
  const trusted = (authority?: string, origin?: string) =>
    /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(authority ?? '') &&
    (!origin || origins.has(origin));
  app.use('*', async (c, next) => {
    if (!trusted(c.req.header('host'), c.req.header('origin')))
      return c.json({ error: '请求来源未授权' }, 403);
    await next();
  });
  app.use('*', cors({ origin: (origin) => (origins.has(origin) ? origin : undefined) }));
  app.route('/orchestrations', orchestrationRoutes(kernel, allowlist));
  app.route('/marketplace', marketplaceRoutes(fetch, kernel.ctx.marketplacePlugins));
  app.route('/plugins', pluginRoutes(kernel.ctx));
  app.route('/providers', providerConfigRoutes(kernel.ctx));
  app.route('/agents', agentRoutes(kernel));
  const preferenceValues = (versions: PreferenceVersions) => Object.fromEntries(
    Object.entries(versions).map(([key, record]) => [key, record.value]),
  );
  app.get('/preferences', c => {
    const storage = kernel.ctx.storage;
    if (!storage?.getPreferences) return c.json({ error: '偏好存储不可用' }, 503);
    return c.json({ preferences: preferenceValues(storage.getPreferences()) });
  });
  app.patch('/preferences', async c => {
    const storage = kernel.ctx.storage;
    if (!storage?.patchPreferences || !storage.getPreferences) return c.json({ error: '偏好存储不可用' }, 503);
    const patch = PreferencesSchema.safeParse(await c.req.json().catch(() => undefined));
    if (!patch.success || !Object.keys(patch.data).length) return c.json({ error: '请提供有效的主题或语言' }, 400);
    storage.patchPreferences(patch.data);
    return c.json({ preferences: preferenceValues(storage.getPreferences()) });
  });
  if (options.permissions) app.route('/permissions', options.permissions.routes(options.permissionToken));
  if (options.crashReports) app.route('/diagnostics/crash', options.crashReports.routes(options.permissionToken));
  app.route('/memories', memoryRoutes(kernel));
  app.route('/', a2aRoutes(kernel, allowlist));
  let syncing = false;
  app.post('/sync', async (c) => {
    // 只接受本地客户端的显式动作。浏览器来源与 Fetch Metadata 均不属于 CLI。
    if (c.req.header('origin') !== undefined || c.req.header('sec-fetch-site') !== undefined ||
        c.req.header('x-whikol-action') !== 'sync') return c.json({ error: '请使用本机 whikol sync' }, 403);
    const service = kernel.ctx.sync;
    if (!service) return c.json({ error: '请在引擎启动环境中配置 WHIKOL_SYNC_BACKEND=s3' }, 503);
    if (syncing) return c.json({ error: '同步正在进行中' }, 409);
    syncing = true;
    try {
      return c.json(await service.sync());
    } catch (error) {
      if (error instanceof ConversationBusy || error instanceof MessageProtocolConflict) return c.json({ error: error.message }, 409);
      throw error;
    } finally {
      syncing = false;
    }
  });
  app.get('/tools', async (c) =>
    c.json({
      tools: kernel.ctx.toolRegistry.list(
        await conversationTools(kernel, allowlist, c.req.query('conversationId')),
      ),
    }),
  );
  app.post('/tools/call', async (c) => {
    const body = await c.req.json().catch(() => null);
    if (
      typeof body?.name !== 'string' ||
      !body.arguments ||
      typeof body.arguments !== 'object' ||
      Array.isArray(body.arguments)
    ) {
      return c.json({ error: '需要工具名和对象类型的参数' }, 400);
    }
    const visible = await conversationTools(kernel, allowlist, body.conversationId);
    if (!visible.includes(body.name)) return c.json({ error: '工具未获授权' }, 403);
    try {
      const result = await kernel.ctx.toolRegistry.execute(
        { id: randomUUID(), name: body.name, input: body.arguments },
        visible,
      );
      return result.isError
        ? c.json({ error: result.content }, 422)
        : c.json({ result: result.content });
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : String(error) }, 422);
    }
  });

  app.get('/health', (c) => {
    return c.json({
      status: 'ok',
      providers: kernel.ctx.providerManager.list().length,
      storage: Boolean(kernel.ctx.storage),
    });
  });

  app.get('/router/stats', (c) => c.json(kernel.ctx.router.stats()));
  app.get('/diagnostics/performance', (c) => c.json(kernel.performance.snapshot()));
  app.get('/diagnostics/logs', c => {
    if (!options.exportLogs) return c.json({ error: '引擎未启用文件日志' }, 404);
    return c.body(options.exportLogs(), 200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
  });
  app.post('/diagnostics/frontend-events', bodyLimit({
    maxSize: 1024, onError: c => c.json({ error: '前端事件请求格式无效' }, 400),
  }), async c => {
    const parsed = z.object({ kind: z.enum(['runtime-error', 'unhandled-rejection']) }).strict()
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: '前端事件请求格式无效' }, 400);
    // 前端异常正文可能包含用户输入或密钥；服务端只接受固定分类，不接收任何原始诊断字段。
    kernel.logger.error(parsed.data.kind === 'runtime-error' ? 'frontend runtime error' : 'frontend unhandled rejection');
    return c.body(null, 202);
  });

  app.get('/providers', (c) => {
    return c.json({
      providers: kernel.ctx.providerManager.list(),
    });
  });

  app.get('/conversations', async (c) => {
    const storage = kernel.ctx.storage;
    if (!storage) return c.json({ error: 'Storage service unavailable' }, 503);
    const includeArchived = c.req.query('includeArchived') === 'true';
    const conversations = await storage.listConversations({ includeArchived, query: c.req.query('q') });
    return c.json({ conversations });
  });

  app.post('/conversations', async (c) => {
    const storage = kernel.ctx.storage;
    if (!storage) return c.json({ error: 'Storage service unavailable' }, 503);
    const parsed = z
      .object({
        title: z.string().optional(),
        modelId: z.string().optional(),
        agentId: z.string().min(1).nullish(),
      })
      .safeParse(
        await c.req
          .text()
          .then((text) => (text ? JSON.parse(text) : {}))
          .catch(() => null),
      );
    if (!parsed.success) return c.json({ error: '无效的会话参数' }, 400);
    const { agentId, ...fields } = parsed.data;
    if (agentId && !(await storage.getAgent(agentId))) return c.json({ error: '角色不存在' }, 404);
    const conversation = await storage.createConversation({
      ...fields,
      agentId: agentId ?? undefined,
    });
    return c.json({ conversation }, 201);
  });

  app.patch('/conversations/:id', async (c) => {
    const storage = kernel.ctx.storage;
    if (!storage) return c.json({ error: 'Storage service unavailable' }, 503);
    const parsed = z
      .object({
        title: z.string().optional(),
        modelId: z.string().optional(),
        agentId: z.string().min(1).nullable().optional(),
        pinned: z.boolean().optional(),
        archived: z.boolean().optional(),
      })
      .safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: '无效的会话参数' }, 400);
    if (parsed.data.agentId && !(await storage.getAgent(parsed.data.agentId)))
      return c.json({ error: '角色不存在' }, 404);
    const updated = await storage.updateConversation(c.req.param('id'), parsed.data);
    if (!updated) return c.json({ error: 'Conversation not found' }, 404);
    return c.json({ conversation: updated });
  });

  app.delete('/conversations/:id', async (c) => {
    const storage = kernel.ctx.storage;
    if (!storage) return c.json({ error: 'Storage service unavailable' }, 503);
    let undoToken;
    try { undoToken = await conversationUndo.remove(storage, kernel.ctx.memoryVector, c.req.param('id'), kernel); }
    catch (error) {
      if (error instanceof ConversationBusy) return c.json({ error: error.message }, 409);
      throw error;
    }
    if (!undoToken) return c.json({ error: 'Conversation not found' }, 404);
    return c.json({ deleted: true, undoToken });
  });

  app.delete('/conversations/:id/messages/:messageId', async (c) => {
    const storage = kernel.ctx.storage;
    if (!storage) return c.json({ error: 'Storage service unavailable' }, 503);
    try {
      const messages = await conversationUndo.removeMessage(storage, kernel.ctx.memoryVector, c.req.param('id'), c.req.param('messageId'), kernel);
      if (!messages) return c.json({ error: 'Message not found' }, 404);
      return c.json({ deleted: true, messages });
    } catch (error) {
      if (error instanceof ConversationBusy || error instanceof MessageProtocolConflict) return c.json({ error: error.message }, 409);
      throw error;
    }
  });

  app.post('/conversations/undo', async (c) => {
    const storage = kernel.ctx.storage;
    if (!storage) return c.json({ error: 'Storage service unavailable' }, 503);
    const input = z.object({ token: z.string().uuid() }).strict().safeParse(await c.req.json().catch(() => null));
    if (!input.success) return c.json({ error: '无效撤销令牌' }, 400);
    try {
      const conversation = await conversationUndo.restore(storage, kernel.ctx.memoryVector, input.data.token, kernel);
      return c.json({ conversation });
    } catch (error) {
      if (error instanceof ConversationUndoUnavailable) return c.json({ error: '撤销已失效' }, 404);
      if (error instanceof ConversationBusy) return c.json({ error: error.message }, 409);
      if (error instanceof ConversationRestoreConflict || error instanceof MemoryRestoreConflict) {
        return c.json({ error: '恢复与当前数据冲突，未覆盖任何记录' }, 409);
      }
      throw error;
    }
  });

  app.get('/conversations/:id/messages', async (c) => {
    const storage = kernel.ctx.storage;
    if (!storage) return c.json({ error: 'Storage service unavailable' }, 503);
    const conv = await storage.getConversation(c.req.param('id'));
    if (!conv) return c.json({ error: 'Conversation not found' }, 404);
    const messages = await storage.listMessages(conv.id);
    return c.json({ messages });
  });

  app.post('/chat', async (c) => {
    const body = await c.req.json();
    const selected = await resolveChat(kernel, body ?? {}, allowlist);
    if (!selected.ok) return c.json({ error: selected.error }, selected.status);
    const { session, provider, route } = selected;
    try {
      const result = await runChat(kernel, session, provider, allowlist);
      return c.json({ ...result, route });
    } catch (error) {
      if (error instanceof ConversationBusy) return c.json({ error: error.message }, 409);
      throw error;
    }
  });

  const server: ServerType = await new Promise((resolve) => {
    const srv = serve({ fetch: app.fetch, hostname: host, port }, () => {
      resolve(srv);
    });
  });

  const address = server.address();
  const boundPort = typeof address === 'object' && address ? address.port : port;

  const wss = new WebSocketServer({
    server: server as never,
    path: '/ws',
    verifyClient: ({ req }: { req: { headers: { host?: string; origin?: string } } }) =>
      trusted(req.headers.host, req.headers.origin),
  });
  wss.on('connection', (ws: WebSocket) => {
    // 每个对比列各有连接，关闭其中一列应同时终止它的上游模型流。
    const controller = new AbortController();
    ws.once('close', () => controller.abort());
    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type: string;
          providerId?: string;
          strategy?: unknown;
          regenerateFrom?: string;
          editFrom?: unknown;
          agentId?: string;
          conversationId?: string;
          request?: unknown;
        };

        if (msg.type !== 'chat') {
          ws.send(JSON.stringify({ type: 'error', error: 'Unsupported message type' }));
          return;
        }

        const selected = await resolveChat(kernel, msg, allowlist);
        if (!selected.ok) {
          ws.send(JSON.stringify({ type: 'error', error: selected.error }));
          return;
        }
        const { session, provider, route } = selected;

        if (route) ws.send(JSON.stringify({ type: 'route', ...route }));
        const result = await runChat(
          kernel,
          session,
          provider,
          allowlist,
          (chunk) => {
            ws.send(JSON.stringify({ type: 'chunk', sessionId: session.id, chunk }));
          },
          controller.signal,
        );
        ws.send(JSON.stringify({ type: 'complete', ...result }));
      } catch (error) {
        if (controller.signal.aborted) return;
        ws.send(
          JSON.stringify({
            type: 'error',
            error: error instanceof Error ? error.message : String(error),
          }),
        );
      }
    });
  });

  return {
    app,
    port: boundPort,
    async close() {
      // 停止接入新连接，再释放仍打开的聊天连接；否则 wss.close 会一直等待客户端。
      const wsClosed = new Promise<void>((resolve) => wss.close(() => resolve()));
      const httpClosed = new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
      for (const socket of wss.clients) socket.terminate();
      await Promise.all([wsClosed, httpClosed]);
    },
  };
}
