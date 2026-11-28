import { describe, expect, it } from 'vitest';
import { S3Backend } from '../s3.js';

describe('S3Backend', () => {
  it('缺少必要配置时构造即抛错', () => {
    expect(() => new S3Backend({ bucket: '', region: 'r', accessKeyId: 'a', secretAccessKey: 's' })).toThrow('S3 后端缺少必要配置');
  });

  it('pull 与 push 均未实现，调用时显式抛错而不会伪装成功', async () => {
    const backend = new S3Backend({ bucket: 'b', region: 'r', accessKeyId: 'a', secretAccessKey: 's' });
    await expect(backend.pull()).rejects.toThrow('尚未实现');
    await expect(backend.push({ conversations: [], messages: [] })).rejects.toThrow('尚未实现');
  });
});
