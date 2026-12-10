# CONTEXT — 兜底上下文，容纳无法归类的关键信息

## 项目灵感与参考

### 直接参考

| 产品 | 参考方面 | 取 / 舍 |
|------|---------|---------|
| **Koishi** (koishi.chat) | Cordis 微内核架构、插件生命周期、依赖注入 | 取架构思想，直接用 Cordis 库 |
| **ChatGPT Desktop** | 对话 UI 交互、模型切换下拉 | 取 UX 模式 |
| **Claude Desktop** | 对话质感、MCP 集成 | 取 MCP 协议支持方式 |
| **Cursor** | AI + 编辑器集成 | 舍 IDE 路线，只做 Agent 控制台 |
| **Antigravity** | 多 Agent 编排、Swarm、插件系统 | 参考编排模式设计 |
| **Open WebUI** | 本地模型对话 UI | 参考 Ollama 对接方式 |
| **LobeChat** | 多 Provider 对话、Agent 市场 | 参考 Agent 角色系统和 UI 设计 |
| **Cherry Studio** | 桌面端多模型客户端 | 参考桌面端产品形态 |

### 协议与标准

| 协议 | 来源 | 用途 |
|------|------|------|
| **MCP** (Model Context Protocol) | Anthropic 开源 | 工具和资源的标准协议 |
| **A2A** (Agent-to-Agent Protocol) | Google 提出 | Agent 间通信标准（P3 实现） |
| **OpenAI Chat Completions API** | OpenAI | 事实上的 LLM API 标准，多家兼容 |

---

## Cordis 微内核关键概念

> 以下是 Cordis 核心概念的速览，供开发时快速参考。

### 核心概念

| 概念 | 说明 |
|------|------|
| **Context** | 核心对象，所有插件共享的上下文。可以 fork 出子 Context |
| **Service** | 挂载在 Context 上的服务，提供可被其他插件消费的 API |
| **Plugin** | 功能模块，接收 Context 并注册事件监听、服务等 |
| **Event** | 事件系统，支持 `on`（监听）、`emit`（发射）、`before`/`after`（钩子） |
| **inject** | 依赖声明，插件声明自己依赖哪些服务 |
| **fork** | 创建子 Context，子 Context dispose 时自动清理所有副作用 |
| **dispose** | 清理机制，自动移除事件监听器、取消定时器、释放资源 |

### 生命周期

```
Plugin.apply(ctx, config)
  → ctx.on(...)         // 注册事件监听
  → ctx.plugin(...)     // 加载子插件
  → new Service(ctx)    // 注册服务
  → ctx.start()         // 手动启动（可选）

ctx.dispose()           // 自动清理所有上述注册
```

### 对本项目的映射

```
Cordis Context = Whikol 引擎全局上下文
Cordis Service = Provider / Router / Memory / Storage 等核心服务
Cordis Plugin  = claude-provider / openai-provider / mcp-bridge 等功能插件
Cordis Event   = chat:request / tool:call / plugin:installed 等业务事件
Cordis fork    = 插件热加载的隔离上下文
```

---

## 关键 API 格式差异备忘

### Claude vs OpenAI Tool Calling 差异

```
Claude:
  request:  tools: [{ name, description, input_schema }]
  response: content: [{ type: "tool_use", id, name, input }]
  reply:    content: [{ type: "tool_result", tool_use_id, content }]

OpenAI:
  request:  tools: [{ type: "function", function: { name, description, parameters } }]
  response: tool_calls: [{ id, type: "function", function: { name, arguments } }]
  reply:    role: "tool", tool_call_id, content
```

### 流式响应事件差异

```
Claude SSE:
  message_start → content_block_start → content_block_delta → 
  content_block_stop → message_delta → message_stop

OpenAI SSE:
  data: {"choices":[{"delta":{"content":"..."}}]}
  ...
  data: [DONE]

DeepSeek: 同 OpenAI 格式
```

---

## 设计决策日志

> 记录关键的技术决策和理由，防止后续遗忘"为什么这样做"。

