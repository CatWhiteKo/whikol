# 许可证逐项确认清单

- 日期：2026-12-01。
- 状态：2026-12-01用户批准全部七类许可证，已分别加入npm/Cargo白名单；0BSD此前单独批准。安全公告例外不在授权范围。
- 依据：当前锁文件与本机缓存的原始发行包声明、许可证原文；本清单不作法律结论。

## 已确认：0BSD（tslib）

- 依赖：`tslib@2.9.1`。本轮落实React Router、@dnd-kit及shadcn/Radix时新增，原锁文件无tslib；0BSD已单独获批加入npm白名单。
- 官方声明：[精确版本元数据](https://registry.npmjs.org/tslib/2.9.1)；原文：[LICENSE.txt](/E:/whikol/node_modules/.pnpm/tslib@2.9.1/node_modules/tslib/LICENSE.txt)、[CopyrightNotice.txt](/E:/whikol/node_modules/.pnpm/tslib@2.9.1/node_modules/tslib/CopyrightNotice.txt)。版权人为Microsoft Corporation，原文允许任意用途使用、复制、修改、分发（有偿或无偿），并包含原样免责条款。
- 供应链核验：官方下载tarball的SHA512与锁一致：`sha512-a4Ux9VKuIMHsOS7ENbEq6hK2ZGYIT27Rtl0E4eD9KqwxhKiQeMZE/9xb3IdYwWaSOyIBQLExhQgXDTYoiCxnWA==`。发行包SHA256 `8092ae46b512c361b086443cc1b6ae94bfe2587b75034663e4b89d24ba40670a`；随包LICENSE.txt SHA256 `210b19e543130388c68654b7497e967119ce17145f66ab7d85688fbd70f08751`，已核对本机原文一致。
- 引入链：`@dnd-kit/accessibility`、`@dnd-kit/core`、`@dnd-kit/utilities`、`aria-hidden`、`react-remove-scroll-bar`、`react-style-singleton`、`use-callback-ref`、`use-sidecar`要求`^2.0.0`；`react-remove-scroll`要求`^2.1.0`。这些均为本轮新引入的前端库，不涉及Node后端替换。
- 状态：2026-12-01用户明确批准将`0BSD`加入npm许可证白名单，已同步检查器与CONSTRAINTS；不修改Cargo白名单，也不把其他七类许可视作已获批准。`tslib@2.8.1`官方同样声明0BSD，不能将其伪作MIT替代。

## Rust：25 个已批准 crate

当前 `apps/desktop/src-tauri/Cargo.lock` 中的 25 个条目均已核对版本。下列链接指向本机 Cargo 缓存中的发行包文件。

### Zlib

| crate | 版本 | 发行包声明 | 声明依据 | 许可证原文 |
| --- | --- | --- | --- | --- |
| adler32 | 1.2.0 | `Zlib` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/adler32-1.2.0/Cargo.toml:22) | [LICENSE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/adler32-1.2.0/LICENSE) |
| foldhash | 0.2.0 | `Zlib` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/foldhash-0.2.0/Cargo.toml:40) | [LICENSE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/foldhash-0.2.0/LICENSE) |
| zlib-rs | 0.6.9 | `Zlib` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/zlib-rs-0.6.9/Cargo.toml:27) | [LICENSE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/zlib-rs-0.6.9/LICENSE) |

### Unicode-3.0

