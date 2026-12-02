# 依赖审计 · 2026-11-30

## GGUF 合并闭包复检 · 2026-12-02

`node-llama-cpp@3.22.4` 已固定为可选依赖，禁止其安装脚本；pnpm 排除 CUDA/Vulkan 原生可选包，保留平台基础原生包。工作区实际锁文件984包，`pnpm license-checker` 0受阻、退出0；`pnpm audit --audit-level high --json` 各严重度0、退出0。未扩充许可白名单。Windows x64 实际发行暂存原生加载、真实GGUF两轮聊天与退出通过；macOS/Linux 发行原生库仍待目标平台验证。

## GGUF 候选运行时审计 · 2026-12-01

在独立临时目录为 `node-llama-cpp@3.22.4` 执行 `pnpm install --lockfile-only --ignore-scripts`：解析131个锁定包，其中111个版本不在当前工作区锁文件。逐项核对 npm 精确版本的发行物 integrity 与候选锁文件一致，许可证为111个MIT、13个ISC、6个BlueOak-1.0.0、1个`(BSD-2-Clause OR MIT OR Apache-2.0)`；均可采用现有白名单，无新增许可类型。候选在线 `pnpm audit --audit-level high --json` 零公告、退出0。该闭包独立解析，合并进工作区后仍需复核实际锁文件。

已下载官方 `node-llama-cpp@3.22.4` 与 `@node-llama-cpp/win-x64@3.22.4`，SHA512 均与官方精确元数据一致，随包 LICENSE 均为 MIT。主包 postinstall 会尝试获取或编译原生运行时；正式发行需要固定预编译包并控制安装脚本，避免构建或运行期间引入未审计的下载。GPU 原生包的随包第三方许可尚未核验。本次未安装候选依赖、未修改项目锁文件或白名单，实际发行配置待确认。

## TypeScript脚本工具链 · 2026-12-01

用户选择迁移TypeScript+tsx；新增固定开发依赖tsx4.23.15（MIT、Node>=18），仅新增1个锁定包，既有integrity不变。精确版本依据https://registry.npmjs.org/tsx/4.23.15；在线pnpm audit各严重度0、退出0。迁移后的tsx许可证入口实跑879个锁定包、0受阻、退出0。

## 撤回构建依赖修复 · 2026-12-01

