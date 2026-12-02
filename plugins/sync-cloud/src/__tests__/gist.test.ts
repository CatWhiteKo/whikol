import { describe, expect, it, vi } from 'vitest';
import { GistBackend } from '../gist.js';
import type { SyncSnapshot } from '../types.js';

function emptySnapshot(): SyncSnapshot {
  return { protocolVersion: 2, deletionEvents: [], conversations: [], messages: [] };
}

describe('GistBackend', () => {
  it('公开、可见性未知或目标文件已变化时均不发送 PATCH', async () => {
    for (const state of [{ public: true, files: {} }, { files: {} },
      { public: false, files: { 'whikol-sync.json': { content: '{}' } } }]) {
      const fetchImpl = vi.fn(async () => Response.json(state));
      const backend = new GistBackend({ gistId: 'g', token: 'test', fetchImpl });
      await expect(backend.push(emptySnapshot())).rejects.toThrow(/Secret|冲突/);
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    }
  });
  it('缺少 gistId 或 token 时构造即抛错', () => {
    expect(() => new GistBackend({ gistId: '', token: 't' })).toThrow('gistId');
    expect(() => new GistBackend({ gistId: 'g', token: '' })).toThrow('访问令牌');
  });

  it('pull 解析默认文件名对应内容，文件不存在时返回 undefined，Gist 不存在时报错', async () => {
    const fetchImpl = vi.fn();
    const backend = new GistBackend({ gistId: 'g1', token: 't1', fetchImpl: fetchImpl as unknown as typeof fetch });

    fetchImpl.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ public: false, files: { 'whikol-sync.json': { content: JSON.stringify(emptySnapshot()) } } }),
    });
    await expect(backend.pull()).resolves.toEqual(emptySnapshot());

    fetchImpl.mockResolvedValueOnce({ ok: true, status: 200, json: async () => ({ public: false, files: {} }) });
    await expect(backend.pull()).resolves.toBeUndefined();

    fetchImpl.mockResolvedValueOnce({ ok: false, status: 404 });
    await expect(backend.pull()).rejects.toThrow('404');
  });

  it('push 以 PATCH 更新指定文件名内容，携带 Bearer 认证头', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: true, status: 200, json: async () => ({ public: false, files: {} }) });
    const backend = new GistBackend({
      gistId: 'g1',
      token: 't1',
      filename: 'custom.json',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    await backend.push(emptySnapshot());

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const [url, init] = fetchImpl.mock.calls[1] as [string, { method?: string; headers?: Record<string, string>; body?: string }];
    expect(url).toBe('https://api.github.com/gists/g1');
    expect(init.method).toBe('PATCH');
    expect(init.headers?.Authorization).toBe('Bearer t1');
    expect(JSON.parse(init.body ?? '{}')).toEqual({ files: { 'custom.json': { content: JSON.stringify(emptySnapshot()) } } });
  });

  it('pull/push 非 2xx 时抛出带状态信息的错误', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 401, statusText: 'Unauthorized' });
    const backend = new GistBackend({ gistId: 'g1', token: 't1', fetchImpl: fetchImpl as unknown as typeof fetch });
    await expect(backend.pull()).rejects.toThrow('Gist 下载失败');
    await expect(backend.push(emptySnapshot())).rejects.toThrow('401');
  });
});

