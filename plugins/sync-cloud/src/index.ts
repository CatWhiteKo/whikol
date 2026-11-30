import { Service, type Context, type StorageService, type StoredMessage } from '@whikol/sdk';
import { z } from 'zod';
import { GistBackend } from './gist.js';
import { mergeSnapshots } from './merge.js';
import { S3Backend } from './s3.js';
import type { SyncBackend, SyncConflict, SyncSnapshot } from './types.js';
import { WebDavBackend } from './webdav.js';

const WebDavConfigSchema = z.object({
  type: z.literal('webdav'),
  url: z.string().url(),
  username: z.string().optional(),
  password: z.string().optional(),
}).strict();

const GistConfigSchema = z.object({
  type: z.literal('gist'),
  gistId: z.string().min(1),
  token: z.string().min(1),
  filename: z.string().min(1).optional(),
}).strict();

const S3ConfigSchema = z.object({
  type: z.literal('s3'),
  bucket: z.string().min(1),
  region: z.string().min(1),
  accessKeyId: z.string().min(1),
  secretAccessKey: z.string().min(1),
  sessionToken: z.string().min(1).optional(),
  key: z.string().min(1).optional(),
  endpoint: z.string().url().optional(),
}).strict();

// 判别式联合保证一次只配置一种后端；凭据字段只在内存中传递给对应后端，本插件不做任何持久化。
export const SyncCloudConfigSchema = z.discriminatedUnion('type', [WebDavConfigSchema, GistConfigSchema, S3ConfigSchema]);
export type SyncCloudConfig = z.infer<typeof SyncCloudConfigSchema>;

function createBackend(config: SyncCloudConfig): SyncBackend {
  switch (config.type) {
    case 'webdav':
      return new WebDavBackend(config);
    case 'gist':
      return new GistBackend(config);
    case 's3':
      return new S3Backend(config);
  }
}

export interface SyncResult {
  conflicts: SyncConflict[];
  pulled: boolean;
}

declare module 'cordis' {
  interface Context {
    sync: SyncCloudService;
  }
}

export class SyncCloudService extends Service {
  static readonly inject = ['storage'];
  readonly backend: SyncBackend;

  constructor(ctx: Context, config: SyncCloudConfig) {
    super(ctx, 'sync');
    this.backend = createBackend(SyncCloudConfigSchema.parse(config));
  }

  private get storage(): StorageService {
    // static inject 已确保 ctx.storage 在本服务构造前就绪，这里仅做类型收窄。
    const storage = this.ctx.storage;
    if (!storage) throw new Error('同步插件需要存储服务（storage）');
    return storage;
  }

  private async collectSnapshot(): Promise<SyncSnapshot> {
    const conversations = await this.storage.listConversations({ includeArchived: true });
    const messages: StoredMessage[] = [];
    for (const conversation of conversations) {
      messages.push(...(await this.storage.listMessages(conversation.id)));
    }
    return { conversations, messages };
  }

  /**
   * 拉取远端快照、与本地合并（冲突按 updatedAt 新值优先，默认 last-write-wins），
   * 云端接受合并结果后，将本轮增量写回本地。
   * 返回值中的 conflicts 供上层 UI 提示用户哪些会话被远端覆盖。
   */
  async sync(): Promise<SyncResult> {
    const local = await this.collectSnapshot();
    const remote = await this.backend.pull();
    const { snapshot, conflicts } = mergeSnapshots(local, remote);
    // 云端确认接受该版本后才写入本地，否则版本冲突会把已过期的远端数据留在本机。
    await this.backend.push(snapshot, remote);
    await this.storage.importSyncHistory(snapshot, local);
    return { conflicts, pulled: remote !== undefined };
  }
}

export const syncCloudPlugin = {
  name: 'sync-cloud',
  apply(ctx: Context, config: SyncCloudConfig) {
    ctx.use(SyncCloudService, config);
  },
};

export default syncCloudPlugin;

export * from './types.js';
export { GistBackend, type GistBackendConfig } from './gist.js';
export { mergeSnapshots } from './merge.js';
export { S3Backend, type S3BackendConfig } from './s3.js';
export { WebDavBackend, type WebDavBackendConfig } from './webdav.js';
