import { restoreBackup } from './backup.js';

const [source, destination, kind = 'history', ...extra] = process.argv.slice(2);
if (!source || !destination || extra.length || (kind !== 'history' && kind !== 'memory')) {
  throw new Error('用法：restore <源数据库或备份文件> <新的目标路径> [history|memory]');
}
// 在线导出和离线恢复都通过 SQLite 快照复制已提交的数据，并校验指定类型。
await restoreBackup(source, destination, kind);
console.log('已恢复 SQLite 数据库：' + destination);
