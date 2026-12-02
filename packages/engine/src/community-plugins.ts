import { DatabaseSync } from 'node:sqlite';
import { Service, type Context } from '@whikol/sdk';
import { z } from 'zod';

const field = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/).refine(key => !Object.hasOwn(Object.prototype, key));
const placeholder = /\{\{([a-z][a-z0-9_]*)\}\}/g;
export const templateSchema = z.object({
  type: z.literal('text-template'), fields: z.array(field).min(1).max(16), template: z.string().min(1).max(4096),
}).strict().superRefine(({ fields, template }, ctx) => {
  const used = Array.from(template.matchAll(placeholder), match => match[1]!);
  if (new Set(fields).size !== fields.length || used.length > 64 || /\{\{|\}\}/.test(template.replace(placeholder, ''))
    || fields.some(key => !used.includes(key)) || used.some(key => !fields.includes(key))) {
    ctx.addIssue({ code: 'custom', message: '模板占位符与字段不一致' });
  }
});
export const communityName = (id: string) => 'community_' + id.replaceAll('-', '_');
interface Manifest { id: string; description: string; definition: z.infer<typeof templateSchema> }

export class MarketplacePlugins extends Service {
  static readonly inject = ['toolRegistry'];
  private readonly db: DatabaseSync;
  private readonly active = new Map<string, () => void>();
  constructor(ctx: Context, config: { dbPath: string }) {
    super(ctx, 'marketplacePlugins');
    this.db = new DatabaseSync(config.dbPath);
    this.db.exec('CREATE TABLE IF NOT EXISTS community_plugins (id TEXT PRIMARY KEY, description TEXT NOT NULL, definition TEXT NOT NULL)');
    ctx.effect(() => () => {
      for (const dispose of this.active.values()) dispose();
      this.db.close();
    });
    for (const row of this.db.prepare('SELECT * FROM community_plugins ORDER BY id').all()) {
      const id = String(row.id);
      this.active.set(id, this.register({ id, description: String(row.description), definition: templateSchema.parse(JSON.parse(String(row.definition))) }));
    }
  }
  private register({ id, description, definition }: Manifest) {
    const { fields, template } = definition;
    const schema = z.object(Object.fromEntries(fields.map(key => [key, z.string().max(4096)]))).strict();
    return this.ctx.toolRegistry.register({ name: communityName(id), description, inputSchema: {
      type: 'object', required: fields, additionalProperties: false,
      properties: Object.fromEntries(fields.map(key => [key, { type: 'string', maxLength: 4096 }])),
    } }, async input => {
      const values = schema.parse(input);
      // 只对原始模板替换一次，输入中的占位符按字面保留。
      return { content: template.replace(placeholder, (_, key: string) => values[key]!) };
    });
  }
  list() { return [...this.active.keys()].sort().map(id => ({ id, toolName: communityName(id) })); }
  install(item: Manifest) {
    if (this.active.has(item.id)) return;
    const dispose = this.register(item);
    try {
      this.db.prepare('INSERT INTO community_plugins VALUES (?,?,?)').run(item.id, item.description, JSON.stringify(item.definition));
      this.active.set(item.id, dispose);
    } catch (error) { dispose(); throw error; }
  }
  uninstall(id: string) {
    this.db.prepare('DELETE FROM community_plugins WHERE id=?').run(id);
    this.active.get(id)?.();
    this.active.delete(id);
  }
}
declare module 'cordis' { interface Context { marketplacePlugins?: MarketplacePlugins } }
