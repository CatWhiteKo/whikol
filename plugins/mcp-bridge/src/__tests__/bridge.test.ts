import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type { ToolDefinition } from '@whikol/core';
import type { Context, ToolHandler } from '@whikol/sdk';
import { describe, expect, it } from 'vitest';
import { mcpBridgePlugin, type McpServerConfig } from '../index.js';

async function startBridge(server: McpServerConfig) {
  const handlers = new Map<string, ToolHandler>();
  let close: () => Promise<void> = async () => {};
  const ctx = {
    effect: (effect: () => typeof close) => { close = effect(); },
    toolRegistry: {
      register(def: ToolDefinition, handler: ToolHandler) {
        handlers.set(def.name, handler);
        return () => handlers.delete(def.name);
      },
    },
  };
  await mcpBridgePlugin.apply(ctx as unknown as Context, { servers: [server] });
  return { handlers, close };
}

describe('MCP 桥接', () => {
  it('通过 stdio 发现第二页工具，调用并在卸载时撤销注册', async () => {
    const fixture = fileURLToPath(new URL('../../fixtures/stdio.mjs', import.meta.url));
    const bridge = await startBridge({
      transport: 'stdio', command: process.execPath, args: [fixture], id: 'local', allowedTools: ['echo'],
    });
    try {
      expect([...bridge.handlers.keys()]).toEqual(['echo']);
      expect(await bridge.handlers.get('echo')!({ text: '你好' })).toMatchObject({ content: '你好' });
    } finally {
      await bridge.close();
    }
    expect(bridge.handlers.size).toBe(0);
  });

  it('通过 SSE 传递工具返回的错误详情', async () => {
    const server = new Server({ name: 'fixture', version: '1' }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [{ name: 'read_file', inputSchema: { type: 'object' } }],
    }));
    server.setRequestHandler(CallToolRequestSchema, async () => ({
      content: [{ type: 'text', text: '文件不存在' }], isError: true,
    }));
    let transport: SSEServerTransport;
    const http = createServer(async (req, res) => {
      if (req.method === 'GET') {
        transport = new SSEServerTransport('/messages', res);
        await server.connect(transport);
      } else {
        await transport.handlePostMessage(req, res);
      }
    });
    await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve));
    try {
      const addr = http.address();
      if (!addr || typeof addr === 'string') throw new Error('未取得测试端口');
      const bridge = await startBridge({
        transport: 'sse', url: `http://127.0.0.1:${addr.port}/sse`, id: 'http', allowedTools: ['read_file'],
      });
      try {
        expect(await bridge.handlers.get('read_file')!({ path: 'missing.txt' }))
          .toEqual({ content: '文件不存在', isError: true });
      } finally {
        await bridge.close();
      }
    } finally {
      await server.close();
      http.closeAllConnections();
      await new Promise<void>((resolve) => http.close(() => resolve()));
    }
  });
});
