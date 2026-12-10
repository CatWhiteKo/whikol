# STACK — 批准使用的技术栈，以及明确禁止的技术

## 核心技术选型

### 语言

| 层次 | 语言 | 版本要求 | 说明 |
|------|------|---------|------|
| **主语言** | TypeScript | 5.5+ | 全栈统一，引擎 + 前端 + CLI |
| **桌面壳** | Rust | 1.90+（stable） | 当前锁定 Tauri 2.12.7 声明最低 Rust 1.90；仅窗口管理和 sidecar |
| **构建脚本** | TypeScript | — | turbo + tsx执行；scripts/、.github/scripts/与测试启动脚本使用.ts，严格类型检查；发行包内Node引擎不依赖tsx |

### 架构核心

| 组件 | 技术 | 版本 | 理由 |
|------|------|------|------|
| **微内核** | Cordis | latest | 事件驱动 + 依赖注入 + 插件生命周期，Koishi 同款架构 |
| **桌面框架** | Tauri | 2.0+ | 轻量（~10MB）、安全沙箱、跨平台、Rust 性能 |
| **前端框架** | React | 19+ | 生态最大、组件库最丰富 |
| **前端构建** | Vite | 6+ | 快速 HMR、原生 ESM |

### 前端

| 组件 | 技术 | 说明 |
|------|------|------|
| **UI 组件库** | shadcn/ui | 基于 Radix UI，可定制性强，不引入重依赖 |
| **样式** | Tailwind CSS 4+ | 原子化 CSS，主题切换友好 |
| **状态管理** | Zustand | 轻量、TypeScript 友好、无 boilerplate |
| **路由** | React Router 7+ | 标准选择 |
| **Markdown 渲染** | react-markdown + remark/rehype | 插件化渲染管线 |
| **代码高亮** | Shiki | 准确、主题丰富、VSCode 同款 |
| **图表渲染** | Mermaid | 官方 JS 库 |
| **国际化** | i18next + react-i18next | 成熟、插件丰富 |
| **图标** | Lucide React | 一致性好、tree-shakable |
| **拖拽** | @dnd-kit | 现代拖拽库，无障碍友好 |

前端已接入React Router 7.18.7（HashRouter适配Tauri静态资源，页面导航只以路由为准）、@dnd-kit/core 6.3.1（画布指针/键盘节点移动）及shadcn/ui的共享Button/Dialog/Tabs源码（Radix实现）。保留组件官方来源及完整MIT授权，桌面打包随资源分发 `licenses/SHADCN-LICENSE.txt`。

### 引擎（Node.js 独立进程）

| 组件 | 技术 | 说明 |
|------|------|------|
| **运行时** | Node.js | 最低 22.16.0；开发与构建使用 24.x（`.nvmrc`） |
| **HTTP 框架** | Hono | 轻量、类型安全、多运行时兼容 |
| **WebSocket** | ws | Node.js 标准 WebSocket 库 |
| **Schema 校验** | Zod | 运行时类型校验 + 类型推导 |
| **Token 计数** | tiktoken 1.0.22 (WASM) + UTF-8保守估算 | 官方映射支持模型精确分词文本；未知/缺失模型按UTF-8字节估算，协议/图像与输出继续预留；2026-12-01用户批准 |
| **日志** | pino | 高性能结构化日志 |

### LLM SDK

| Provider | SDK / 对接方式 | 说明 |
|----------|---------------|------|
| **Claude** | @anthropic-ai/sdk | 官方 SDK |
| **OpenAI** | openai | 官方 SDK |
| **DeepSeek** | openai（改 baseURL） | OpenAI 兼容 API |
| **Gemini** | @google/genai | 官方 SDK |
| **本地模型** | openai（改 baseURL） | 对接 Ollama / LM Studio / vLLM |
| **llama.cpp** | node-llama-cpp 3.22.4 | 内置本地推理（可选）；Windows/Linux/macOS Intel 使用官方 CPU 包，Apple Silicon 使用 Metal 包；运行时禁止源码下载及自动编译 |

### 协议

| 协议 | 实现 | 说明 |
|------|------|------|
| **MCP** | @modelcontextprotocol/sdk | 官方 SDK，stdio + SSE 传输 |
| **A2A** | 自行实现 | 参考 Google A2A 规范，HTTP + JSON |

### 数据存储

| 组件 | 技术 | 说明 |
|------|------|------|
| **关系数据** | Node 内置 `node:sqlite` | `DatabaseSync`、扩展加载与在线备份；不引入独立 SQLite 原生驱动 |
| **ORM / 查询** | Drizzle ORM（`sqlite-proxy`） | 通过代理适配 `DatabaseSync` |
| **向量检索** | sqlite-vec 扩展 | SQLite 向量扩展，无需独立向量数据库 |
| **密钥存储** | Tauri Stronghold | Rust 加密存储，安全性高 |
| **配置文件** | YAML | 人类可读、编辑友好 |

### 工程化