| crate | 版本 | 发行包声明 | 声明依据 | 许可证原文 |
| --- | --- | --- | --- | --- |
| icu_collections | 2.4.0 | `Unicode-3.0` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/icu_collections-2.4.0/Cargo.toml:48) | [LICENSE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/icu_collections-2.4.0/LICENSE) |
| icu_locale_core | 2.4.0 | `Unicode-3.0` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/icu_locale_core-2.4.0/Cargo.toml:49) | [LICENSE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/icu_locale_core-2.4.0/LICENSE) |
| icu_normalizer | 2.4.0 | `Unicode-3.0` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/icu_normalizer-2.4.0/Cargo.toml:49) | [LICENSE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/icu_normalizer-2.4.0/LICENSE) |
| icu_normalizer_data | 2.4.0 | `Unicode-3.0` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/icu_normalizer_data-2.4.0/Cargo.toml:48) | [LICENSE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/icu_normalizer_data-2.4.0/LICENSE) |
| icu_properties | 2.4.0 | `Unicode-3.0` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/icu_properties-2.4.0/Cargo.toml:48) | [LICENSE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/icu_properties-2.4.0/LICENSE) |
| icu_properties_data | 2.4.0 | `Unicode-3.0` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/icu_properties_data-2.4.0/Cargo.toml:48) | [LICENSE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/icu_properties_data-2.4.0/LICENSE) |
| icu_provider | 2.4.0 | `Unicode-3.0` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/icu_provider-2.4.0/Cargo.toml:48) | [LICENSE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/icu_provider-2.4.0/LICENSE) |
| litemap | 0.8.3 | `Unicode-3.0` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/litemap-0.8.3/Cargo.toml:45) | [LICENSE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/litemap-0.8.3/LICENSE) |
| potential_utf | 0.1.6 | `Unicode-3.0` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/potential_utf-0.1.6/Cargo.toml:48) | [LICENSE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/potential_utf-0.1.6/LICENSE) |
| tinystr | 0.8.5 | `Unicode-3.0` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/tinystr-0.8.5/Cargo.toml:44) | [LICENSE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/tinystr-0.8.5/LICENSE) |
| writeable | 0.6.4 | `Unicode-3.0` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/writeable-0.6.4/Cargo.toml:43) | [LICENSE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/writeable-0.6.4/LICENSE) |
| yoke | 0.8.4 | `Unicode-3.0` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/yoke-0.8.4/Cargo.toml:49) | [LICENSE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/yoke-0.8.4/LICENSE) |
| yoke-derive | 0.8.4 | `Unicode-3.0` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/yoke-derive-0.8.4/Cargo.toml:39) | [LICENSE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/yoke-derive-0.8.4/LICENSE) |
| zerofrom | 0.1.8 | `Unicode-3.0` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/zerofrom-0.1.8/Cargo.toml:47) | [LICENSE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/zerofrom-0.1.8/LICENSE) |
| zerofrom-derive | 0.1.8 | `Unicode-3.0` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/zerofrom-derive-0.1.8/Cargo.toml:38) | [LICENSE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/zerofrom-derive-0.1.8/LICENSE) |
| zerotrie | 0.2.5 | `Unicode-3.0` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/zerotrie-0.2.5/Cargo.toml:50) | [LICENSE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/zerotrie-0.2.5/LICENSE) |
| zerovec | 0.11.9 | `Unicode-3.0` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/zerovec-0.11.9/Cargo.toml:50) | [LICENSE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/zerovec-0.11.9/LICENSE) |
| zerovec-derive | 0.11.7 | `Unicode-3.0` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/zerovec-derive-0.11.7/Cargo.toml:39) | [LICENSE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/zerovec-derive-0.11.7/LICENSE) |

### 复合声明：AND Unicode-3.0

| crate | 版本 | 发行包声明 | 声明依据 | 许可证原文 |
| --- | --- | --- | --- | --- |
| unicode-ident | 1.0.27 | `(MIT OR Apache-2.0) AND Unicode-3.0` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/unicode-ident-1.0.27/Cargo.toml:36) | [LICENSE-UNICODE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/unicode-ident-1.0.27/LICENSE-UNICODE) |
| unicode-normalization | 0.1.26 | `(MIT OR Apache-2.0) AND Unicode-3.0` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/unicode-normalization-0.1.26/Cargo.toml:50) | [LICENSE-UNICODE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/unicode-normalization-0.1.26/LICENSE-UNICODE) |

### Apache-2.0 WITH LLVM-exception

