import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// 客户端会用编译时公钥验签，发布端必须用同一把公钥逐个验证下载包。
const [artifact, signaturePath] = process.argv.slice(2);
const publicKey = process.env.WHIKOL_UPDATER_PUBLIC_KEY?.trim();
if (!artifact || !signaturePath || !publicKey) {
  throw new Error('需要更新包路径、签名路径和 WHIKOL_UPDATER_PUBLIC_KEY');
}

// Tauri 将 Minisign 文本整体编码为 Base64。验证副本放入临时目录，保留发布用的原始 .sig。
const directory = mkdtempSync(join(tmpdir(), 'whikol-verify-'));
const signature = join(directory, 'update.minisig');
const key = join(directory, 'public.key');
writeFileSync(key, Buffer.from(publicKey, 'base64'));
const signedText = Buffer.from(readFileSync(signaturePath, 'utf8').trim(), 'base64');
writeFileSync(signature, signedText);

const result = spawnSync('minisign', ['-V', '-p', key, '-m', artifact, '-x', signature], { stdio: 'inherit' });
if (result.error) throw result.error;
if (result.status !== 0) throw new Error('更新包未通过客户端公钥验证');
// 客户端要求签名携带版本，发布草稿也必须拒绝用有效旧包搭配新标签。
const trusted = signedText.toString('utf8').split(/\r?\n/).find(line => line.startsWith('trusted comment: '));
const version = trusted?.slice('trusted comment: '.length).split('\t').find(field => field.startsWith('version:'));
if (!version || 'v' + version.slice('version:'.length) !== process.env.GITHUB_REF_NAME) {
  throw new Error('更新包签名版本与发布标签不一致');
}
