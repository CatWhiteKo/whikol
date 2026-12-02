import { restoreConfig } from './config-backups.js';

const [key, snapshot, destination, ...extra] = process.argv.slice(2);
if (!key || !snapshot || !destination || extra.length) {
  throw new Error('用法：restore:config <本机备份密钥文件> <配置快照> <新文件>');
}
await restoreConfig(key, snapshot, destination);
console.log('配置已恢复到 ' + destination);
