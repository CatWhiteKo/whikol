import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { filesystemPlugin } from '@whikol/plugin-tool-filesystem';
import { mcpBridgePlugin } from '@whikol/plugin-mcp-bridge';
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
const configSchema = z
  .object({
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
  const config = configSchema.parse(JSON.parse(await readFile(filename, 'utf8')));
  const allowed = new Set<string>(config.filesystem?.allowedTools);
  if (config.filesystem) {
    await kernel.loadPlugin('tool-filesystem', filesystemPlugin, config.filesystem).await();
  }
  const servers = config.servers?.filter((server) => server.enabled !== false) ?? [];
  if (servers.length) {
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
