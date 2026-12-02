import { createHash, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import { z } from 'zod';

export class ToolPermissions {
  private readonly database: DatabaseSync;
  private readonly ceiling: Set<string>;

  constructor(dbPath: string, allowedTools: readonly string[]) {
    this.ceiling = new Set(allowedTools);
    this.database = new DatabaseSync(dbPath);
    this.database.exec('CREATE TABLE IF NOT EXISTS denied_tools (name TEXT PRIMARY KEY)');
  }

  allows = (name: string): boolean => this.ceiling.has(name)
    && !this.database.prepare('SELECT 1 FROM denied_tools WHERE name = ?').get(name);

  routes(token?: string) {
    const app = new Hono();
    app.get('/tools', c => c.json({ tools: [...this.ceiling].sort().map(name => ({ name, allowed: this.allows(name) })) }));
    app.put('/tools/:name', async c => {
      const credentials = c.req.header('authorization') ?? '';
      // 可信桌面窗口通过原生层获取启动令牌；普通聊天或浏览器请求不能靠伪造来源修改授权。
      if (!token || !timingSafeEqual(createHash('sha256').update(credentials).digest(),
        createHash('sha256').update('Bearer ' + token).digest())) return c.json({ error: '需要桌面工具权限凭据' }, 403);
      const name = c.req.param('name');
      if (!this.ceiling.has(name)) return c.json({ error: '工具未列入启动白名单' }, 403);
      const body = z.object({ allowed: z.boolean() }).strict().safeParse(await c.req.json().catch(() => undefined));
      if (!body.success) return c.json({ error: '请提供布尔值 allowed' }, 400);
      const allowed = body.data.allowed;
      this.database.prepare(allowed ? 'DELETE FROM denied_tools WHERE name=?' : 'INSERT OR IGNORE INTO denied_tools(name) VALUES (?)').run(name);
      return c.json({ name, allowed });
    });
    return app;
  }

  close() { this.database.close(); }
}
