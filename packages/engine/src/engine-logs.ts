import { closeSync, mkdirSync, openSync, readFileSync, readdirSync, unlinkSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { DestinationStream } from 'pino';

const filePattern = /^engine-(\d{13})-[0-9a-f-]{36}\.jsonl$/;
const events = new Set(['starting whikol engine', 'whikol engine listening', 'shutting down whikol engine',
  'provider registered', 'provider unregistered', 'router selection', 'orchestration failed',
  '核心服务启动失败', 'local model discovery unavailable', '引擎启动失败',
  'engine startup failed', 'engine uncaught exception', 'engine unhandled rejection', 'engine stdout failed', 'engine shutdown failed',
  'engine http request failed', 'interrupted tool calls recovered', 'interrupted tool recovery skipped',
  'sqlite history backup failed', 'sqlite memory backup failed', 'config backup failed',
  'startup memory deletion cleanup failed', 'frontend runtime error', 'frontend unhandled rejection']);
const day = 86_400_000;

export class EngineLogs implements DestinationStream {
  private active?: { path: string; fd: number; opened: number; bytes: number };
  private timer: NodeJS.Timeout;

  constructor(private readonly directory: string, private readonly stdout: DestinationStream = process.stdout,
    private readonly maxBytes = 10_000_000, private readonly now = Date.now) {
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    this.prune();
    this.timer = setInterval(() => this.prune(), 60_000);
    this.timer.unref();
  }

  private prune() {
    const cutoff = this.now() - 7 * day;
    const names = readdirSync(this.directory, { withFileTypes: true })
      .filter(item => item.isFile() && filePattern.test(item.name)).map(item => item.name).sort().reverse();
    // 毫秒时间戳可能相同，轮转时优先保留当前写入文件。
    const current = names.findIndex(name => join(this.directory, name) === this.active?.path);
    if (current > 0) names.unshift(...names.splice(current, 1));
    for (const [index, name] of names.entries()) {
      if (index < 5 && Number(name.slice(7, 20)) > cutoff) continue;
      const path = join(this.directory, name);
      if (this.active?.path === path) this.closeFile();
      unlinkSync(path);
    }
  }

  write(raw: string) {
    // 仅输出固定事件和有限的数值字段。未知插件描述、模型名、调用参数和错误文本都不进入日志。
    const input = JSON.parse(raw);
    const line = JSON.stringify({
      time: this.now(), level: typeof input.level === 'number' ? input.level : 30,
      msg: events.has(input.msg) ? input.msg : 'engine event',
      ...(Number.isInteger(input.port) && input.port >= 0 && input.port <= 65535 ? { port: input.port } : {}),
    }) + '\n';
    const size = Buffer.byteLength(line);
    const now = this.now();
    if (!this.active || this.active.bytes + size > this.maxBytes || now - this.active.opened >= day) {
      // 独占创建，即使并发启动或名称碰撞也不能截断旧文件。
      const path = join(this.directory, 'engine-' + now + '-' + randomUUID() + '.jsonl');
      this.closeFile();
      this.active = { path, fd: openSync(path, 'wx', 0o600), opened: now, bytes: 0 };
      this.prune();
    }
    if (this.active) {
      writeSync(this.active.fd, line);
      this.active.bytes += size;
    }
    // 先持久写入再转发，输出管道故障不能抹掉致命错误的本机证据。
    this.stdout.write(line);
  }

  export() {
    this.prune();
    return readdirSync(this.directory, { withFileTypes: true })
      .filter(item => item.isFile() && filePattern.test(item.name))
      .map(item => item.name).sort().map(name => readFileSync(join(this.directory, name), 'utf8')).join('');
  }

  private closeFile() {
    if (this.active) closeSync(this.active.fd);
    this.active = undefined;
  }

  close() { clearInterval(this.timer); this.closeFile(); }
}