| 组件 | 技术 | 说明 |
|------|------|------|
| **Monorepo** | pnpm workspace + Turborepo | 任务编排、缓存、依赖管理 |
| **代码规范** | ESLint 9 (flat config) + Prettier | 统一代码风格 |
| **类型检查** | tsc --noEmit | 全量类型检查 |
| **测试** | Vitest | 快速、Vite 原生、兼容 Jest API |
| **E2E 测试** | Playwright | 跨平台桌面端自动化测试 |
| **Git Hooks** | simple-git-hooks + lint-staged | 提交前自动检查 |
| **包管理** | pnpm | 快速、严格、磁盘高效 |

Git Hooks使用精确版本simple-git-hooks 2.14.0与lint-staged 17.6.3，开发环境Node24。`pnpm hooks:install` 显式安装受保护的pre-commit；存在自定义hooksPath或已有pre-commit时拒绝覆盖，保留其他hook。依赖安装通过 `pnpm.neverBuiltDependencies` 禁用simple-git-hooks自动写hook；新克隆需执行安装命令。提交仅对暂存TS/TSX运行ESLint、JSON/YAML/Markdown运行Prettier检查，使用 `--fail-on-changes`，不执行 `--fix`/`--write` 或自动提交；`pnpm test:hooks` 使用独立临时仓库验证。

### CI/CD & 发布

| 组件 | 技术 | 说明 |
|------|------|------|
| **CI** | GitHub Actions | 多平台构建矩阵 |
| **桌面打包** | Tauri bundler | .msi (Win) / .dmg (mac) / .deb .AppImage (Linux) |
| **自动更新** | Tauri updater | 增量更新、签名验证 |
| **版本管理** | Changesets 2.31.1 | 适配锁定的 pnpm 9；`@whikol/*` 固定版本组，含私有桌面包 |
| **代码签名** | Apple Developer / Windows Authenticode | 发布包签名 |

---

## 明确禁止的技术

| 禁止项 | 理由 |
|--------|------|
| **Electron** | 已决定使用 Tauri，不混用桌面框架 |
| **Angular / Vue / Svelte** | 已决定使用 React，前端框架统一 |
| **MongoDB / PostgreSQL** | 桌面端不引入重型数据库，使用嵌入式 SQLite |
| **Express.js** | 使用 Hono 替代，更轻量、类型更好 |
| **REST 轮询** | 流式场景统一用 WebSocket / SSE，不用轮询 |
| **Webpack** | 使用 Vite，不引入 Webpack |
| **Jest** | 使用 Vitest 替代（API 兼容但更快） |
| **npm / yarn** | 统一使用 pnpm |
| **Python 后端** | 引擎层纯 TypeScript，不混入 Python |
| **Prisma** | 使用 Drizzle ORM 替代（更轻量、SQL-first） |
| **Redux / MobX** | 使用 Zustand 替代（更简洁） |
| **Styled Components / CSS-in-JS** | 使用 Tailwind CSS（性能更好、一致性强） |
| **自研微内核框架** | 使用 Cordis 库，不重复造轮子 |

---

## 版本锁定策略

- **主要依赖**：锁定大版本，小版本允许自动升级（`^`）
- **Cordis / Tauri**：紧跟最新稳定版
- **LLM SDK**：紧跟最新版以获得新 API 支持
- **Node.js**：最低 22.16.0（在线备份依赖 `node:sqlite.backup`）；`.nvmrc` 与构建 CI 使用 24.x。桌面发行包自带构建时的 Node 及对应许可证。
- **macOS**：桌面最低 13.5，与随包官方 Node 24 的平台要求一致；不以降级运行时或裁剪功能维持旧系统支持。
- **Rust**：根 `rust-toolchain.toml` 选择 stable channel；桌面 `Cargo.toml` 声明最低 1.90，`Cargo.lock` 锁定依赖。stable 通道会随工具链更新，不代表固定某个补丁版本。本机本轮验证使用 Rust 1.100.1。
- **pnpm**：`packageManager` 字段锁定版本

## Node.js 与 Rust 的分工

```
┌─────────────────────────────────────────────────┐
│                   Rust (Tauri)                   │
│  - 窗口管理、原生菜单、系统托盘                     │
│  - Sidecar 进程管理（启动/监控引擎进程）            │
│  - 密钥存储 (Stronghold)                          │
│  - 文件对话框、通知等原生 API                       │
│  - 自动更新                                       │
├─────────────────────────────────────────────────┤
│              TypeScript (Node.js)                 │
│  - Cordis 微内核 + 全部业务插件                     │
│  - LLM Provider 适配                              │
│  - MCP Client + 工具管理                           │
│  - 任务编排和路由                                   │
│  - 对话和记忆管理                                   │
│  - HTTP + WebSocket Server                        │
├─────────────────────────────────────────────────┤
│            TypeScript (React + Vite)              │
│  - 对话 UI                                        │
│  - 设置/插件管理界面                                │
│  - 工作流编排器（可视化）                            │
│  - 主题和国际化                                     │
└─────────────────────────────────────────────────┘
```
