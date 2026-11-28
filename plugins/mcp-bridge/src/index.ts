import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';
import type { Context } from '@whikol/sdk';

type Connection =
  | { transport: 'stdio'; command: string; args?: string[] }
  | { transport: 'sse'; url: string };

export type McpServerConfig = Connection & {
  id: string;
  enabled?: boolean;
  allowedTools: string[];
};

export interface McpBridgeConfig {
  servers: McpServerConfig[];
}

function makeTransport(config: McpServerConfig) {
  if (config.transport === 'stdio') {
    if (typeof config.command !== 'string' || !config.command.trim()
      || (config.args !== undefined && (!Array.isArray(config.args) || !config.args.every((arg) => typeof arg === 'string')))) {
      throw new Error(`MCP 服务 ${config.id} 的启动命令或参数无效`);
    }
    // SDK 只继承子进程正常启动所需的环境变量，避免传递引擎的模型密钥。
    return new StdioClientTransport({ command: config.command, args: config.args });
  }
  if (config.transport !== 'sse') throw new Error('未知 MCP 传输方式');
  const url = new URL(config.url);
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new Error(`MCP 服务 ${config.id} 需要无内嵌凭据的 HTTP(S) 地址`);
  }
  return new SSEClientTransport(url);
}

async function discover(client: Client, allowed: Set<string>) {
  const definitions = [];
  const cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await client.listTools({ cursor });
    definitions.push(...page.tools.filter((tool) => allowed.has(tool.name)));
    cursor = page.nextCursor;
    // 服务端返回重复游标时继续翻页会让启动永远无法完成。
    if (cursor && cursors.has(cursor)) throw new Error('MCP 服务返回重复工具页游标');
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return definitions;
}

export const mcpBridgePlugin = {
  name: 'mcp-bridge',
  inject: ['toolRegistry'] as const,
  async apply(ctx: Context, config: McpBridgeConfig) {
    const clients: Client[] = [];
    const serverIds = new Set<string>();
    let disposed = false;
    const close = async () => {
      disposed = true;
      await Promise.all(clients.splice(0).map((client) => client.close()));
    };
    // 在等待握手前挂载清理逻辑，便于在插件卸载时终止尚未完成的连接。
    ctx.effect(() => close);
    try {
      for (const server of config.servers) {
        if (!server.id || serverIds.has(server.id)) throw new Error('MCP 服务 ID 为空或重复');
        serverIds.add(server.id);
        if (server.enabled === false) continue;
        if (!Array.isArray(server.allowedTools) || !server.allowedTools.every((name) => typeof name === 'string' && name.length > 0)) {
          throw new Error(`MCP 服务 ${server.id} 缺少有效工具白名单`);
        }
        if (!server.allowedTools.length || disposed) continue;
        const client = new Client({ name: 'whikol-agent', version: '0.1.0' });
        const unregister: Array<() => void> = [];
        // 断开的服务应立即从下轮模型请求消失，避免向模型发布失效工具。
        client.onclose = () => unregister.splice(0).forEach((remove) => remove());
        clients.push(client);
        await client.connect(makeTransport(server));
        const tools = await discover(client, new Set(server.allowedTools));
        if (disposed) return;
        for (const tool of tools) {
          const definition = { name: tool.name, description: tool.description ?? '', inputSchema: tool.inputSchema };
          unregister.push(ctx.toolRegistry.register(definition, async (input) => {
            const result = CallToolResultSchema.parse(await client.callTool({ name: tool.name, arguments: input }));
            // 引擎的工具返回值是字符串；保留非文本内容的类型与字段供界面和模型识别。
            const content = result.content.map((item) => item.type === 'text' ? item.text : JSON.stringify(item)).join('\n');
            return { content: content || (result.structuredContent ? JSON.stringify(result.structuredContent) : ''), isError: result.isError };
          }));
        }
      }
    } catch (error) {
      // 任一工具冲突或握手失败时回收此次加载的全部连接，确保重试不会残留同名工具。
      await close();
      throw error;
    }
  },
};

export default mcpBridgePlugin;
