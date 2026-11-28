import type { SyncSnapshot } from './types.js';

export interface WebDavBackendConfig {
  /** 指向同步快照文件的完整 WebDAV URL，例如 https://dav.example.com/whikol/sync.json */
  url: string;
  username?: string;
  password?: string;
  /** 测试或自定义运行时注入，默认使用全局 fetch。 */
  fetchImpl?: typeof fetch;
}

export class WebDavBackend {
  readonly id = 'webdav';
  private readonly config: WebDavBackendConfig;
  private readonly fetchImpl: typeof fetch;

  constructor(config: WebDavBackendConfig) {
    if (!config.url) throw new Error('WebDAV 后端缺少同步文件 URL');
    const url = new URL(config.url);
    if (!['https:', 'http:'].includes(url.protocol)) throw new Error('WebDAV 地址必须是 HTTP(S)');
    this.config = config;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  private headers(extra?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = { ...extra };
    if (this.config.username !== undefined) {
      // 凭据只在运行时由调用方注入并用于单次请求头，不落盘、不写入日志。
      const token = Buffer.from(`${this.config.username}:${this.config.password ?? ''}`).toString('base64');
      headers.Authorization = `Basic ${token}`;
    }
    return headers;
  }

  private async ensureCollection(): Promise<void> {
    const target = new URL(this.config.url);
    const parentHref = target.href.slice(0, target.href.lastIndexOf('/') + 1);
    if (parentHref === target.href) return;
    try {
      await this.fetchImpl(parentHref, { method: 'MKCOL', headers: this.headers() });
    } catch {
      // 目录可能已存在，或服务器拒绝/不支持 MKCOL；真正的失败由后续 PUT 的返回状态判断。
    }
  }

  async pull(): Promise<SyncSnapshot | undefined> {
    const response = await this.fetchImpl(this.config.url, { method: 'GET', headers: this.headers() });
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`WebDAV 下载失败：${response.status} ${response.statusText}`);
    const text = await response.text();
    if (!text) return undefined;
    return JSON.parse(text) as SyncSnapshot;
  }

  async push(snapshot: SyncSnapshot): Promise<void> {
    await this.ensureCollection();
    const response = await this.fetchImpl(this.config.url, {
      method: 'PUT',
      headers: this.headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(snapshot),
    });
    if (!response.ok) throw new Error(`WebDAV 上传失败：${response.status} ${response.statusText}`);
  }
}
