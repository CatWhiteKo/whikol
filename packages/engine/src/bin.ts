import { configureTools, toolsConfigSchema } from './configure-tools.js';
import { watchConfigBackups, type ConfigSource } from './config-backups.js';
import { ToolPermissions } from './tool-permissions.js';
import { MarketplacePlugins } from './community-plugins.js';
import { configureSync } from './configure-sync.js';
import { configurePlugins, pluginsConfigSchema } from './configure-plugins.js';
import { scheduleDailyBackup, sqliteStoragePlugin } from '@whikol/plugin-storage-sqlite';
import { PluginManager, startupProviderCatalog } from './plugins.js';
import { RouterConfigSchema } from '@whikol/plugin-router';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { MemoryVectorService } from '@whikol/plugin-memory-vector';
import { importChatHistory } from './memories.js';
import { WhikolKernel } from './kernel.js';
import { startEngineServer } from './server.js';
import { createInterface } from 'node:readline';
import { z } from 'zod';
import { EngineLogs } from './engine-logs.js';
import { CrashReports } from './crash-reports.js';

let crashReports: CrashReports | undefined;
let logs: EngineLogs | undefined;
let terminating = false;
type FatalEvent = 'engine startup failed' | 'engine uncaught exception' | 'engine unhandled rejection' | 'engine stdout failed' | 'engine shutdown failed';
async function fatal(error: unknown, event: FatalEvent = 'engine uncaught exception') {
  if (terminating) return;
  terminating = true;
  try {
    // 常规日志只记录固定来源，不依赖崩溃报告授权，也不保存异常文本、路径或凭据。
    logs?.write(JSON.stringify({ level: 60, msg: event }));
    await crashReports?.capture(error);
  }
  finally { console.error('引擎发生致命错误'); process.exit(1); }
}
process.on('uncaughtException', error => void fatal(error));
process.on('unhandledRejection', error => void fatal(error, 'engine unhandled rejection'));

const desktopPipe = process.env.WHIKOL_DESKTOP_PIPE === '1';
if (desktopPipe) {
  process.stdout.on('error', (error: NodeJS.ErrnoException) => {
    // 宿主异常退出时输出管道可能先于 stdin 的 EOF 断开。等待 EOF 回收资源，保留本地日志。
    if (error.code !== 'EPIPE') void fatal(error, 'engine stdout failed');
  });
}

