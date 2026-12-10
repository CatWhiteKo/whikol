# PRD — Whikol Agent（AI 就绪构建计划）

> 本文档为分阶段、按依赖排序、包含可测试验收标准的构建计划。技术栈与约束详见 [STACK.md](./STACK.md)、[CONSTRAINTS.md](./CONSTRAINTS.md)。

---

## Phase 1 — 核心骨架（MVP，6 周）

### 1.1 Monorepo 与工程基建
- **依赖**：无
- **交付**：
  - `pnpm-workspace.yaml`、`turbo.json`、根 `tsconfig.json`、`package.json`
  - `packages/core`（统一类型与工具）、`packages/engine`（Node.js 微内核引擎）、`packages/sdk`（插件 SDK）
  - ESLint 9 + Prettier + Vitest 基础配置
- **验收标准**：
  - `pnpm install` 成功，无 peer dependency 错误
  - `pnpm turbo typecheck`、`pnpm turbo lint`、`pnpm turbo test` 均退出码为 `0`

### 1.2 Cordis 微内核与插件生命周期
- **依赖**：1.1
- **交付**：
  - `packages/engine/src/kernel.ts`：初始化 Cordis `Context`，定义核心事件（`chat:request`、`chat:response`、`chat:complete`、`provider:register`、`provider:unregister`）
  - 插件加载器：支持从目录/配置加载、卸载（`fork.dispose()`）、依赖检查（`inject`）
  - 本机插件入口：`WHIKOL_PLUGINS_CONFIG` 指定JSON清单；`directory` 相对清单目录解析，`plugins` 逐项包含唯一 `name`、目录内相对 `entry`（`.js`/`.mjs`）及可选对象 `config`。入口默认导出Cordis组件；依次加载并等待就绪，失败撤销本批作用域并阻止启动。只加载用户显式信任的本机代码，不自动扫描/下载；不是代码沙箱。真实路径校验拒绝目录穿越及符号链接逃逸。
  - 结构化日志（`pino`）
- **验收标准**：
  - 单元测试：加载一个测试 Provider 插件后触发 `provider:register`；调用 `dispose()` 后触发 `provider:unregister` 且事件监听器被清理（无内存泄漏/重复触发）
  - 依赖缺失时加载插件抛出明确错误

### 1.3 统一消息格式与 Provider 插件（Claude + OpenAI）
- **依赖**：1.2
- **交付**：
  - `packages/core/src/types/`：`Message`、`ContentPart`、`ChatRequest`、`ChatChunk`、`ProviderCapabilities`、`ToolDefinition`（Zod 校验）
  - `ChatChunkSchema`为六类分片的运行时协议与类型唯一来源；引擎在Provider输出边界校验后才累计、广播或落库。畸形分片中断本轮并返回固定中文错误，不透传原始校验内容。
  - `plugins/provider-claude`：适配 Anthropic Messages API（流式 + `tool_use`）
  - `plugins/provider-openai`：适配 OpenAI Chat Completions API（流式 + `tools`）
- **验收标准**：
  - 单元测试（Mock SSE 响应）：Claude 与 OpenAI 适配器输出的 `ChatChunk` 结构完全一致，包含 `text` 与 `tool_use` 块
  - 集成测试（配置有效 Key）：可分别向 Claude 与 OpenAI 发送多轮消息并流式接收完整文本
  - 实机验收入口：先执行 `pnpm turbo build`。在本机环境设置 `ANTHROPIC_API_KEY`、`WHIKOL_VERIFY_CLAUDE_MODEL`、`OPENAI_API_KEY`、`WHIKOL_VERIFY_OPENAI_MODEL` 后执行 `pnpm verify:cloud claude openai`。可只传一个 Provider 并仅配置其对应变量。每个 Provider 发送两轮真实请求，验证流结束、非空文本及第二轮上下文复述。

