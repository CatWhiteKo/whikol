# SPEC — 活的规格总账

> **本文件是 Whikol Agent 项目的规格总账**，记录需求演进、决策日志、问答记录和实现状态。它不替代其他原子文件（PURPOSE / FEATURES / STACK / UI / INFRA / CONSTRAINTS / CONTEXT），而是作为跨文件的索引和追踪器，解决上下文窗口限制导致的"遗忘"问题。

---

## 文件索引

| 文件 | 内容 | 最后更新 |
|------|------|---------|
| [PURPOSE.md](./PURPOSE.md) | 项目为何存在，为谁服务 | 2026-11-28 |
| [PRD.md](./PRD.md) | 分阶段构建计划与可测试验收标准 | 2026-11-28 |
| [FEATURES.md](./FEATURES.md) | 核心功能、规划功能、明确排除项 | 2026-11-28 |
| [STACK.md](./STACK.md) | 批准使用的技术栈和禁止技术 | 2026-11-28 |
| [UI.md](./UI.md) | 界面类型、平台目标、UX 偏好 | 2026-11-28 |
| [INFRA.md](./INFRA.md) | 部署、CI/CD、监控方案 | 2026-11-28 |
| [CONSTRAINTS.md](./CONSTRAINTS.md) | 预算、时间、团队、许可证约束及锁文件审计命令 | 2026-11-30 |
| [CONTEXT.md](./CONTEXT.md) | 参考项目、竞品、术语、杂项 | 2026-11-28 |

---

## 项目总览

**Whikol Agent** 是一个基于 Cordis 微内核架构的多 Agent 编排桌面平台。

- **架构**：Cordis 微内核（事件驱动 + 插件化 + 依赖注入）
- **桌面壳**：Tauri 2.0（Rust + WebView）
- **引擎**：独立 Node.js 进程（HTTP + WS Server）
- **前端**：React 19 + Tailwind CSS + shadcn/ui
- **数据**：SQLite（better-sqlite3 + Drizzle ORM）
- **协议**：MCP（工具）+ A2A（Agent 间通信）
- **协议**：Apache 2.0

---

## 实现状态追踪

### Phase 1 — MVP（6 周）

| 任务 | 状态 | 负责人 | 备注 |
|------|------|--------|------|
| Cordis 微内核搭建 | 🔲 未开始 | — | W1-2 |
| 事件系统 + 依赖注入 | 🔲 未开始 | — | W1-2 |
| 插件加载 / 卸载 / 生命周期 | 🔲 未开始 | — | W1-2 |
| Claude Provider 插件 | 🔲 未开始 | — | W3 |
| OpenAI Provider 插件 | 🔲 未开始 | — | W3 |
| 统一消息格式 | 🔲 未开始 | — | W3 |
| 引擎 HTTP + WS Server | 🔲 未开始 | — | W3 |
| Tauri 2.0 项目搭建 | 🔲 未开始 | — | W4 |
| React 基础框架 | 🔲 未开始 | — | W4 |
| Sidecar 进程管理 | 🔲 未开始 | — | W4 |
| Chat UI（流式渲染） | 🔲 未开始 | — | W5 |
| Markdown + 代码高亮 | 🔲 未开始 | — | W5 |
| SQLite 存储插件 | 🔲 未开始 | — | W6 |
| 会话管理（CRUD） | 🔲 未开始 | — | W6 |
| 设置页面 | 🔲 未开始 | — | W6 |
| 集成测试 | 🔲 未开始 | — | W6 |

### Phase 2 — 完善能力（6 周）

| 任务 | 状态 | 备注 |
|------|------|------|
| DeepSeek Provider | ✅ 已实现 | `plugins/provider-deepseek` |
| Gemini Provider | ✅ 已实现 | `plugins/provider-gemini` |
| 本地模型 Provider (Ollama) | ✅ 已实现 | `plugins/provider-local` |
| MCP 工具桥接 | ✅ 已实现 | stdio / SSE、工具白名单、工作区文件插件、HTTP / WS 多轮调用和桌面卡片。配置见 [MCP.md](./MCP.md)。 |
| 智能路由 | ✅ 已实现 | 四种策略、能力过滤、命中日志和统计。配置见 [ROUTER.md](./ROUTER.md)。 |
| 模型对比视图 | ✅ 已实现 | 2–4 列独立流式输出、停止、用量与估算费用 |
| A/B 重新生成 | ✅ 已实现 | 新建会话，parent_id 指向原回复 |
| 文件上传 / 拖拽 | ✅ 已实现 | UTF-8 文本与图片预览 |
| 图片发送 / 预览 | ✅ 已实现 | 普通聊天和对比均可发送 |
| 内联代码执行 | ✅ 已实现 | 用户点击执行受限 JavaScript 数值表达式 |
| Mermaid 渲染 | ✅ 已实现 | 支持 Mermaid 与 KaTeX |
| Agent 角色系统 | ✅ 已实现 | SQLite 角色、三个模板、会话绑定、工具权限交集与 JSON 导入导出 |
| i18n 中英双语 | ✅ 已实现 | 设置切换或跟随系统 |
| 深浅主题切换 | ✅ 已实现 | 桌面聊天与设置 |

