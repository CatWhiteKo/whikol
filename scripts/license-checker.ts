import { readFile } from 'node:fs/promises';
import { URL } from 'node:url';
import process from 'node:process';
import console from 'node:console';
import { load } from 'js-yaml';
import licenseIds from 'spdx-license-ids/index.json' with { type: 'json' };

// 审计入口固定由批准的 Node 运行，使用内置 Fetch 与超时信号，不引入另一套 HTTP 依赖。
/* global fetch, AbortSignal */

// 白名单来自 spec/CONSTRAINTS.md；带例外条款或“及以后版本”的表达式需要单独审核。
const allowed = new Set(['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', 'MPL-2.0', 'CC0-1.0', 'Unlicense', '0BSD', 'BlueOak-1.0.0', 'Python-2.0', 'CC-BY-4.0']);

const knownIds = new Set(licenseIds);

// 这些 SHA-512 对应逐一解包核对过的 npm 发行物。换包、换版本或声明变化均须重新审核。
// khroma 的 package/license 包含 MIT 全文，其 SHA-256 记在 spec/DEPENDENCY-AUDIT.md。
// sqlite-vec 各包的 package.json 明示可选 MIT，当前发布选用该分支。
// spawndamnit 的声明指向随包 LICENSE，已校验发行包完整性并核对 MIT 全文。
const reviewedMIT = new Map(Object.entries({
  'spawndamnit@3.0.1': 'MmnduQUuHCoFckZoWnXsTg7JaiLBJrKFj9UI2MbRPGaJeVpsLcVBu6P/IGZovziM/YBsellCmsprgNA+w0CzVg==',
  'khroma@2.1.0': 'Ls993zuzfayK269Svk9hzpeGUKob/sIgZzyHYdjQoAdQetRKpOLj+k/QQQ/6Qi0Yz65mlROrfd+Ev+1+7dz9Kw==',
  'sqlite-vec@0.1.9': 'L7XJWRIBNvR9O5+vh1FQ+IGkh/3D2AzVksW5gdtk28m78Hy8skFD0pqReKH1Yp0/BUKRGcffgKvyO/EON5JXpA==',
  'sqlite-vec-darwin-arm64@0.1.9': 'jSsZpE42OfBkGL/ItyJTVCUwl6o6Ka3U5rc4j+UBDIQzC1ulSSKMEhQLthsOnF/MdAf1MuAkYhkdKmmcjaIZQg==',
  'sqlite-vec-darwin-x64@0.1.9': 'KDlVyqQT7pnOhU1ymB9gs7dMbSoVmKHitT+k1/xkjarcX8bBqPxWrGlK/R+C5WmWkfvWwyq5FfXfiBYCBs6PlA==',
  'sqlite-vec-linux-arm64@0.1.9': '5wXVJ9c9kR4CHm/wVqXb/R+XUHTdpZ4nWbPHlS+gc9qQFVHs92Km4bPnCKX4rtcPMzvNis+SIzMJR1SCEwpuUw==',
  'sqlite-vec-linux-x64@0.1.9': 'w3tCH8xK2finW8fQJ/m8uqKodXUZ9KAuAar2UIhz4BHILfpE0WM/MTGCRfa7RjYbrYim5Luk3guvMOGI7T7JQA==',
  'sqlite-vec-windows-x64@0.1.9': 'y3gEIyy/17bq2QFPQOWLE68TYWcRZkBQVA2XLrTPHNTOp55xJi/BBBmOm40tVMDMjtP+Elpk6UBUXdaq+46b0Q==',
}));

function permitted(expression: string) {
  const tokens = expression.match(/[A-Za-z0-9.:-]+|[^\s]/g) ?? [];
  let position = 0;
  function invalid(): never {
    throw new Error(`未识别 SPDX 声明：${expression}`);
  }
  function term(): boolean {
    const id = tokens[position++];
    if (id === '(') {
      const value = alternatives();
      if (tokens[position++] !== ')') invalid();
      return value;
    }
    if (!knownIds.has(id) && !/^LicenseRef-[A-Za-z0-9.-]+$/.test(id ?? '')) invalid();
    let value = allowed.has(id);
    if (tokens[position] === '+') {
      position++;
      value = false;
    }
    if (tokens[position] === 'WITH') {
      position++;
      if (!/^[A-Za-z0-9.-]+$/.test(tokens[position++] ?? '')) invalid();
      value = false;
    }
    return value;
  }
  // AND 优先于 OR；即便前一分支已满足，也须解析剩余分支，避免非法输入被短路放行。
  function conjunction(): boolean {
    let value = term();
    while (tokens[position] === 'AND') {
      position++;
      const next = term();
      value = value && next;
    }
    return value;
  }
  function alternatives(): boolean {
    let value = conjunction();
    while (tokens[position] === 'OR') {
      position++;
      const next = conjunction();
      value = value || next;
    }
    return value;
  }
  const accepted = alternatives();
  if (position !== tokens.length) invalid();
  return accepted;
}

interface LockEntry { resolution?: { integrity?: string; tarball?: string } }
interface Lockfile { lockfileVersion: string; packages: Record<string, LockEntry> }
interface RegistryMetadata { name: string; version: string; dist?: { integrity?: string }; license?: string | { type?: string } }
async function check([id, entry]: [string, LockEntry]) {
  const split = id.lastIndexOf('@');
  const name = id.slice(0, split);
  const version = id.slice(split + 1);
  // 逐一核对锁定版本和发布完整性，避免误读 latest 或漏查本机未安装的平台二进制包。
  if (split < 1 || !entry.resolution?.integrity || entry.resolution.tarball) throw new Error('未识别的包来源');
  const url = new URL(`https://registry.npmjs.org/${encodeURIComponent(name)}/${encodeURIComponent(version)}`);
  const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: 'error' });
  if (!response.ok) throw new Error(`npm 元数据 HTTP ${response.status}`);
  const metadata = await response.json() as RegistryMetadata;
  if (metadata.name !== name || metadata.version !== version || metadata.dist?.integrity !== entry.resolution.integrity) {
    throw new Error('发布元数据与锁文件不符');
  }
  let expression = typeof metadata.license === 'string' ? metadata.license : metadata.license?.type;
  const reviewedDigest = reviewedMIT.get(id);
  if (reviewedDigest && entry.resolution.integrity === `sha512-${reviewedDigest}`
      && (name === 'khroma' ? metadata.license == null
        : name === 'spawndamnit' ? expression === 'SEE LICENSE IN LICENSE' : expression === 'MIT OR Apache')) {
    expression = 'MIT';
  }
  if (!expression) throw new Error('缺少 npm 许可证声明，需核对发行包许可证文件');
  if (!permitted(expression)) throw new Error(`白名单未覆盖：${expression}`);
}

const lock = load(await readFile(new URL('../pnpm-lock.yaml', import.meta.url), 'utf8')) as Lockfile;
if (lock.lockfileVersion !== '9.0' || !Object.keys(lock.packages ?? {}).length) throw new Error('无法识别 pnpm 锁文件');
const packages = Object.entries(lock.packages);
const failures: string[] = [];
// 控制并发，保留所有问题后一次输出，方便定位实际需要替换或审核的依赖。
for (let i = 0; i < packages.length; i += 12) {
  const batch = packages.slice(i, i + 12);
  const results = await Promise.allSettled(batch.map(check));
  results.forEach((result, index) => {
    if (result.status === 'rejected') failures.push(`${batch[index][0]} — ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`);
  });
}
console.log(`检查 ${packages.length} 个锁定包，${failures.length} 项受阻。`);
for (const issue of failures) console.error(issue);
if (failures.length) process.exitCode = 1;
