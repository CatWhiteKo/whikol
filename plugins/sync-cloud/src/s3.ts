import { createHash, createHmac } from 'node:crypto';
import { MessageSchema } from '@whikol/core';
import { z } from 'zod';
import type { SyncBackend, SyncSnapshot } from './types.js';

export interface S3BackendConfig {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  key?: string;
  endpoint?: string;
  fetchImpl?: typeof fetch;
}

function encodeSegment(segment: string): string {
  // AWS 的编码只保留 RFC 3986 非保留字符，且要求百分号转义使用大写十六进制。
  return encodeURIComponent(segment).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
}

function objectUrl(config: S3BackendConfig): URL {
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(config.region)) throw new Error('S3 region 无效');
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(config.bucket)) throw new Error('S3 bucket 无效');
  const suffix = config.region.startsWith('cn-') ? 'amazonaws.com.cn' : 'amazonaws.com';
  const url = new URL(config.endpoint ?? `https://s3.${config.region}.${suffix}`);
  if (url.protocol !== 'https:' || url.username || url.password || /[?#]/.test(url.href)) {
    throw new Error('S3 endpoint 必须是无凭据、查询参数和片段的 HTTPS 地址');
  }
  const key = config.key ?? 'whikol-sync.json';
  const segments = key.split('/');
  // URL 标准会折叠独立的点路径段，导致签名和写入对象偏离调用方指定的键。
  if (!key || segments.some((part) => part === '.' || part === '..')) throw new Error('S3 对象键无效');
  const prefix = url.pathname.replace(/\/$/, '').split('/').map((s) => encodeSegment(decodeURIComponent(s))).join('/');
  url.pathname = [prefix, config.bucket, ...segments.map(encodeSegment)].join('/');
  return url;
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function hmac(key: string | Buffer, value: string): Buffer {
  return createHmac('sha256', key).update(value).digest();
}

const idSchema = z.string().min(1);
const timestampSchema = z.string().refine((value) => Number.isFinite(Date.parse(value)));
const snapshotSchema = z.object({
  conversations: z.array(z.object({
    id: idSchema, title: z.string(), agentId: idSchema.optional(), modelId: idSchema.optional(),
    createdAt: timestampSchema, updatedAt: timestampSchema, archived: z.boolean(), pinned: z.boolean(),
  })),
  messages: z.array(MessageSchema.extend({
    id: idSchema, conversationId: idSchema, createdAt: timestampSchema, parentId: idSchema.optional(),
  })),
});

function assertValidSnapshot(value: unknown): asserts value is SyncSnapshot {
  const result = snapshotSchema.safeParse(value);
  if (!result.success) throw new Error('S3 同步快照字段无效');
  const { conversations, messages } = result.data;
  const conversationIds = new Set(conversations.map((item) => item.id));
  const byId = new Map(messages.map((item) => [item.id, item]));
  if (conversationIds.size !== conversations.length || byId.size !== messages.length) {
    throw new Error('S3 同步快照包含重复 ID');
  }
  const checked = new Set<string>();
  for (const message of messages) {
    if (!conversationIds.has(message.conversationId)) throw new Error('S3 消息缺少所属会话');
    // 分支允许父消息排在子消息之后；沿索引检查整条链，并复用已经确认无环的链。
    const chain = new Set<string>();
    let current = message;
    while (!checked.has(current.id)) {
      if (chain.has(current.id)) throw new Error('S3 消息父链存在环');
      chain.add(current.id);
      if (!current.parentId) break;
      const parent = byId.get(current.parentId);
      // 重新生成的回复引用原会话中的消息，原会话也可能已被用户删除。
      if (!parent) break;
      current = parent;
    }
    for (const id of chain) checked.add(id);
  }
}

export class S3Backend implements SyncBackend {
  readonly id = 's3';
  private readonly url: URL;
  private readonly fetchImpl: typeof fetch;
  // 同一实例允许并行同步；ETag 必须属于发起本次合并的快照。
  private readonly versions = new WeakMap<SyncSnapshot, string>();

  constructor(private readonly config: S3BackendConfig) {
    if (!config.bucket || !config.region || !config.accessKeyId || !config.secretAccessKey) {
      throw new Error('S3 后端缺少必要配置（bucket/region/accessKeyId/secretAccessKey）');
    }
    this.url = objectUrl(config);
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  private request(method: 'GET' | 'PUT', extra: Record<string, string>, body?: string): Promise<Response> {
    const timestamp = new Date().toISOString().replace(/[:-]|\.\d{3}/g, '');
    const date = timestamp.slice(0, 8);
    const hash = sha256(body ?? '');
    const headers: Record<string, string> = {
      ...extra, host: this.url.host, 'x-amz-content-sha256': hash, 'x-amz-date': timestamp,
    };
    if (this.config.sessionToken) headers['x-amz-security-token'] = this.config.sessionToken;

    // 签名覆盖条件头及正文摘要，保证服务端验证的请求与本轮同步意图一致。
    const keys = Object.keys(headers).sort();
    const signed = keys.join(';');
    const canonicalHeaders = keys.map((key) => `${key}:${headers[key]!.trim().replace(/\s+/g, ' ')}\n`).join('');
    const request = [method, this.url.pathname, '', canonicalHeaders, signed, hash].join('\n');
    const scope = `${date}/${this.config.region}/s3/aws4_request`;
    const toSign = ['AWS4-HMAC-SHA256', timestamp, scope, sha256(request)].join('\n');
    const dateKey = hmac('AWS4' + this.config.secretAccessKey, date);
    const serviceKey = hmac(hmac(dateKey, this.config.region), 's3');
    const signature = hmac(hmac(serviceKey, 'aws4_request'), toSign).toString('hex');
    headers.authorization = `AWS4-HMAC-SHA256 Credential=${this.config.accessKeyId}/${scope}, SignedHeaders=${signed}, Signature=${signature}`;
    // 签名与临时令牌绑定原始主机，重定向需由调用方更新 endpoint。
    return this.fetchImpl(this.url.href, { method, headers, body, redirect: 'error' });
  }

  async pull(): Promise<SyncSnapshot | undefined> {
    const response = await this.request('GET', {});
    if (response.status === 404) return undefined;
    if (!response.ok) throw new Error(`S3 下载失败：HTTP ${response.status}`);
    const etag = response.headers.get('etag');
    if (!etag || !/^"[!#-~]*"$/.test(etag)) throw new Error('S3 下载结果缺少有效的强 ETag');
    const snapshot: unknown = await response.json();
    assertValidSnapshot(snapshot);
    this.versions.set(snapshot, etag);
    return snapshot;
  }

  async push(snapshot: SyncSnapshot, baseline?: SyncSnapshot): Promise<void> {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (baseline === undefined) {
      headers['if-none-match'] = '*';
    } else {
      const etag = this.versions.get(baseline);
      if (!etag) throw new Error('S3 上传需要本轮下载的快照作为基线');
      headers['if-match'] = etag;
    }
    const response = await this.request('PUT', headers, JSON.stringify(snapshot));
    if (response.status === 409 || response.status === 412) {
      throw new Error(`S3 同步冲突：HTTP ${response.status}，请重新拉取并合并`);
    }
    if (!response.ok) throw new Error(`S3 上传失败：HTTP ${response.status}`);
  }
}
