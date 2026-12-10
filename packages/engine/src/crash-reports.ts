import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Hono } from 'hono';
import { z } from 'zod';

const modes = z.enum(['off', 'local', 'send']);
type Mode = z.infer<typeof modes>;
const preferences = z.object({ mode: modes, destination: z.string().optional() }).strict();

function destination(value?: string) {
  if (!value) return;
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (!url || url.password || url.search || url.hash ||
    !/^[a-zA-Z0-9]+$/.test(url.username) || !/\/\d+$/.test(url.pathname)) return;
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === '127.0.0.1')) return;
  const endpoint = new URL(url.origin + url.pathname.replace(/\/(\d+)$/, '/api/$1/envelope/'));
  endpoint.searchParams.set('sentry_key', url.username);
  endpoint.searchParams.set('sentry_version', '7');
  return endpoint;
}

export class CrashReports {
  private mode: Mode = 'off';
  private readonly endpoint?: URL;
  private pending?: AbortController;
  constructor(private readonly dir: string, private readonly version: string, dsn?: string) {
    this.endpoint = destination(dsn);
    const config = join(dir, 'consent.json');
    if (!existsSync(config)) return;
    // 损坏的偏好或变更的接收端都需要重新授权。
    try {
      const saved = preferences.parse(JSON.parse(readFileSync(config, 'utf8')));
      this.mode = saved.mode === 'send' && (!this.endpoint || saved.destination !== this.endpoint.href) ? 'local' : saved.mode;
    } catch { this.mode = 'off'; }
  }

  status() { return { mode: this.mode, receiver: this.endpoint?.origin ?? null }; }

  private save(name: string, data: unknown) {
    mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const temporary = join(this.dir, randomUUID() + '.tmp');
    writeFileSync(temporary, JSON.stringify(data), { flag: 'wx', mode: 0o600 });
    renameSync(temporary, join(this.dir, name));
  }

  configure(mode: Mode) {
    if (mode === 'send' && !this.endpoint) throw new Error('未配置接收端');
    this.save('consent.json', { mode, destination: mode === 'send' ? this.endpoint?.href : undefined });
    this.mode = mode;
    this.pending?.abort();
    return this.status();
  }

  async capture(error: unknown) {
    if (this.mode === 'off') return;
    // 忽略异常首行与任意文件名；只允许应用拥有的编译模块名称和数字行列。
    const stack = error instanceof Error && typeof error.stack === 'string' ? error.stack : '';
    const frames = stack.split('\n').slice(1, 25).flatMap(line => {
      const match = /[/\\](bin|server|kernel|chat|plugins|resolve-chat)\.js:(\d{1,7}):(\d{1,7})\)?$/.exec(line);
      return match ? [{ module: match[1], lineno: Number(match[2]), colno: Number(match[3]) }] : [];
    }).slice(0, 8).reverse();
    const report = { release: this.version, contexts: { os: { name: process.platform } }, stacktrace: { frames } };
    this.save('latest.json', report);
    if (this.mode !== 'send' || !this.endpoint) return;
    const event_id = randomUUID().replaceAll('-', '');
    const envelope = [JSON.stringify({ event_id }), '{"type":"event"}', JSON.stringify({ ...report, event_id, platform: 'node', level: 'fatal' })].join('\n');
    const controller = new AbortController();
    this.pending = controller;
    try {
      await fetch(this.endpoint, { method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/x-sentry-envelope' },
        body: envelope, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(2000)]) });
    } finally { if (this.pending === controller) this.pending = undefined; }
  }

  routes(token?: string) {
    const app = new Hono();
    app.get('/', c => c.json(this.status()));
    app.put('/', async c => {
      if (!token || c.req.header('authorization') !== 'Bearer ' + token) return c.json({ error: '需要桌面授权' }, 403);
      const input = z.object({ mode: modes }).strict().safeParse(await c.req.json().catch(() => null));
      if (!input.success || (input.data.mode === 'send' && !this.endpoint)) return c.json({ error: '无效设置' }, 400);
      return c.json(this.configure(input.data.mode));
    });
    return app;
  }
}
