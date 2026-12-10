import { readFile } from 'node:fs/promises';
import { CatalogSchema } from '../packages/engine/dist/marketplace.js';

// PR 与客户端使用同一校验器，审核时即可发现不完整的角色或不合法的工作流。
const file = new URL('../marketplace/catalog.json', import.meta.url);
const catalog = CatalogSchema.parse(JSON.parse(await readFile(file, 'utf8')));
console.log('社区条目通过校验：' + catalog.entries.length);
