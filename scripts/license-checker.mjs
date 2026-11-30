import { readFile } from 'node:fs/promises';
import { load } from 'js-yaml';
import licenseIds from 'spdx-license-ids' with { type: 'json' };

// 白名单来自 spec/CONSTRAINTS.md；带例外条款或“及以后版本”的表达式需要单独审核。
const allowed = new Set(['MIT', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', 'ISC', 'MPL-2.0', 'CC0-1.0', 'Unlicense']);

const knownIds = new Set(licenseIds);

function permitted(expression) {
  const tokens = expression.match(/[A-Za-z0-9.:-]+|[^\s]/g) ?? [];
  let position = 0;
  function invalid() {
    throw new Error(`未识别 SPDX 声明：${expression}`);
  }
  function term() {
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
  function conjunction() {
    let value = term();
    while (tokens[position] === 'AND') {
      position++;
      const next = term();
      value = value && next;
    }
    return value;
  }
  function alternatives() {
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

async function check([id, entry]) {
  const split = id.lastIndexOf('@');
  const name = id.slice(0, split);
  const version = id.slice(split + 1);
  // 逐一核对锁定版本和发布完整性，避免误读 latest 或漏查本机未安装的平台二进制包。
  if (split < 1 || !entry.resolution?.integrity || entry.resolution.tarball) throw new Error('未识别的包来源');
  const url = new URL(`https://registry.npmjs.org/${encodeURIComponent(name)}/${encodeURIComponent(version)}`);
  const response = await fetch(url, { signal: AbortSignal.timeout(15000), redirect: 'error' });
  if (!response.ok) throw new Error(`npm 元数据 HTTP ${response.status}`);
  const metadata = await response.json();
  if (metadata.name !== name || metadata.version !== version || metadata.dist?.integrity !== entry.resolution.integrity) {
    throw new Error('发布元数据与锁文件不符');
  }
  const expression = typeof metadata.license === 'string' ? metadata.license : metadata.license?.type;
  if (!expression) throw new Error('缺少 npm 许可证声明，需核对发行包许可证文件');
  if (!permitted(expression)) throw new Error(`白名单未覆盖：${expression}`);
}

const lock = load(await readFile(new URL('../pnpm-lock.yaml', import.meta.url), 'utf8'));
if (lock.lockfileVersion !== '9.0' || !Object.keys(lock.packages ?? {}).length) throw new Error('无法识别 pnpm 锁文件');
const packages = Object.entries(lock.packages);
const failures = [];
// 控制并发，保留所有问题后一次输出，方便定位实际需要替换或审核的依赖。
for (let i = 0; i < packages.length; i += 12) {
  const batch = packages.slice(i, i + 12);
  const results = await Promise.allSettled(batch.map(check));
  results.forEach((result, index) => {
    if (result.status === 'rejected') failures.push(`${batch[index][0]} — ${result.reason.message}`);
  });
}
console.log(`检查 ${packages.length} 个锁定包，${failures.length} 项受阻。`);
for (const issue of failures) console.error(issue);
if (failures.length) process.exitCode = 1;
