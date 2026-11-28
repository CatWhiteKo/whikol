import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';

const server = new Server({ name: 'fixture', version: '1' }, { capabilities: { tools: {} } });
// 将获授权工具放到第二页，确保桥接发现分页工具时仍然执行白名单过滤。
server.setRequestHandler(ListToolsRequestSchema, ({ params }) => ({
  tools: [{ name: params?.cursor ? 'echo' : 'hidden', inputSchema: { type: 'object' } }],
  nextCursor: params?.cursor ? undefined : 'page2',
}));
server.setRequestHandler(CallToolRequestSchema, ({ params }) => ({
  content: [{ type: 'text', text: String(params.arguments?.text) }],
}));
await server.connect(new StdioServerTransport());
