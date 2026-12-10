# AGENTS.md — Whikol Agent 协作与工程约束

## 项目概述

**Whikol Agent** 是基于 **Cordis 微内核架构** 的跨平台多 Agent 编排桌面应用（Tauri 2.0 + Node.js 独立引擎 + React 19 + TypeScript），支持接入 Claude、OpenAI、DeepSeek、Gemini 及本地模型，并通过 MCP / A2A 协议扩展工具与多 Agent 协作。

---

## 强制性工作规范（所有 Agent 必须遵守）

### 1. 实时更新进度文档（MANDATORY）
- 项目根目录的 [PROGRESS.md](./PROGRESS.md) 为唯一实时进度看板。
- **开始任务前**：将对应任务状态更新为 `[/] 进行中` 并写明当前焦点。
- **完成或受阻时**：立即将状态更新为 `[x] 已完成` 或 `[!] 受阻`，记录关键产出路径或阻塞原因，再向用户汇报。
- 涉及架构、功能范围或技术栈变更时，同步更新 [spec/SPEC.md](./spec/SPEC.md) 及对应原子规格文档。

### 2. 精简表达，严禁堆砌无用文字（MANDATORY）
- **文档与进度记录**：只写结论、路径、状态、约束和可验证事实；禁止空话、套话、重复背景介绍、过度修辞或流水账。
- **代码注释**：仅解释“为什么（why）”，不复述“做什么（what）”。
- **对话回复**：直接给出结果、改动文件与验证命令输出；条目化表达，避免冗余铺垫。

---

## 规格文档索引

开发前必须先查阅相关规格，禁止凭猜测做技术假设：

| 文档 | 内容 |
|------|------|
| [spec/SPEC.md](./spec/SPEC.md) | 活的规格总账、决策日志、实现状态 |
| [spec/PRD.md](./spec/PRD.md) | 分阶段构建计划与可测试验收标准 |
| [spec/PURPOSE.md](./spec/PURPOSE.md) | 项目目标与非目标边界 |
| [spec/FEATURES.md](./spec/FEATURES.md) | P0–P3 功能清单与明确排除项 |
| [spec/STACK.md](./spec/STACK.md) | 批准的技术栈与明确禁止的技术 |
| [spec/UI.md](./spec/UI.md) | 桌面端 UI 布局、主题、快捷键与无障碍规范 |
| [spec/INFRA.md](./spec/INFRA.md) | 运行时目录、CI/CD、日志与安全基线 |
| [spec/CONSTRAINTS.md](./spec/CONSTRAINTS.md) | 时间、预算、团队与 Apache 2.0 许可证约束 |
| [spec/CONTEXT.md](./spec/CONTEXT.md) | Cordis 概念映射、API 差异备忘、术语表 |

---

## 技术栈红线

- **必须使用**：TypeScript 5.5+、pnpm + Turborepo、Cordis、Tauri 2.0 (Rust)、React 19 + Vite 6、Tailwind CSS 4+ + shadcn/ui、Zustand、Hono + `ws`、Node 内置 `node:sqlite` + Drizzle ORM（`sqlite-proxy`）+ `sqlite-vec`、Vitest + Playwright。
- **严禁引入**：Electron、Vue/Angular/Svelte、Express、MongoDB/PostgreSQL、Prisma、Redux/MobX、Webpack、Jest、npm/yarn、Python 后端、自研微内核替代 Cordis、GPL/AGPL/SSPL 许可证依赖。

---

## 架构铁律

1. **进程分离**：Tauri (Rust) 仅负责窗口、原生能力、Stronghold 密钥存储与 sidecar 守护；业务逻辑全部运行在独立 Node.js 引擎进程（监听 `127.0.0.1`），供桌面 UI 与 CLI 共用。
2. **微内核插件化**：所有 Provider、工具（MCP）、编排器、记忆、存储均以 Cordis 插件实现；禁止在核心循环中硬编码特定厂商逻辑。
3. **安全基线**：API Key 必须通过 Tauri Stronghold 加密存储，禁止明文落盘或硬编码；工具调用遵循白名单与最小权限原则。

---

## 验证要求

仅执行与当前改动直接相关的核心验证：

- 默认对受影响的代码执行类型检查；纯文档改动无需运行代码检查。
- 涉及实际行为、关键逻辑或跨模块契约变化时，另运行必要的定向测试。
- 不再强制每次运行 lint、全量测试或全仓类型检查；仅在改动确有需要时执行。
- 不重复已通过且未受后续改动影响的检查，不额外保存测试结果文件。发布验收仍以规格规定的实际交付门禁为准。
- 不设性能指标、达标门槛或专项性能测量要求；保留功能、安全与可靠性验收。
