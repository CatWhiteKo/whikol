import type { SyncSnapshot } from './types.js';
import { assertValidSnapshot } from './validate.js';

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
  private readonly versions = new WeakMap<SyncSnapshot, string>();

  constructor(config: WebDavBackendConfig) {
    if (!config.url) throw new Error('WebDAV 后端缺少同步文件 URL');
    const url = new URL(config.url);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname.endsWith('/')) {
      throw new Error('WebDAV 需要不含凭据、查询和片段的 HTTPS 文件地址');
    }
    if ((config.username === undefined) !== (config.password === undefined)) throw new Error('WebDAV 用户名和密码需成对填写');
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
      await this.fetchImpl(parentHref, { method: 'MKCOL', redirect: 'error', headers: this.headers() });
    } catch {
      // 目录可能已存在，或服务器拒绝/不支持 MKCOL；真正的失败由后续 PUT 的返回状态判断。
    }
  }

  async pull(): Promise<SyncSnapshot | undefined> {
    const response = await this.fetchImpl(this.config.url, { method: 'GET', redirect: 'error', headers: this.headers() });
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`WebDAV 下载失败：${response.status} ${response.statusText}`);
    const text = await response.text();
    const etag = response.headers.get('etag');
    if (!etag || !/^"[!#-~]*"$/.test(etag)) throw new Error('WebDAV 下载结果缺少强 ETag');
    const snapshot: unknown = JSON.parse(text);
    assertValidSnapshot(snapshot);
    this.versions.set(snapshot, etag);
    return snapshot;
  }

  async push(snapshot: SyncSnapshot, baseline?: SyncSnapshot): Promise<void> {
    assertValidSnapshot(snapshot);
    const etag = baseline && this.versions.get(baseline);
    if (baseline && !etag) throw new Error('WebDAV 上传需要本轮下载的快照');
    const conditions: Record<string, string> = etag ? { 'If-Match': etag } : { 'If-None-Match': '*' };
    await this.ensureCollection();
    const response = await this.fetchImpl(this.config.url, {
      method: 'PUT',
      redirect: 'error', headers: this.headers({ 'Content-Type': 'application/json', ...conditions }),
      body: JSON.stringify(snapshot),
    });
    if (response.status === 409 || response.status === 412) throw new Error('WebDAV 同步冲突，请重新同步');
    if (!response.ok) throw new Error(`WebDAV 上传失败：${response.status} ${response.statusText}`);
  }
}
