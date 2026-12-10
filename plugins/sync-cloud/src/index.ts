import { Service, type Context, type StorageService } from '@whikol/sdk';
import { z } from 'zod';
import { GistBackend } from './gist.js';
import { mergeSnapshots } from './merge.js';
import { S3Backend } from './s3.js';
import type { SyncBackend, SyncConflict, SyncSnapshot } from './types.js';
import { WebDavBackend } from './webdav.js';
import { assertValidSnapshot } from './validate.js';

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
  private pending: Promise<unknown> = Promise.resolve();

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

  private collectSnapshot(): SyncSnapshot {
    // 同步事务同时读取业务记录、删除事件与偏好，避免拼接出跨时刻的本地基线。
    const snapshot = this.storage.exportSyncHistory();
    assertValidSnapshot(snapshot);
    return snapshot;
  }

  /**
   * 拉取远端快照、与本地合并（冲突按 updatedAt 新值优先，默认 last-write-wins），
   * 云端接受合并结果后，将本轮增量写回本地。
   * 返回值中的 conflicts 供上层 UI 提示用户哪些会话被远端覆盖。
   */
  sync(): Promise<SyncResult> {
    // 串行范围包含收集、拉取、提交与本地应用；上一轮失败也不能阻断下一轮重试。
    const operation = this.pending.then(() => this.syncOnce());
    this.pending = operation.catch(() => {});
    return operation;
  }

  private async syncOnce(): Promise<SyncResult> {
    this.collectSnapshot();
    const remote = await this.backend.pull();
    // 拉取等待期间发生的本地删除/撤销须纳入本轮上传，因此拉取后重新取得原子基线。
    const local = this.collectSnapshot();
    const { snapshot, conflicts } = mergeSnapshots(local, remote);
    // 云端确认接受该版本后才写入本地，否则版本冲突会把已过期的远端数据留在本机。
    // Cordis 4 的静态 inject 均为必需依赖；get() 保留无宿主协调器的独立存储运行方式。
    const coordinator = this.ctx.get('historySyncCoordinator');
    const release = coordinator?.begin(snapshot);
    try {
      await this.backend.push(snapshot, remote);
      if (coordinator) coordinator.apply(snapshot, local);
      else await this.storage.importSyncHistory(snapshot, local);
    } finally {
      release?.();
    }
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