最新在线cargo-deny发现sha2 0.11.2已撤回。按tauri-codegen2.7.6的sha2 ^0.11约束，精准更新至未撤回0.11.3，保留另一路0.10.9。[官方精确元数据](https://crates.io/api/v1/crates/sha2/0.11.3)声明MIT OR Apache-2.0、Rust1.88；checksum为820083d430c52864bf834423fc988cbcf61685d6f9d22a765a64e3f6cfe3521c，与锁文件一致。

cargo check --locked退出0（保留已有unused tauri-plugin-process警告）；cargo-deny0.22.2 --locked check advisories licenses退出1，仅原两项RustSec公告，licenses ok，已无yanked错误。未添加忽略项。现有MSI是该构建依赖更新前快照。

## 用户批准与最新复检 · 2026-12-01

用户明确批准LICENSE-REVIEW列明的七类许可证，npm/Cargo白名单已分别更新；下文待确认或许可受阻数量均为批准前历史。Node24完整npm许可证检查878包、0受阻、退出0；cargo-deny0.22.2 --locked check licenses退出0（licenses ok）。本次不添加安全公告忽略项。

RustSec仍独立阻断：[crypto-bigint公告](https://rustsec.org/advisories/RUSTSEC-2026-0387.html)要求>=0.7.6，Stronghold链约束^0.5（最新0.5.5）；[dalek公告](https://rustsec.org/advisories/RUSTSEC-2026-0620.html)要求>=5.1.0，iota-crypto仍约束^4.1.3（最新4.1.3）。当前稳定Stronghold2.4.0/iota_stronghold2.1.0/iota-crypto0.23.2与锁一致，暂无兼容升级路线。dalek该版本受影响AVX-512后端由cfg(nightly)保护，项目固定stable、本机rustc1.100.1，不启用该后端；不能将锁级公告写成当前已证实可利用，也不能宣称整体安全审计通过。

## 在线审计与cross-spawn修复 · 2026-12-01

按规格实跑 `pnpm audit --audit-level high --json`，发现1个critical：[GHSA-ghv9-86vm-4v8m](https://github.com/advisories/GHSA-ghv9-86vm-4v8m)，Windows批处理参数命令注入，影响cross-spawn `>=7.0.0 <7.1.0`。MCP/Gemini生产依赖链与ESLint/Changesets开发链均可引入；此前OSV离线快照0公告不涵盖该在线公告。

已通过精确漏洞范围override只将锁定cross-spawn7.0.6替换为7.1.2（MIT），不覆盖其他主版本，其他包integrity与其传递依赖未变。官方精确版本声明/integrity及父版本范围已核对。修复后在线audit真实退出0，info/low/moderate/high/critical均0；不代表Cargo/RustSec已通过。

必要验证：真实MCP stdio/SSE2/2、Changesets与Git Hooks各1/1、Windows `.cmd` 引号/`&`/环境标记参数往返与换行拒绝通过。CI新增独立在线审计作业，许可证失败不会使在线漏洞检查跳过；Dependabot与Renovate配置schema通过，实际远端PR仍待GitHub环境启用验收。

## 前端栈与WASM分词增量 · 2026-12-01

按规格接入React Router7、@dnd-kit、shadcn/Radix及tiktoken1.0.22，共新增40个锁包，原包无删除且原integrity逐项不变。官方注册表精确版本与发行物integrity均已核对：38包MIT、1包Apache-2.0、1包0BSD（tslib2.9.1）。用户已单独批准npm白名单0BSD，依据与原文哈希见 [LICENSE-REVIEW.md](./LICENSE-REVIEW.md)。shadcn复制源码保留完整MIT授权，打包资源包含 `licenses/SHADCN-LICENSE.txt`。

最新完整在线许可证复检878包仍仅原5包受阻、退出1，没有新增未批准许可证；此前七类许可仍待确认，Cargo白名单未改。OSV Scanner2.7.1使用同一2026-11-30离线公告快照扫描878包，0公告、退出0，不代表最新在线或Rust审计通过。

## Git Hooks增量 · 2026-12-01

新增锁定包 `simple-git-hooks@2.14.0`、`lint-staged@17.6.3`、`string-argv@0.4.0`（MIT）及 `yaml@2.9.1`（ISC），已核对官方注册表精确版本及锁integrity；均在现有白名单内，未扩许可类型，原有包无移除或integrity变化。OSV Scanner 2.7.1使用同一2026-11-30离线快照扫描838包，0公告、退出0；不代表最新在线或Rust审计通过。

版本依据：[simple-git-hooks](https://registry.npmjs.org/simple-git-hooks/2.14.0)、[lint-staged](https://registry.npmjs.org/lint-staged/17.6.3)、[string-argv](https://registry.npmjs.org/string-argv/0.4.0)、[yaml](https://registry.npmjs.org/yaml/2.9.1)。旧七类许可证审批仍未完成。

最新完整在线许可证复检838个锁定包，仍仅5项受阻，退出1：`@isaacs/nonrecursive-glob-match@1.1.0`、`graceful-fs@4.2.12`、`minimatch@11.0.9`（BlueOak-1.0.0），`argparse@2.0.1`（Python-2.0），`caniuse-lite@1.0.30001828`（CC-BY-4.0）。逐项原文与版本依据见 [LICENSE-REVIEW.md](./LICENSE-REVIEW.md)，未变更白名单。

## Changesets 增量 · 2026-12-01

接入Changesets 2.31.1新增83个锁定包，原751包的integrity未变。77包声明MIT、3包ISC、BSD-2-Clause/BSD-3-Clause各1包，均属现有白名单；另1包按精确发行物核对为MIT，不增加许可类型。

`spawndamnit@3.0.1` npm声明为`SEE LICENSE IN LICENSE`，已从官方注册表下载精确发行包、核对SHA512与锁文件一致并读取MIT全文。[发行声明](https://registry.npmjs.org/spawndamnit/3.0.1)、[随包LICENSE](/E:/whikol/node_modules/.pnpm/spawndamnit@3.0.1/node_modules/spawndamnit/LICENSE)。LICENSE SHA256为`AAC99045D4E36AB3B1E2914337620963B56CBAC53DE280C94F29261A22AB5B0F`；发行物integrity为`sha512-MmnduQUuHCoFckZoWnXsTg7JaiLBJrKFj9UI2MbRPGaJeVpsLcVBu6P/IGZovziM/YBsellCmsprgNA+w0CzVg==`。检查器只对该版本、该integrity及原始声明选择现有MIT许可；版本、内容或声明变化均重新审核。

当前完整在线许可证复检834个锁定包，仅原有5包仍受白名单阻止，退出1；新增83包没有新增受阻项。

OSV Scanner 2.7.1使用同一2026-11-30离线公告快照扫描834包，0公告、退出0；不代表最新在线公告或Rust审计通过。原七类许可证仍待用户确认，白名单未扩充。

## 本机源码安全复核 · 2026-12-01

已修复并验证的边界：

| 触发条件 | 修复与证据 |
| --- | --- |
| 集成调用方将引擎绑定外部网卡 | `startEngineServer` 在建立监听前拒绝非 `127.0.0.1`；真实 HTTP/WS 验证非法 Host 与 Origin 拒绝。 |
| 同会话两条生成链交错写入工具协议 | `beginConversationActivity` 拒绝第二条生成；成功、失败均释放，独立会话仍可并发。 |
| 模型流等待期间修改角色工具权限或删除角色 | `runChat` 每次执行工具前重新读取角色白名单；撤权后处理器调用次数为零，未撤权仍可执行。 |
| 等待首个工具期间断开连接 | 保留已完成结果，其余调用明确记录取消并补齐配对后抛取消；持久历史仍可同步和继续生成。 |
| Provider 异常携带正文或认证头 | Hono 全局错误处理仅写固定事件、返回固定 500；回归确认不调用默认 `console.error(err)`，响应与日志不含夹具私密字段。 |
| 完整更新包无长度或分块响应持续增长 | 完整包与差分均限本项目 HTTPS Release；完整包逐块限制 512 MiB、120 秒超时，缓存前及安装时保留插件公钥/版本验签。本机真实 HTTP 响应验证正常、声明超限、分块超限及空包。 |

桌面纯内存核验覆盖危险链接协议、KaTeX 外部资源/HTML 扩展及 Shiki 标签转义，未发现绕过；剪贴板失败改为可见反馈并验证卸载清理。这些结果仅证明所测输入和本机路径，不代表完整渗透测试或正式发布放行。

尚未关闭：下述 RustSec/许可证门槛、真实平台与签名更新验收。文件工具的目录检查与创建不是跨平台目录句柄沙箱；具有父目录重命名权限的本地并发进程可能替换目录，尚未动态验收该竞态，不能宣称可对抗此类本机攻击者。角色不随历史快照同步，本机缺少绑定角色会使同步整批失败，详见 `INFRA.md`。

## 许可证

按用户要求，30 个受阻锁定包的逐项版本、发行包声明及许可证原文链接整理于 [LICENSE-REVIEW.md](./LICENSE-REVIEW.md)。共七类许可证，尚待用户确认；白名单未变更。

2026-12-01 开机启动功能新增锁定 crate 的发布包声明已核对，均可选择现有白名单中的 MIT 或 Apache-2.0，无需新增许可：

| crate | 版本 | 发行包声明 | 本项目可选许可与依据 |
| --- | --- | --- | --- |
| auto-launch | 0.6.0 | MIT | [MIT / 发布源码](https://docs.rs/crate/auto-launch/0.6.0/source/) |
| dirs | 6.0.0 | MIT OR Apache-2.0 | [MIT / 发布声明](https://docs.rs/crate/dirs/6.0.0/source/Cargo.toml) |
| nix | 0.31.4 | MIT | [MIT / 发布声明](https://docs.rs/crate/nix/0.31.4/source/Cargo.toml) |
| objc2-security | 0.3.2 | Zlib OR Apache-2.0 OR MIT | [MIT / 精确发布提交原文](https://raw.githubusercontent.com/madsmtm/objc2/7b1abfd750a2cacaea71d6a56ecfb83cb7de560b/LICENSE.md) |
| objc2-service-management | 0.3.2 | Zlib OR Apache-2.0 OR MIT | [MIT / 精确发布提交原文](https://raw.githubusercontent.com/madsmtm/objc2/7b1abfd750a2cacaea71d6a56ecfb83cb7de560b/LICENSE.md) |
| os_info | 3.15.0 | MIT | [MIT / 发布声明](https://docs.rs/crate/os_info/3.15.0/source/Cargo.toml) |
| smappservice-rs | 0.1.3 | MIT | [MIT / 发布声明](https://docs.rs/crate/smappservice-rs/0.1.3/source/Cargo.toml) |
| tauri-plugin-autostart | 2.7.0 | Apache-2.0 OR MIT | [MIT / 发布源码](https://docs.rs/crate/tauri-plugin-autostart/2.7.0/source/) |

上表两个 objc2 系列包采用 **OR** 表达式，可选择 MIT；不会增加必须接受 Zlib 的项目。此项不替代原有白名单受阻依赖的逐项批准，也不代表 Rust 安全公告检查通过。

| 锁文件 | 实测结果 | 复查范围 |
| --- | --- | --- |
| `pnpm-lock.yaml` | 首次全检 744 个版本，732 项通过，12 项受阻 | 全工作区，含可选平台包和开发工具 |
| `apps/desktop/src-tauri/Cargo.lock` | 25 个 crate 未满足白名单 | 桌面端跨平台依赖 |

- npm 有 5 个版本使用现行白名单外的许可证。`@isaacs/nonrecursive-glob-match@1.1.0`、`graceful-fs@4.2.12` 和 `minimatch@11.0.9` 使用 BlueOak-1.0.0，`argparse@2.0.1` 使用 Python-2.0，`caniuse-lite@1.0.30001828` 使用 CC-BY-4.0。
- 检查器按锁定发行包的 SHA-512 识别以下 7 个版本的 MIT 证据。`khroma@2.1.0` 的注册表元数据缺少许可证字段，发行包内附 MIT 文本。`sqlite-vec@0.1.9` 及其 5 个平台包声明 `MIT OR Apache`，其中 `Apache` 未指定有效 SPDX 标识符。
- Cargo 有 20 个 crate 涉及 Unicode-3.0，3 个涉及 Zlib，另有 Apache-2.0 WITH LLVM-exception、CDLA-Permissive-2.0 各 1 个。

与首次审计相比，锁文件中新增或更换版本的 14 个包均已在本地核对发行包声明，全部为 MIT。2026-11-30 对当前锁文件重新执行完整在线检查，737 项中 732 项通过，5 项因白名单未覆盖仍受阻，退出码为 1。

## npm 安全公告

最新本地结果（2026-12-01）：迁移 Zod 4.6.7、OpenAI SDK 6.49.0、Gemini SDK 1.52.0；锁文件不再包含 Zod 3。Google 认证链升级后不再需要 gaxios 的 uuid 覆盖，已移除该覆盖。OSV Scanner 2.7.1 对 751 包使用同一 2026-11-30 公告快照复扫，退出码 0，无 npm 公告。全仓构建 21/21、类型/lint/测试 82/82 通过；真实凭据管道验证单厂商增量启用、撤销与非法输入拒绝。真实云端验收仍待凭据。

本次许可证在线全检 751 个锁定包，仍恰有前述 5 项白名单外许可证，退出码 1；新增包未增加许可证阻塞。Rust 审计未因本次 npm 修复而关闭。

前一步修复记录（2026-12-01）：全局 KaTeX 固定 0.19.1，gaxios 的 uuid 固定 11.1.1；同一离线快照复扫 735 包，KaTeX 与 uuid 两条公告已消除，仅剩 Zod 3.25.76 / GHSA-mrhx-c7xc-m3w5，退出码仍为 1。全仓检查 82/82 与桌面生产构建通过；公式拒绝外部资源及 HTML 扩展的回归、gaxios CJS multipart 本地 HTTP 请求均通过。

Zod 公告修复版本为 4.6.6+；当前 OpenAI 4.x、Gemini 0.12 引入 Zod 3，需先升级到支持 Zod 4 的 SDK，再迁移应用 Schema；不得直接向旧 SDK 强推 Zod 4。

2026-12-01 复查当前锁文件：OSV Scanner 2.7.1 扫描 737 个包，仍报告下表三条公告，退出码 1。使用本机已有的 2026-11-30 06:33 UTC 公告快照，未作为最新在线审计。桌面直接依赖已为 KaTeX 0.19.1，但 Mermaid、micromark-extension-math、rehype-katex 仍间接引入 0.16.47，不能据直接依赖升级判定该公告消除。

使用 2026-11-30 的 OSV npm 快照复查 734 个锁定版本，剩余 3 条生产依赖公告。Vitest 4.1.12 已移除 Tinypool 依赖，原 4 条开发依赖公告均已排除。引擎和 MCP SDK 均已升级至 @hono/node-server 2.1.11，复查已排除 GHSA-rmxm-3fg6-px4f。

下表为修复前扫描记录：

| 范围 | 锁定依赖 | 公告 |
| --- | --- | --- |
| 生产 | katex 0.16.47 | GHSA-238p-pmpm-9mq7 |
| 生产 | zod 3.25.76 | GHSA-mrhx-c7xc-m3w5 |
| 生产 | uuid 9.0.1 | GHSA-w5hq-g745-h8pq |

## RustSec

| 公告 | 锁定依赖 | 当前约束 |
| --- | --- | --- |
| RUSTSEC-2026-0387 | `crypto-bigint 0.5.5` | 修复版本为 0.7.6，上游约束为 ^0.5 |
| RUSTSEC-2026-0620 | `curve25519-dalek 4.1.3` | 此版本的受影响后端需要 nightly 编译并支持相关 AVX-512 指令 |

两项均经 `tauri-plugin-stronghold 2.4.0` 间接引入。在独立副本执行 `cargo update` 后仍解析为上述版本。
