# PROGRESS — 当前开发进度

> 实时维护。状态标记：`[ ]` 待办 · `[/]` 进行中 · `[x]` 已完成 · `[!]` 受阻

## 当前阶段

- **阶段**：Phase 4 生产化
- **当前焦点**：[!] 4.1 依赖审计验收受阻。pnpm 有 12 项许可证待处理、8 条安全公告，Cargo 有 25 项许可证待处理、2 条 RustSec 公告。详见 [审计记录](./spec/DEPENDENCY-AUDIT.md)。
- **最近更新**：2026-11-30
- [x] 4.1 桌面更新检查、签名安装与四目标发布清单实现。配置见 `spec/INFRA.md`。
- [ ] 4.1 差分传输与真实安装包跨版本升级。
- [x] 4.1 S3 手动同步。入口为 `pnpm whikol sync`，配置见 `spec/CLI.md`。真实 SQLite 与模拟 S3 已验证签名、并发冲突和事务导入。全仓构建、类型检查、lint 和测试共 84 项通过。真实存储桶待联调。

---

## 里程碑总览

| 阶段                 | 状态    | 说明                                                              |
| ------------------ | ----- | --------------------------------------------------------------- |
| Phase 0: 需求澄清与规格文档 | `[x]` | `/spec/*`、`AGENTS.md`、`PROGRESS.md` 已就绪                         |
| Phase 1: 核心骨架（MVP） | `[x]` | Monorepo + Cordis 内核 + Claude/OpenAI + Tauri + Chat UI + SQLite |
| Phase 2: 核心能力扩展    | `[x]` | DeepSeek/Gemini/本地模型 + MCP + 路由 + 对比视图 + Agent 角色 + i18n        |
| Phase 3: 高级编排与生态   | `[x]` | 多 Agent 协作/辩论/工作流 + RAG 记忆 + CLI + 插件热重载 UI                     |
| Phase 4: 生产化       | `[/]` | 自动更新、多平台签名、云同步、A2A 与安全审计（当前跟进依赖审计结果） |

---

## Phase 1 任务清单

| ID | 任务 | 状态 | 产出 / 备注 |
|----|------|------|------------|
| 1.1 | Monorepo 与工程基建（pnpm + turbo + TS + Vitest） | `[x]` | `pnpm-workspace.yaml`、`turbo.json`、`packages/core` |
| 1.2 | Cordis 微内核与插件生命周期原型 | `[x]` | `packages/engine`、`packages/sdk` |
| 1.3 | 统一消息格式 + Claude/OpenAI Provider 插件 | `[x]` | `packages/core`、`plugins/provider-claude`、`plugins/provider-openai` |
| 1.4 | 引擎 HTTP (Hono) + WS 服务 + SQLite 存储插件 | `[x]` | `plugins/storage-sqlite`（`node:sqlite` + Drizzle）、`packages/engine/src/server.ts` |
| 1.5 | Tauri 2.0 桌面壳 + Sidecar 管理 + Stronghold | `[x]` | `apps/desktop/src-tauri`（Sidecar + Stronghold + 托盘），`cargo check` 通过 |
| 1.6 | React Chat UI（流式渲染 + Markdown + 设置页） | `[x]` | `apps/desktop/src`（侧边栏、流式对话、Shiki、Zustand、设置弹窗） |

---

## Phase 2 任务清单

| ID  | 任务                                              | 状态    | 产出 / 备注                                                                              |
| --- | ----------------------------------------------- | ----- | ------------------------------------------------------------------------------------ |
| 2.1 | DeepSeek / Gemini / 本地模型 Provider 插件            | `[x]` | `plugins/provider-deepseek`、`provider-gemini`、`provider-local`                       |
| 2.2 | MCP 工具桥接（`mcp-bridge` + `tool-registry`）与 UI 卡片 | `[x]` | `plugins/{mcp-bridge,tool-registry,tool-filesystem}`、引擎多轮调用及桌面工具卡片；配置见 `spec/MCP.md` |
| 2.3 | 智能路由器（`router`）                                 | `[x]` | `plugins/router`、HTTP / WS 自动选模和桌面策略选择，配置见 `spec/ROUTER.md`                          |
| 2.4 | 对话增强（模型对比 / 多模态 / Mermaid / i18n）               | `[x]` | 桌面对比、附件、富文本、中英切换及引擎 SQLite 分支                                                        |
| 2.5 | Agent 角色系统 | `[x]` | SQLite 角色 CRUD、预设与导入导出、对话绑定及工具白名单 |

---

## Phase 3 任务

- [x] 3.1 多 Agent 编排器，三个 orchestrator 插件、引擎接口和桌面工作流画布。
- [x] 3.2 长期记忆与 RAG。实现位于 `plugins/memory-vector`、`packages/engine/src/memory-context.ts` 和 `apps/desktop/src/components/memory`。
- [x] 3.3 CLI 客户端与插件热重载 UI。入口位于 `apps/cli`、`packages/engine/src/plugins.ts` 和 `apps/desktop/src/components/plugins`。

## 阻塞项

- 无

---

## 变更记录（精简）