### 1.4 引擎 HTTP + WebSocket 服务与 SQLite 存储
- **依赖**：1.2, 1.3
- **交付**：
  - `packages/engine/src/server.ts`：Hono HTTP Server（仅监听 `127.0.0.1`）+ `ws` WebSocket 流式推送
  - `plugins/storage-sqlite`：`node:sqlite` + Drizzle ORM（`sqlite-proxy`），实现 `conversations`、`messages`、`providers` 表及迁移
  - 核心 API：`GET /health`、`GET/POST/DELETE /conversations`、`POST /chat`（WS 推送流式 chunk）、`GET/PUT /providers`
  - `PUT /providers` 请求为 `{ "id": "Provider ID", "config": { "defaultModel": "模型ID" } }`，本地Provider还支持 `models` 数组。整体及配置字段严格校验，不接收密钥或安装/启停操作；替换已安装Provider的非秘密配置并保留启停状态，复用插件管理持久化与回滚。成功返回 `{ plugin }`；格式错误400、未知ID404、未安装409、初始化失败422、管理服务缺失503，未知错误500且脱敏。`GET /providers` 保留当前可用Provider列表契约。
- **验收标准**：
  - `GET /health` 返回 `200 { status: "ok" }`
  - 创建会话 → 发送对话 → 重启引擎进程 → 查询会话与消息记录完整保留
  - WebSocket 接收到连续 chunk 与最终 `complete` 事件

### 1.5 Tauri 2.0 桌面壳与 Sidecar 管理
- **依赖**：1.4
- **交付**：
  - `apps/desktop/src-tauri`：Tauri 2.0 工程，启动/监控/重启 Node.js 引擎 sidecar，系统托盘与单实例锁
  - Tauri Stronghold 集成：API Key 加密读写 IPC 命令
- **验收标准**：
  - 启动桌面应用后自动拉起引擎进程且 `/health` 就绪
  - 关闭桌面应用时引擎子进程同步退出（无孤儿进程）
  - 桌面宿主退出或重启边车时先关闭控制管道；正常退出最多等待两秒，超时后终止并回收子进程。打包暂存烟雾测试独立验证边车接收 EOF 后退出。
  - API Key 写入 Stronghold 后磁盘无明文落盘

### 1.6 React 对话 UI（MVP）
- **依赖**：1.4, 1.5
- **交付**：
  - `apps/desktop/src`：React 19 + Vite + Tailwind CSS + shadcn/ui + Zustand
  - 侧边栏会话列表（新建 / 切换 / 重命名 / 删除，按日期分组）
  - 对话视图：流式气泡、`react-markdown` + `shiki` 代码高亮（含语言标签与复制按钮）
  - 顶部模型切换下拉菜单
  - 设置页：配置 Claude / OpenAI API Key、深浅主题切换
- **验收标准**：
  - Playwright E2E：新建对话 → 选择模型 → 发送消息 → 流式渲染代码块 → 切换模型继续提问 → 刷新/重启后历史完整
  - 窗口宽度 ≥1200px 与 <800px 下布局不溢出、交互正常

---

## Phase 2 — 核心能力扩展（6 周）

### 2.1 DeepSeek、Gemini 与本地模型 Provider
- **依赖**：1.3
- **交付**：
  - `plugins/provider-deepseek`（复用 OpenAI 兼容层，支持 `deepseek-chat` / `deepseek-coder`）
  - `plugins/provider-gemini`（`@google/genai`）
  - `plugins/provider-local`：对接 Ollama（`/api/tags` 自动发现模型 + `/api/chat`）、任意 OpenAI 兼容端点（LM Studio / vLLM）、可选 `node-llama-cpp`
- **验收标准**：
  - 本地启动 Ollama 时可自动列出已安装模型并完成流式对话
  - 配置实际 GGUF 模型文件后，内置运行时可完成真实多轮推理，未配置时不加载原生库
  - DeepSeek 与 Gemini 单元测试（流式 + tool_use 解析）全部通过
  - 真实服务使用 `pnpm verify:cloud deepseek gemini`，分别配置 `DEEPSEEK_API_KEY` 与 `WHIKOL_VERIFY_DEEPSEEK_MODEL`、`GEMINI_API_KEY` 与 `WHIKOL_VERIFY_GEMINI_MODEL`。可单独选择任一家，也可与 1.3 的两家合并验收。

### 2.2 MCP 工具系统（mcp-bridge）
- **依赖**：1.2, 1.4
- **交付**：
  - `plugins/mcp-bridge`：基于 `@modelcontextprotocol/sdk`，支持 `stdio` 与 `sse` 传输
  - `tool-registry` 服务：统一注册工具并转换注入各 Provider
  - 内置 `plugins/tool-filesystem`（工作区安全读写）
  - UI 工具调用折叠卡片（展示工具名、入参、结果）