| 日期 | 决策 | 选项 | 最终选择 | 理由 |
|------|------|------|---------|------|
| 2026-11-28 | 桌面框架 | Electron / Tauri / Neutralino | Tauri 2.0 | 轻量、安全、性能好、跨平台 |
| 2026-11-28 | 架构模式 | 单体 / 微服务 / 微内核 | Cordis 微内核 | 极度可扩展、插件热插拔、解耦 |
| 2026-11-28 | 引擎部署 | 嵌入 Tauri / 独立进程 | 独立 Node.js 进程 | CLI 复用、崩溃隔离、可独立升级 |
| 2026-11-28 | 前端框架 | React / Vue / Svelte | React | 生态最大、组件库最多 |
| 2026-11-28 | UI 组件库 | shadcn/ui / AntD / MUI | shadcn/ui | 轻量、可定制、现代 |
| 2026-11-28 | 数据库 | SQLite / PostgreSQL / 文件 | SQLite | 嵌入式、零依赖、桌面端标配 |
| 2026-11-28 | 本地模型 | 仅 Ollama / 仅内置 / 两者 | 两者 + 任意 OpenAI 兼容 | 灵活性最大 |
| 2026-11-28 | 开源协议 | MIT / Apache 2.0 / AGPL | Apache 2.0 | 专利保护、商用友好 |

---

## 竞品分析

| 产品 | 类型 | 多模型 | 插件化 | 本地模型 | 多Agent编排 | 开源 |
|------|------|--------|--------|---------|------------|------|
| ChatGPT Desktop | 桌面端 | ❌ 仅 OpenAI | ❌ | ❌ | ❌ | ❌ |
| Claude Desktop | 桌面端 | ❌ 仅 Claude | ✅ MCP | ❌ | ❌ | ❌ |
| Cursor | IDE | ✅ 多模型 | ✅ | ❌ | ❌ | ❌ |
| LobeChat | Web/桌面 | ✅ 多模型 | ✅ | ✅ Ollama | ❌ | ✅ MIT |
| Open WebUI | Web | ✅ 多模型 | ✅ | ✅ Ollama | ❌ | ✅ |
| Cherry Studio | 桌面端 | ✅ 多模型 | ❌ | ✅ | ❌ | ✅ |
| **Whikol Agent** | **桌面端** | **✅ 多模型** | **✅ MCP + 微内核** | **✅ 全面** | **✅ 完整** | **✅ Apache 2.0** |

**差异化优势**：微内核插件架构 + 完整的多 Agent 编排能力（自动协作、辩论、工作流），这是现有产品都不具备的组合。

---

## 名词术语表

| 术语 | 定义 |
|------|------|
| **Provider** | LLM 服务提供方的适配器（如 Claude Provider、OpenAI Provider） |
| **Agent** | 有特定角色的 AI 助手，由 System Prompt + 模型 + 工具组合定义 |
| **Session** | 一次对话会话，包含消息历史和上下文 |
| **Task** | 编排系统中的一个工作单元 |
| **Plugin** | Cordis 插件，系统功能的基本扩展单元 |
| **Service** | Cordis 服务，插件向其他插件暴露的 API |
| **MCP** | Model Context Protocol，工具和资源的标准协议 |
| **A2A** | Agent-to-Agent Protocol，Agent 间通信的标准协议 |
| **Sidecar** | Tauri 管理的子进程（本项目中指引擎 Node.js 进程） |
| **Tool** | LLM 可调用的外部功能（如文件读写、代码执行） |
| **Router** | 智能路由器，根据任务特征选择最优 Provider |
| **Orchestrator** | 任务编排器，管理多 Agent 协作流程 |

---

## 外部依赖与账号需求

### 开发依赖

- Node.js 最低 22.16.0；开发与构建使用 24.x
- Rust stable (1.90+)
- pnpm 9+
- Git

### 可选 API 账号

| 服务 | 用途 | 是否必须 |
|------|------|---------|
| Anthropic API | Claude 模型 | 可选（用户自备） |
| OpenAI API | GPT 模型 | 可选（用户自备） |
| DeepSeek API | DeepSeek 模型 | 可选（用户自备） |
| Google AI Studio | Gemini 模型 | 可选（用户自备） |
| Apple Developer | macOS 代码签名 | 发布时需要 |
| GitHub | 代码托管 + CI/CD + Release | 必须 |
