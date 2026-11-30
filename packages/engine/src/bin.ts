import { configureTools } from './configure-tools.js';
import { configureSync } from './configure-sync.js';
import { sqliteStoragePlugin } from '@whikol/plugin-storage-sqlite';
import { PluginManager, providerCatalog } from './plugins.js';
import { RouterConfigSchema } from '@whikol/plugin-router';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { MemoryVectorService } from '@whikol/plugin-memory-vector';
import { importChatHistory } from './memories.js';
import { WhikolKernel } from './kernel.js';
import { startEngineServer } from './server.js';

async function main() {
  const port = Number(process.env['WHIKOL_ENGINE_PORT'] ?? '19831');
  const dbPath = process.env['WHIKOL_DB_PATH'] ?? join(process.cwd(), '.whikol', 'whikol.db');

  const configPath = process.env['WHIKOL_ROUTER_CONFIG'];
  const router = configPath
    ? RouterConfigSchema.parse(JSON.parse(await readFile(configPath, 'utf8')))
    : undefined;
  const kernel = new WhikolKernel({ router });
  kernel.logger.info({ port, dbPath }, 'starting whikol engine');

  await kernel.loadPlugin('storage', sqliteStoragePlugin, { dbPath }).await();
  await configureSync(kernel, process.env);
  const memoryPath = process.env['WHIKOL_MEMORY_DB_PATH'] ?? (dbPath === ':memory:' ? ':memory:' : join(dirname(dbPath), 'whikol-vec.db'));
  await kernel.loadPlugin('memory-vector', MemoryVectorService, { dbPath: memoryPath }).await();
  await importChatHistory(kernel);
  await kernel.loadPlugin('plugin-manager', PluginManager, { dbPath, catalog: providerCatalog(process.env) }).await();
  const allowedTools = await configureTools(kernel, process.env['WHIKOL_TOOLS_CONFIG']);
  const server = await startEngineServer(kernel, { allowedTools, host: '127.0.0.1', port });
  kernel.logger.info({ port: server.port }, 'whikol engine listening');

  const shutdown = async () => {
    kernel.logger.info('shutting down whikol engine');
    await server.close();
    await kernel.dispose();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((error) => {
  console.error('Fatal engine error:', error);
  process.exit(1);
});
