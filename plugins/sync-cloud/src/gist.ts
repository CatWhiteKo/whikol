import type { SyncSnapshot } from './types.js';
import { assertValidSnapshot } from './validate.js';

export interface GistBackendConfig {
  /** 已存在的 Gist ID，调用方负责创建并授权；本后端只读写其中一个文件。 */
  gistId: string;
  /** GitHub 个人访问令牌（需要 gist 权限），由调用方注入，不在此处持久化。 */
  token: string;
  filename?: string;
  fetchImpl?: typeof fetch;
}

export class GistBackend {
  readonly id = 'gist';
  private readonly config: GistBackendConfig;
  private readonly fetchImpl: typeof fetch;
  private readonly filename: string;
  private readonly baselines = new WeakMap<SyncSnapshot, string>();

  constructor(config: GistBackendConfig) {
    if (!/^[a-zA-Z0-9]+$/.test(config.gistId)) throw new Error('Gist 后端需要有效 gistId');
    if (!config.token) throw new Error('Gist 后端缺少访问令牌');
    this.config = config;
    this.filename = config.filename ?? 'whikol-sync.json';
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  private headers(): Record<string, string> {
    return {
      Authorization: `Bearer ${this.config.token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'whikol-sync-cloud',
    };
  }

  private async readFile(): Promise<string | undefined> {
    const response = await this.fetchImpl(`https://api.github.com/gists/${this.config.gistId}`, {
      method: 'GET', redirect: 'error', cache: 'no-store',
      headers: this.headers(),
    });
    if (!response.ok) throw new Error(`Gist 下载失败：${response.status} ${response.statusText}`);
    const body = (await response.json()) as { public?: boolean; truncated?: boolean; files: Record<string, { content?: string; truncated?: boolean } | undefined> };
    if (body.public !== false) throw new Error('仅允许同步到已确认的 Secret Gist');
    if (body.truncated) throw new Error('Gist 文件列表被截断');
    const file = body.files[this.filename];
    if (!file) return undefined;
    if (file.truncated || typeof file.content !== 'string') throw new Error('Gist 文件内容不完整');
    return file.content;
  }

  async pull(): Promise<SyncSnapshot | undefined> {
    const content = await this.readFile();
    if (content === undefined) return undefined;
    const snapshot: unknown = JSON.parse(content);
    assertValidSnapshot(snapshot);
    this.baselines.set(snapshot, content);
    return snapshot;
  }

  async push(snapshot: SyncSnapshot, baseline?: SyncSnapshot): Promise<void> {
    assertValidSnapshot(snapshot);
    const current = await this.readFile();
    // Gist PATCH 没有约定原子版本条件；提交前重新读取可检测已发生的修改。
    if ((baseline && !this.baselines.has(baseline)) || current !== (baseline && this.baselines.get(baseline))) {
      throw new Error('Gist 同步冲突，请重新同步');
    }
    const response = await this.fetchImpl(`https://api.github.com/gists/${this.config.gistId}`, {
      method: 'PATCH', redirect: 'error',
      headers: this.headers(),
      body: JSON.stringify({ files: { [this.filename]: { content: JSON.stringify(snapshot) } } }),
    });
    if (!response.ok) throw new Error(`Gist 上传失败：${response.status} ${response.statusText}`);
  }
}
