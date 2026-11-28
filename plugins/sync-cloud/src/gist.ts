import type { SyncSnapshot } from './types.js';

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

  constructor(config: GistBackendConfig) {
    if (!config.gistId) throw new Error('Gist 后端缺少 gistId');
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

  async pull(): Promise<SyncSnapshot | undefined> {
    const response = await this.fetchImpl(`https://api.github.com/gists/${this.config.gistId}`, {
      method: 'GET',
      headers: this.headers(),
    });
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`Gist 下载失败：${response.status} ${response.statusText}`);
    const body = (await response.json()) as { files: Record<string, { content?: string } | undefined> };
    const file = body.files[this.filename];
    if (!file?.content) return undefined;
    return JSON.parse(file.content) as SyncSnapshot;
  }

  async push(snapshot: SyncSnapshot): Promise<void> {
    const response = await this.fetchImpl(`https://api.github.com/gists/${this.config.gistId}`, {
      method: 'PATCH',
      headers: this.headers(),
      body: JSON.stringify({ files: { [this.filename]: { content: JSON.stringify(snapshot) } } }),
    });
    if (!response.ok) throw new Error(`Gist 上传失败：${response.status} ${response.statusText}`);
  }
}
