import { describe, expect, it, vi } from 'vitest';
import { WebDavBackend } from '../webdav.js';
import { GistBackend } from '../gist.js';
import { S3Backend } from '../s3.js';
import { assertValidSnapshot } from '../validate.js';
import type { SyncSnapshot } from '../types.js';

describe('同步协议边界', () => {
  it('拒绝旧、未知、缺少删除事件及悬空恢复事件的快照，不自动迁移', () => {
    for (const value of [
      { conversations: [], messages: [] },
      { protocolVersion: 1, conversations: [], messages: [] },
      { protocolVersion: 3, deletionEvents: [], conversations: [], messages: [] },
      { protocolVersion: 2, conversations: [], messages: [] },
      { protocolVersion: 2, deletionEvents: [{ id: 'r', type: 'restore', deleteId: 'absent' }], conversations: [], messages: [] },
    ]) expect(() => assertValidSnapshot(value)).toThrow();
  });

  it.each(['webdav', 'gist', 's3'] as const)('%s读取和上传均拒绝未知协议，上传拒绝时不联网', async backend => {
    const invalid = { protocolVersion: 3, deletionEvents: [], conversations: [], messages: [] };
    const fetchImpl = vi.fn<typeof fetch>(async () => backend === 'gist'
      ? Response.json({ public: false, files: { 'whikol-sync.json': { content: JSON.stringify(invalid) } } })
      : new Response(JSON.stringify(invalid), { headers: { etag: '"1"' } }));
    const target = backend === 'webdav' ? new WebDavBackend({ url: 'https://dav.test/sync.json', fetchImpl })
      : backend === 'gist' ? new GistBackend({ gistId: 'test', token: 'test', fetchImpl })
        : new S3Backend({ bucket: 'test', region: 'us-east-1', accessKeyId: 'test', secretAccessKey: 'test', fetchImpl });
    await expect(target.push(invalid as unknown as SyncSnapshot)).rejects.toThrow('协议版本');
    expect(fetchImpl).not.toHaveBeenCalled();
    await expect(target.pull()).rejects.toThrow('协议版本');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