- `2026-11-28`：完成 `/spec` 全套规格文档（含 `PRD.md`）、根目录 `AGENTS.md` 与 `PROGRESS.md`。
- `2026-11-28`：完成 Phase 1.1–1.3（Monorepo 基建、Cordis 微内核与 HTTP/WS 引擎、Claude/OpenAI Provider 插件），全量 `typecheck`/`lint`/`test` 通过。
- `2026-11-28`：完成 Phase 1.4（`storage-sqlite` 插件与引擎会话/消息持久化 API），全量 `typecheck`/`lint`/`test` 通过；因 Node 26 无 `better-sqlite3` 预编译二进制且本机无 VS C++ Build Tools，采用 Node 内置 `node:sqlite` + `drizzle-orm/sqlite-proxy`。
- `2026-11-28`：安装 Rustup 1.29.3 / Cargo 1.100.1 并搭建 `apps/desktop`（Tauri 2.0 壳 + `packages/engine/src/bin.ts` sidecar 入口）；TS/前端构建与单测全部通过，`cargo check` 因缺少 MSVC `link.exe` 标记受阻。
- `2026-11-28`：完成 Phase 1.6（React Chat UI：侧边栏分组、WebSocket 流式对话、Markdown + Shiki 代码高亮、模型切换、深浅主题、设置弹窗），全量 `build`/`typecheck`/`lint`/`test` 通过。
- `2026-11-28`：安装 VS 2022 Build Tools（`VCTools`）并生成 `apps/desktop/src-tauri/icons/icon.ico`，`cargo check` 通过，Phase 1 全部完成。
- `2026-11-28`：完成 Phase 2.1（DeepSeek / Gemini / Local Ollama Provider 插件与单测），全量 10 个包 `build`/`typecheck`/`lint`/`test` 通过。

- `2026-11-28`：2.2 全量构建及 typecheck / lint / test 通过。真实 Claude、DeepSeek 适配器在本地模拟模型响应下均完成官方 filesystem 服务的两轮 read_file 调用。卡片通过 React 渲染测试；真实浏览器交互和在线模型未验收。

- `2026-11-28`：2.3 完成。14 个包的 build、typecheck、lint、test 共 56 项通过。本地 Provider 集成测试覆盖 HTTP 成本优先、WS 图片过滤、命中顺序和手动选模。

- `2026-11-28`：2.4 全量 build / typecheck / lint / test 通过（56/56）。Chrome 使用模拟模型验证四列独立输出、停止与错误隔离、双语切换、附件和富文本。真实引擎配内存 SQLite 验证分支关联与费用计算。

- `2026-11-28`：2.5 与 Phase 2 完成。全量 build / typecheck / lint / test 通过（56/56）。Chrome 连接真实引擎及独立内存数据库验证导入导出、绑定刷新和角色提示词；HTTP / WS 覆盖白名单外工具拒绝执行。

- 2026-11-28：3.1 完成。17 个包的构建、类型检查、lint 和测试共 68 项通过。Chrome 与内存引擎验证画布导入、拖拽和运行。集成测试验证越权工作流在任何模型或工具执行前即被拒绝。

- 2026-11-28：3.2 完成。18 个包共 72 项检查通过。Chrome 连接独立测试库验证搜索、编辑和删除，新会话的 WebSocket 模型请求收到修订值。引擎测试覆盖旧数据导入、删除后不再召回及上下文预算。

- 2026-11-28：3.3 完成。19 个包共 76 项检查通过。CLI 和桌面交替完成四轮对话，SQLite 保存八条消息。活跃 WebSocket 在 Provider 重载期间继续输出。插件管理页经组件渲染和客户端对接真实引擎验证，浏览器页面点击未验收。

- 2026-11-28：4.1 A2A 插件完成。`plugins/a2a-bridge` 提供 Agent Card、`message/send` / `tasks/get` JSON-RPC 与客户端工具 `a2a_send_task`；引擎 `/.well-known/agent.json`、`/a2a` 经 `WHIKOL_TOOLS_CONFIG` 的 `a2a` 段启用，配置见 `spec/MCP.md`。a2a-bridge 6 项、engine 依赖链 72 项、CLI 22 项检查通过。未与第三方 A2A Agent 联调。

- 2026-11-28：4.1 多平台构建与签名 CI 完成。新增 `.github/workflows/release.yml`（tauri-action 矩阵：Windows `.msi`、macOS arm64/x64 `.dmg`、Linux `.deb`/`.AppImage`；签名 secrets 缺省时产出未签名包），`tauri.conf.json` 补全图标与 bundle 元数据，`icons/` 由 `app-icon.svg` 生成。actionlint 与全量 typecheck / lint / test（74/74）、`cargo check` 通过。CI 矩阵语法已验证，真实三平台构建未在本机验收。

- 2026-11-28：4.1 云同步插件 `plugins/sync-cloud` 完成。统一 `SyncBackend` 接口 + `SyncCloudService`（`@whikol/sdk` Service，`inject: ['storage']`）；WebDAV 后端（GET/PUT/MKCOL，Basic 认证，注入 `fetchImpl`）完整实现，Gist 后端（GitHub API `PATCH`/`GET`）完整实现，S3 后端仅配置校验与接口占位，调用即显式抛错并标注 TODO（缺 SigV4 签名），不会伪装成功。冲突解决基于 `Conversation.updatedAt` 字符串比较，默认 last-write-wins（远端更新时覆盖本地并记录冲突供上层提示），消息按 id 去重只追加。所有后端凭据均由调用方在构造时注入，插件自身不落盘、不写日志、不硬编码。新增 5 个测试文件、16 项用例（merge/webdav/gist/s3 单测 + SyncCloudService.sync 集成测试，集成测试用 `vi.stubGlobal('fetch', ...)` 模拟远端）。因根 `package.json` 未声明 `@types/node`，参照 `a2a-bridge`/`memory-vector` 补充 `devDependencies.\"@types/node\": \"^26.6.11\"` 后类型检查通过；`gist.ts`/`webdav.ts` 的 `headers()` 返回类型由 `HeadersInit` 改为 `Record<string, string>`（与实际返回值一致）。`typecheck`、`test`（16/16）、`lint`、`build` 均已在本机实际运行并通过，真实 WebDAV/GitHub Gist 服务端未联调。

