import type { SyncSnapshot } from './types.js';

export interface S3BackendConfig {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  key?: string;
  endpoint?: string;
  fetchImpl?: typeof fetch;
}

/**
 * S3 后端目前只完成配置校验与接口占位。
 * TODO: 实现 AWS Signature V4 请求签名后，再启用真实的 pull()/push()；
 * 在此之前调用会显式抛出，不会伪装成功写入云端。
 */
export class S3Backend {
  readonly id = 's3';

  constructor(private readonly config: S3BackendConfig) {
    if (!config.bucket || !config.region || !config.accessKeyId || !config.secretAccessKey) {
      throw new Error('S3 后端缺少必要配置（bucket/region/accessKeyId/secretAccessKey）');
    }
  }

  async pull(): Promise<SyncSnapshot | undefined> {
    throw new Error('S3 后端尚未实现（缺少 SigV4 签名），仅完成接口占位，见 TODO');
  }

  async push(_snapshot: SyncSnapshot): Promise<void> {
    throw new Error('S3 后端尚未实现（缺少 SigV4 签名），仅完成接口占位，见 TODO');
  }
}
