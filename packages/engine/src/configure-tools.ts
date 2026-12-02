import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { filesystemPlugin } from '@whikol/plugin-tool-filesystem';
import {
  A2AClientConfigSchema,
  A2AServerConfigSchema,
  A2AService,
  A2A_TOOL_NAME,
  a2aClientPlugin,
} from '@whikol/plugin-a2a-bridge';
import type { WhikolKernel } from './kernel.js';

const serverFields = {
  id: z.string().min(1),
  enabled: z.boolean().optional(),
  allowedTools: z.array(z.string().min(1)),
};
export const toolsConfigSchema = z
  .object({
    marketplace: z.object({ allowedTools: z.array(z.string().regex(/^community_[a-z0-9]+(?:_[a-z0-9]+)*$/)) }).strict().optional(),
    filesystem: z
      .object({
        root: z.string().min(1),
        allowedTools: z.array(z.enum(['read_file', 'write_file'])),
      })
      .strict()
      .optional(),
    servers: z
      .array(
        z.discriminatedUnion('transport', [
          z
            .object({
              ...serverFields,
              transport: z.literal('stdio'),
              command: z.string().min(1),
              args: z.array(z.string()).optional(),
            })
            .strict(),
          z
            .object({ ...serverFields, transport: z.literal('sse'), url: z.string().url() })
            .strict(),
        ]),
      )
      .superRefine((servers, ctx) => {
        // 停用只控制连接，不应隐藏配置中的身份冲突，否则重新启用时才会暴露歧义。
        const ids = new Set<string>();
        for (const [index, server] of servers.entries()) {
          if (ids.has(server.id)) ctx.addIssue({ code: 'custom', path: [index, 'id'], message: 'MCP 服务 ID 重复' });
          ids.add(server.id);
        }
      })
      .optional(),
    // 两个方向均需显式声明才启用；服务端工具权限另受 a2a.server.allowedTools 约束。
    a2a: z
      .object({
        server: A2AServerConfigSchema.optional(),
        client: A2AClientConfigSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export async function configureTools(kernel: WhikolKernel, filename?: string): Promise<string[]> {
  // 配置仅从引擎启动时指定的本机文件读取，避免聊天请求自行扩大权限。
  if (!filename) return [];
  const config = toolsConfigSchema.parse(JSON.parse(await readFile(filename, 'utf8')));
  const allowed = new Set<string>(config.filesystem?.allowedTools);
  for (const name of config.marketplace?.allowedTools ?? []) allowed.add(name);
  if (config.filesystem) {
    await kernel.loadPlugin('tool-filesystem', filesystemPlugin, config.filesystem).await();
  }
  const servers = config.servers?.filter((server) => server.enabled !== false) ?? [];
  if (servers.length) {
    // 未配置启用的 MCP 服务时不加载协议客户端及其传输依赖。
    const { mcpBridgePlugin } = await import('@whikol/plugin-mcp-bridge');
    await kernel.loadPlugin('mcp-bridge', mcpBridgePlugin, { servers }).await();
    for (const server of servers) for (const name of server.allowedTools) allowed.add(name);
  }
  if (config.a2a?.client) {
    await kernel.loadPlugin('a2a-client', a2aClientPlugin, config.a2a.client).await();
    allowed.add(A2A_TOOL_NAME);
  }
  if (config.a2a?.server) {
    await kernel.loadPlugin('a2a-server', A2AService, config.a2a.server).await();
  }
  return [...allowed];
}
