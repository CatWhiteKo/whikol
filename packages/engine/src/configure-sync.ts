import type { WhikolKernel } from './kernel.js';

export async function configureSync(kernel: WhikolKernel, env: NodeJS.ProcessEnv): Promise<void> {
  if (!env.WHIKOL_SYNC_BACKEND) return;
  function required(name: string): string {
    const value = env[name];
    if (!value?.trim()) throw new Error(`启用同步需要环境变量 ${name}`);
    return value;
  }
  // 配置由启动进程提供，绕开插件目录的持久化配置及浏览器 API。
  const { SyncCloudService } = await import('@whikol/plugin-sync-cloud');
  if (env.WHIKOL_SYNC_BACKEND === 'webdav') {
    await kernel.loadPlugin('sync-cloud', SyncCloudService, {
      type: 'webdav' as const, url: required('WHIKOL_SYNC_WEBDAV_URL'),
      username: env.WHIKOL_SYNC_WEBDAV_USERNAME, password: env.WHIKOL_SYNC_WEBDAV_PASSWORD,
    }).await();
    return;
  }
  if (env.WHIKOL_SYNC_BACKEND === 'gist') {
    await kernel.loadPlugin('sync-cloud', SyncCloudService, {
      type: 'gist' as const, gistId: required('WHIKOL_SYNC_GIST_ID'), token: required('WHIKOL_SYNC_GIST_TOKEN'),
      filename: env.WHIKOL_SYNC_GIST_FILENAME,
    }).await();
    return;
  }
  if (env.WHIKOL_SYNC_BACKEND !== 's3') throw new Error('WHIKOL_SYNC_BACKEND 仅支持 s3、webdav 或 gist');
  await kernel.loadPlugin('sync-cloud', SyncCloudService, {
    type: 's3' as const,
    bucket: required('WHIKOL_SYNC_S3_BUCKET'),
    region: required('AWS_REGION'),
    accessKeyId: required('AWS_ACCESS_KEY_ID'),
    secretAccessKey: required('AWS_SECRET_ACCESS_KEY'),
    sessionToken: env.AWS_SESSION_TOKEN,
    key: env.WHIKOL_SYNC_S3_KEY,
    endpoint: env.WHIKOL_SYNC_S3_ENDPOINT,
  }).await();
}