| crate | 版本 | 发行包声明 | 声明依据 | 许可证原文 |
| --- | --- | --- | --- | --- |
| target-lexicon | 0.12.16 | `Apache-2.0 WITH LLVM-exception` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/target-lexicon-0.12.16/Cargo.toml:33) | [LICENSE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/target-lexicon-0.12.16/LICENSE) |

### CDLA-Permissive-2.0

| crate | 版本 | 发行包声明 | 声明依据 | 许可证原文 |
| --- | --- | --- | --- | --- |
| webpki-root-certs | 1.0.12 | `CDLA-Permissive-2.0` | [Cargo.toml](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/webpki-root-certs-1.0.12/Cargo.toml:26) | [LICENSE](/C:/Users/Administrator/.cargo/registry/src/index.crates.io-1949cf8c6b5b557f/webpki-root-certs-1.0.12/LICENSE) |

核对说明：

- `target-lexicon` 的 LICENSE 同时包含 Apache 2.0 正文与 LLVM 例外，例外从第 205 行开始。
- `unicode-ident` 与 `unicode-normalization` 的原始声明使用 `AND Unicode-3.0`；完整声明按表保留。
- 其他仅以 `OR` 提供上述许可证且同时提供已允许 MIT/Apache-2.0 分支的 crate，不计入本次 25 项受阻清单。

## npm：5 个受阻发行包

已核对当前锁定版本的注册表声明及本机发行包许可证。SHA-256 对应本机原文文件。

| 包与版本 | 声明 | 官方版本元数据 | 本机许可证原文 | 原文 SHA-256 |
| --- | --- | --- | --- | --- |
| `@isaacs/nonrecursive-glob-match@1.1.0` | `BlueOak-1.0.0` | [版本声明](https://registry.npmjs.org/%40isaacs%2Fnonrecursive-glob-match/1.1.0) | [原文](/E:/whikol/node_modules/.pnpm/@isaacs+nonrecursive-glob-match@1.1.0/node_modules/@isaacs/nonrecursive-glob-match/LICENSE.md) | `8a1af140fdfbf5afd3df27f7e662f989c5b963a300020dfafce42033cae9e004` |
| `graceful-fs@4.2.12` | `BlueOak-1.0.0` | [版本声明](https://registry.npmjs.org/graceful-fs/4.2.12) | [原文](/E:/whikol/node_modules/.pnpm/graceful-fs@4.2.12/node_modules/graceful-fs/LICENSE.md) | `8a1af140fdfbf5afd3df27f7e662f989c5b963a300020dfafce42033cae9e004` |
| `minimatch@11.0.9` | `BlueOak-1.0.0` | [版本声明](https://registry.npmjs.org/minimatch/11.0.9) | [原文](/E:/whikol/node_modules/.pnpm/minimatch@11.0.9/node_modules/minimatch/LICENSE.md) | `2c7c5d22ed5a8ee968c64757710979afcd77438c48b4a265b94e615babd8a901` |
| `argparse@2.0.1` | `Python-2.0` | [版本声明](https://registry.npmjs.org/argparse/2.0.1) | [原文](/E:/whikol/node_modules/.pnpm/argparse@2.0.1/node_modules/argparse/LICENSE) | `de4d1f2d2ad5ad0cfd1657a106476b31cb5db5ef9d1ff842b237c0c81f0c8a23` |
| `caniuse-lite@1.0.30001828` | `CC-BY-4.0` | [版本声明](https://registry.npmjs.org/caniuse-lite/1.0.30001828) | [原文](/E:/whikol/node_modules/.pnpm/caniuse-lite@1.0.30001828/node_modules/caniuse-lite/LICENSE) | `fd3a263fe19ed8faa9068b43abaebafc02c77897b0c6fc09abc04bb592e5f16e` |

## 确认范围

共七类许可证（npm 三类、Rust 四类），涉及上述 30 个锁定包。此前口头更正为八类有误，以本表七类为准。2026-12-01用户批准全部七类，已分别更新npm与Cargo白名单。
