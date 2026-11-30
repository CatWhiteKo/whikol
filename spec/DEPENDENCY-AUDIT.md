# 依赖审计 · 2026-11-30

## 许可证

| 锁文件 | 实测结果 | 复查范围 |
| --- | --- | --- |
| `pnpm-lock.yaml` | 744 个版本，732 项通过，12 项受阻 | 全工作区，含可选平台包和开发工具 |
| `apps/desktop/src-tauri/Cargo.lock` | 25 个 crate 未满足白名单 | 桌面端跨平台依赖 |

- npm 有 5 个版本使用现行白名单外的许可证。`@isaacs/nonrecursive-glob-match@1.1.0`、`graceful-fs@4.2.12` 和 `minimatch@11.0.9` 使用 BlueOak-1.0.0，`argparse@2.0.1` 使用 Python-2.0，`caniuse-lite@1.0.30001828` 使用 CC-BY-4.0。
- npm 有 7 个版本需要核对声明。`khroma@2.1.0` 的注册表元数据缺少许可证字段，发行包内附 MIT 文本。`sqlite-vec@0.1.9` 及其 5 个平台包声明 `MIT OR Apache`，其中 `Apache` 未指定有效 SPDX 标识符。
- Cargo 有 20 个 crate 涉及 Unicode-3.0，3 个涉及 Zlib，另有 Apache-2.0 WITH LLVM-exception、CDLA-Permissive-2.0 各 1 个。

## npm 安全公告

用 2026-11-30 的公开 OSV npm 快照与锁定版本在本机匹配，共命中 8 条不同公告。下表按生产依赖与开发依赖列出。

| 范围 | 锁定依赖 | 公告 |
| --- | --- | --- |
| 生产 | katex 0.16.47 | GHSA-238p-pmpm-9mq7 |
| 生产 | zod 3.25.76 | GHSA-mrhx-c7xc-m3w5 |
| 生产 | @hono/node-server 1.19.19 | GHSA-rmxm-3fg6-px4f |
| 生产 | uuid 9.0.1 | GHSA-w5hq-g745-h8pq |
| 开发 | tinypool 1.1.1 | GHSA-5gmw-xhrv-c9v3、GHSA-85c8-ppgw-ccpr |
| 开发 | @vitest/mocker 3.2.7、vitest 3.2.7 | GHSA-82fw-gwwq-j7x9 |
| 开发 | @vitest/mocker 3.2.7 | GHSA-qxg6-89mg-rqv8 |

## RustSec

| 公告 | 锁定依赖 | 当前约束 |
| --- | --- | --- |
| RUSTSEC-2026-0387 | `crypto-bigint 0.5.5` | 修复版本为 0.7.6，上游约束为 ^0.5 |
| RUSTSEC-2026-0620 | `curve25519-dalek 4.1.3` | 此版本的受影响后端需要 nightly 编译并支持相关 AVX-512 指令 |

两项均经 `tauri-plugin-stronghold 2.4.0` 间接引入。在独立副本执行 `cargo update` 后仍解析为上述版本。