async function main() {
  const permissionToken = process.env.WHIKOL_TOOL_PERMISSION_TOKEN;
  delete process.env.WHIKOL_TOOL_PERMISSION_TOKEN;
  const port = Number(process.env['WHIKOL_ENGINE_PORT'] ?? '19831');
  const dbPath = process.env['WHIKOL_DB_PATH'] ?? join(process.cwd(), '.whikol', 'whikol.db');
  // 在加载配置、数据库和版本信息前建立日志，启动失败也能留下固定事件。
  const engineLogs = dbPath === ':memory:' ? undefined : new EngineLogs(join(dirname(dbPath), 'logs'));
  logs = engineLogs;
  if (dbPath !== ':memory:') {
    const release = process.env.WHIKOL_APP_VERSION ?? JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version;
    crashReports = new CrashReports(join(dirname(dbPath), 'diagnostics'), /^\d+\.\d+\.\d+$/.test(release) ? release : 'unknown', process.env.WHIKOL_SENTRY_DSN);
  }

  const configPath = process.env['WHIKOL_ROUTER_CONFIG'];
  const router = configPath
    ? RouterConfigSchema.parse(JSON.parse(await readFile(configPath, 'utf8')))
    : undefined;
  const active: { permissions?: ToolPermissions } = {};
  const kernel = new WhikolKernel({ router, logOutput: engineLogs, toolPolicy: { allows: name => active.permissions?.allows(name) ?? false } });
  kernel.logger.info({ port, dbPath }, 'starting whikol engine');

  await kernel.loadPlugin('storage', sqliteStoragePlugin, {
    dbPath, onQueryComplete: (startedAt: number) => kernel.performance.record('sqliteQuery', startedAt),
    onBackupError: () => kernel.logger.warn('sqlite history backup failed'),
  }).await();
  // 监听前恢复确定的尾部中断，不能把上次可能已执行的工具静默重跑。
  const recovery = kernel.ctx.storage!.recoverInterruptedToolCalls();
  if (recovery.recoveredConversations) kernel.logger.warn('interrupted tool calls recovered');
  if (recovery.skippedConversations) kernel.logger.warn('interrupted tool recovery skipped');
  await configureSync(kernel, process.env);
  const memoryPath = process.env['WHIKOL_MEMORY_DB_PATH'] ?? (dbPath === ':memory:' ? ':memory:' : join(dirname(dbPath), 'whikol-vec.db'));
  await kernel.loadPlugin('memory-vector', MemoryVectorService, { dbPath: memoryPath }).await();
  await importChatHistory(kernel);
  // 首次历史导入结束后再备份，确保当天的快照包含已经生成的记忆。
  const stopMemoryBackup = scheduleDailyBackup(memoryPath, 'memory', () => kernel.logger.warn('sqlite memory backup failed'));
  const catalog = await startupProviderCatalog(process.env, () => kernel.logger.debug('local model discovery unavailable'));
  await kernel.loadPlugin('plugin-manager', PluginManager, { dbPath, catalog }).await();
  const allowedTools = await configureTools(kernel, process.env['WHIKOL_TOOLS_CONFIG']);
  await kernel.loadPlugin('marketplace-plugins', MarketplacePlugins, { dbPath }).await();
  const pluginsPath = process.env.WHIKOL_PLUGINS_CONFIG;
  await configurePlugins(kernel, pluginsPath);
  const sources: ConfigSource[] = [];
  if (pluginsPath) sources.push({ name: 'plugins', path: pluginsPath, validate: pluginsConfigSchema.parse });
  if (configPath) sources.push({ name: 'router', path: configPath, validate: RouterConfigSchema.parse });
  const toolsPath = process.env.WHIKOL_TOOLS_CONFIG;
  if (toolsPath) sources.push({ name: 'tools', path: toolsPath, validate: toolsConfigSchema.parse });
  const stopConfigBackup = sources.length && dbPath !== ':memory:'
    ? await watchConfigBackups(dirname(dbPath), sources, () => kernel.logger.warn('config backup failed'))
    : undefined;
  const permissions = new ToolPermissions(dbPath, allowedTools);
  active.permissions = permissions;
  const server = await startEngineServer(kernel, { allowedTools, permissions, permissionToken, crashReports, host: '127.0.0.1', port, exportLogs: engineLogs && (() => engineLogs.export()) });
  kernel.logger.info({ port: server.port }, 'whikol engine listening');
  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    kernel.logger.info('shutting down whikol engine');
    await server.close();
    await stopMemoryBackup();
    await stopConfigBackup?.();
    await kernel.dispose();
    permissions.close();
    engineLogs?.close();
    process.exit(0);
  };

  if (desktopPipe) {
    // 宿主按厂商增量轮换凭据；Zod 4 的枚举 record 要求键齐全，因此这里使用稀疏映射。
    const command = z.tuple([z.number().int().positive(), z.partialRecord(z.enum(['claude', 'openai', 'gemini', 'deepseek']), z.string().min(1).max(8192).nullable())]);
    // 宿主关闭 stdin 或异常消失后，边车应自行释放资源。演示模式也监听 EOF，但不接收凭据。
    const pipe = createInterface({ input: process.stdin });
    pipe.once('close', () => void shutdown().catch(error => fatal(error, 'engine shutdown failed')));
    // 父进程独占 stdin；回执仅含状态，不能包含原始请求或 SDK 错误中的敏感参数。
    if (process.env.WHIKOL_DEMO_MODE !== '1') pipe.on('line', line => {
      let id = 0;
      try {
        const [requestId, keys] = command.parse(JSON.parse(line));
        id = requestId;
        for (const [id, key] of Object.entries(keys)) kernel.ctx.pluginManager!.applyCredential(id, key ?? null);
        process.stdout.write('WHIKOL_CREDENTIAL ' + id + ' OK\n');
      } catch {
        process.stdout.write('WHIKOL_CREDENTIAL ' + id + ' ERROR\n');
      }
    });
  }

  process.once('SIGINT', () => void shutdown().catch(error => fatal(error, 'engine shutdown failed')));
  process.once('SIGTERM', () => void shutdown().catch(error => fatal(error, 'engine shutdown failed')));
}

main().catch(error => fatal(error, 'engine startup failed'));