### Phase 3 — 高级功能（6 周）

| 任务 | 状态 | 备注 |
|------|------|------|
| 多 Agent 自动协作 | ✅ 已实现 | 规划、依赖分层并发与汇总 |
| 辩论模式 | ✅ 已实现 | 按轮发言，裁判读取完整记录 |
| 可视化工作流编排器 | ✅ 已实现 | 六类节点、连线、模板管理与运行 |
| 长期记忆 + RAG | ✅ 已实现 | memory-vector 本地词项向量检索、旧会话一次性导入、桌面管理、逐轮上下文预算 |
| CLI 客户端 | ✅ 已实现 | 流式对话、REPL、工作流与插件命令，共享引擎会话。见 [CLI.md](CLI.md) |
| 插件管理 UI | ✅ 已实现 | 五个内置 Provider 的安装、启停、卸载、配置与热重载 |

### Phase 4 — 生产化（4 周）

| 任务 | 状态 | 备注 |
|------|------|------|
| 插件市场 | 🔲 未开始 | |
| 自动更新 | 进行中 | 桌面更新设置、原生签名及版本校验、四目标发布清单已实现。差分传输和真实跨版本升级待验收，见 [INFRA.md](INFRA.md) |
| 云同步 | 部分实现 | 会话与消息快照支持 WebDAV、Gist、S3。S3 使用 SigV4 签名和 ETag 条件写入，真实云端联调待验收 |
| 安全加固 | 🔲 未开始 | |

---

## 决策日志

> 记录每一次重要的技术或产品决策。

### 2026-11-28 — 初始架构决策

**参与者**：项目创建者

**决策汇总**：
1. ✅ 桌面框架 → Tauri 2.0（轻量、安全、跨平台）
2. ✅ 架构模式 → Cordis 微内核（极度可扩展、插件热插拔）
3. ✅ 引擎部署 → 独立 Node.js 进程（CLI 复用、崩溃隔离）
4. ✅ 前端框架 → React 19（生态最大）
5. ✅ 本地模型 → Ollama + llama.cpp + 任意 OpenAI 兼容 API
6. ✅ 数据库 → SQLite（嵌入式、零依赖）
7. ✅ 开源协议 → Apache 2.0（专利保护、商用友好）
8. ✅ UI 风格 → 对话式（类 ChatGPT/Claude）+ 深浅主题
9. ✅ 国际化 → 中英双语（从第一天开始）

---

## 问答记录

> 记录需求讨论中的 Q&A，防止重复讨论。

### Q: 为什么选 Cordis 微内核而不是自研轻量插件系统？

**A**：Cordis 已在 Koishi 项目中大规模验证，提供成熟的事件系统、依赖注入、生命周期管理和自动清理机制。自研需要 2-4 周且不一定更好。权衡后决定直接使用 Cordis 库。

### Q: 为什么引擎要独立进程而不是嵌入 Tauri？

**A**：
1. CLI 客户端可以直接调用同一引擎，无需重复实现
2. 引擎崩溃不会拖垮 UI
3. 可单独升级引擎或 UI
4. 未来可能支持远程引擎（团队共享场景）

### Q: 本地模型为什么同时支持 Ollama 和内置 llama.cpp？

**A**：
- Ollama：用户可能已有 Ollama 环境，对接 API 即可
- llama.cpp（node-llama-cpp）：没有 Ollama 的用户也能直接用
- OpenAI 兼容 API：覆盖 LM Studio / vLLM / text-generation-webui 等
- 三者互补，给用户最大灵活性

### Q: 为什么 UI 组件库推荐 shadcn/ui？

**A**：
- 组件代码复制到项目中，完全可控，不受上游 breaking change 影响
- 基于 Radix UI，无障碍性好
- Tailwind CSS 原生整合
- 社区活跃，组件丰富
- 相比 Ant Design / MUI 更轻量，适合桌面端

---

## 变更记录

| 日期 | 变更内容 | 影响文件 |
|------|---------|---------|
| 2026-11-28 | 初始创建全部 spec 文件 | 全部 |
| 2026-11-28 | SQLite 驱动由 `better-sqlite3` 调整为 Node 内置 `node:sqlite` + `drizzle-orm/sqlite-proxy`（规避 Node 26 无预编译包问题） | STACK.md, SPEC.md |

---

## 下次讨论待定事项

- [ ] Cordis 微内核原型验证结果
- [ ] llama.cpp 内置运行时的具体集成方案（内嵌 WASM vs native addon）
- [ ] 插件市场的具体形态（GitHub Registry vs 自建）
- [x] 工作流节点与条件分支规则见 `plugins/orchestrator-workflow/src/schema.ts`
- [ ] 云同步的加密方案和冲突解决策略