- **验收标准**：
  - 配置 `@modelcontextprotocol/server-filesystem` 后，Claude 与 DeepSeek 均可在对话中调用 `read_file` 并返回正确内容
  - 工具调用卡片正确渲染参数与结果，失败时展示错误信息

### 2.3 智能路由器（router）
- **依赖**：1.3, 2.1
- **交付**：
  - `plugins/router`：基于能力过滤 + 策略打分（`quality_first` / `cost_first` / `speed_first` / `balanced`）
  - 路由配置与命中日志
- **验收标准**：
  - 单元测试：给定 `cost_first` 策略，优先路由至 DeepSeek/本地模型；给定 `vision` 需求，过滤不支持视觉的 Provider

### 2.4 对话体验增强（对比 / 多模态 / 代码 / Mermaid / i18n）
- **依赖**：1.6
- **交付**：
  - 模型对比视图（2-4 列并行流式输出，底部展示 token/耗时/估算费用）
  - 单条消息用其他模型重新生成（分支 `parent_id` 存储）
  - 文件拖拽上传、图片预览与多模态发送
  - Mermaid 图表渲染、KaTeX 公式渲染、内联代码执行结果展示
  - `i18next` 中英双语完整覆盖
- **验收标准**：
  - 模型对比模式同时向 2 个 Provider 发送同一消息，两列独立流式更新互不阻塞
  - 切换中/英文语言包，所有主界面文案即时更新无缺失 key

### 2.5 Agent 角色系统
- **依赖**：1.4, 2.2
- **交付**：
  - `agents` SQLite 表及 CRUD API
  - 内置预设模板（编程助手、写作助手、数据分析师）
  - UI：Agent 创建/编辑弹窗（名称、System Prompt、默认模型、工具白名单）、JSON 导入/导出
- **验收标准**：
  - 创建自定义 Agent 并绑定特定工具白名单后，对话中仅向模型暴露白名单内的工具

---

## Phase 3 — 高级编排与生态（6 周）

### 3.1 多 Agent 编排器（自动协作 / 辩论 / 工作流）
- **依赖**：2.2, 2.3, 2.5
- **交付**：
  - `plugins/orchestrator-basic`：自动拆解目标 → 依赖分组 → 并行执行 → 汇总
  - `plugins/orchestrator-debate`：多 Agent 轮询辩论 + 裁判总结
  - 可视化工作流画布（节点拖拽、连线、保存/导入/导出模板）
- **验收标准**：
  - 编排测试：给定含 3 个独立子任务的目标，验证独立子任务可并发执行，并正确汇总输出
  - 辩论测试：2 个 Agent 经过指定轮次后由裁判输出最终结论

### 3.2 长期记忆与 RAG（memory-vector）
- **依赖**：1.4
- **交付**：
  - `plugins/memory-vector`：`sqlite-vec` 向量存储 + 嵌入生成 + 上下文窗口超限自动摘要压缩
  - 记忆管理 UI（查看 / 搜索 / 删除记忆条目）
- **验收标准**：
  - 历史对话写入记忆后，新对话检索 Top-K 相关片段并注入上下文；超长历史触发压缩后总 token 不超过目标模型上限的 80%

### 3.3 CLI 客户端与插件热重载 UI
- **依赖**：1.4, 1.2
- **交付**：
  - `apps/cli`：`whikol chat`、`whikol run`、`whikol plugin`、REPL 模式
  - 桌面端插件管理页：安装 / 卸载 / 热重载 / 基于 `configSchema` 动态生成配置表单
- **验收标准**：
  - CLI 连接同一运行中引擎可完成流式对话，并与桌面端共享 SQLite 会话历史
  - 热重载插件不中断当前活跃会话的连接

---

## Phase 4 — 生产化（4 周）

### 4.1 自动更新、云同步、A2A 与安全加固
- **依赖**：Phase 3
- **交付**：
  - GitHub Actions 多平台构建与代码签名（`.msi` / `.dmg` / `.deb` / `.AppImage`）
  - Tauri updater 增量更新与签名验证
  - 可选云同步插件（WebDAV / GitHub Gist / S3）与冲突处理
  - A2A 协议服务端/客户端插件
  - 许可证合规检查（禁止 GPL/AGPL/SSPL）与依赖安全审计
- **验收标准**：
  - CI 矩阵在 Windows / macOS / Linux 三平台构建通过
  - `license-checker` 检查退出码为 `0`
