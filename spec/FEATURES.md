# FEATURES — 核心功能、规划功能、明确的排除项

## 功能分级说明

- **P0（Must Have）**：MVP 必须包含，Phase 1 交付
- **P1（Should Have）**：Phase 2 交付，核心体验
- **P2（Nice to Have）**：Phase 3 交付，高级功能
- **P3（Future）**：Phase 4 及以后，远期规划
- **排除（Out of Scope）**：明确不做的功能

---

## P0 — Must Have（Phase 1，6 周）

### 对话核心

- [ ] 基础对话界面：用户输入 → LLM 回复，流式输出
- [ ] Markdown 渲染 + 代码语法高亮
- [ ] 对话历史持久化（SQLite）
- [ ] 侧边栏对话列表，支持新建 / 切换 / 删除 / 重命名
- [ ] 对话中切换模型（下拉菜单）

### Provider 对接

- [ ] Claude 适配器（Messages API，支持流式 + tool_use）
- [ ] OpenAI 适配器（Chat Completions API，支持流式 + tools）
- [ ] 统一消息格式（内部表示，屏蔽各家差异）
- [ ] Provider 健康检查和错误处理
- [ ] API Key 安全存储（操作系统密钥链）

### 微内核引擎

- [ ] Cordis 微内核初始化，事件总线，依赖注入
- [ ] 插件加载 / 卸载 / 生命周期管理
- [ ] 引擎作为独立 Node.js 进程运行
- [ ] HTTP + WebSocket Server（引擎 ↔ UI 通信）

### 桌面端

- [ ] Tauri 2.0 项目搭建
- [ ] 引擎 sidecar 进程管理（启动 / 监控 / 重启）
- [ ] 基础窗口管理（最小化 / 最大化 / 关闭）
- [ ] 系统托盘

### 设置

- [ ] Provider 配置页面（添加 / 编辑 / 删除 API Key）
- [ ] 基础偏好设置（语言、主题）

---

## P1 — Should Have（Phase 2，6 周）

### 更多 Provider

- [ ] DeepSeek 适配器（OpenAI-compatible API）
- [ ] Gemini 适配器（Gemini API）
- [ ] 本地模型适配器（Ollama API + 任意 OpenAI 兼容端点）
- [ ] 自动发现本地 Ollama 模型
- [ ] 内置 llama.cpp 运行时（可选，用户可选择是否启用）

### 智能路由

- [x] 路由规则引擎（基于任务类型 / 成本 / 速度 / 质量打分）
- [x] 路由策略配置（quality_first / cost_first / speed_first / balanced）
- [x] 路由日志和统计

### MCP 工具系统

- [x] MCP Client 实现（stdio + SSE 传输）
- [x] MCP Server 配置管理（编辑 JSON，重启引擎生效）
- [x] 工具调用 UI 展示（显示 tool call 和 result）
- [x] 内置工作区文件工具（Cordis 插件）；外部文件系统服务通过 MCP 接入

### 对话增强

- [x] 模型对比视图：同一消息发送多个模型，并排展示回答
- [x] 同一消息用不同模型重新生成（A/B 对比）
- [x] 文件上传和拖拽（附件）
- [x] 图片发送 / 预览（多模态输入）
- [x] 内联 JavaScript 数值表达式执行和结果展示
- [x] Mermaid 图表渲染

### Agent 角色系统

- [x] 自定义 Agent：名称、System Prompt、绑定模型、工具白名单
- [x] 预设 Agent 模板：编程助手、写作助手、数据分析师
- [x] Agent 切换（对话级绑定）
- [x] Agent 导入 / 导出

### 国际化

- [x] i18n 框架搭建（i18next）
- [x] 中文 / 英文双语完整覆盖
- [x] 语言切换（设置中选择 / 跟随系统）

### 主题

- [ ] 深色主题
- [ ] 浅色主题
- [ ] 深浅切换（设置 / 跟随系统）

---

## P2 — Nice to Have（Phase 3，6 周）

### 多 Agent 编排

- [x] 自动协作模式：用户提需求 → 系统拆解任务 → 分配给不同 Agent → 汇总结果
- [x] 辩论模式：多个 Agent 对同一问题给出观点 → 裁判汇总
- [x] 可视化工作流编排器：拖拽节点配置编排流程
- [x] 工作流模板（Map-Reduce、Review Chain 等）
- [x] 工作流保存 / 导入 / 导出

### 记忆系统

- [x] 长期记忆采用本地 sqlite-vec 保存中英文词项向量，首次启动导入旧会话。
- [x] 新对话从其他会话召回最多 4 条相关记忆，按预算加入模型请求。
- [x] 输入与输出预留合计超过模型窗口的 80% 时摘录较早历史。预算按 UTF-8 字节估算文本，每张图片预留 4096 token。
- [x] 桌面记忆管理支持查看、搜索、编辑和确认删除。

### CLI 客户端

- [x] `whikol chat` — 流式对话，可按会话 ID 续聊
- [x] `whikol run` — 执行导出的工作流或编排请求
- [x] `whikol plugin` — 管理内置 Provider
- [x] REPL 交互模式

### 插件管理

- [x] 内置 Provider 安装 / 卸载 / 启用 / 禁用 UI
- [x] Provider 热重载，已开始的回复使用原实例完成
- [x] 插件配置界面按 configSchema 生成表单
- [ ] 插件权限管理

---

## P3 — Future（Phase 4+，4 周 +）

### 生产化

- [x] Tauri updater 支持自动或手动检查、确认安装、签名与签名版本验证
- [ ] 差分下载与真实发布升级验收
- [ ] 崩溃报告收集
- [ ] 性能监控和分析
- [ ] 安全加固审计

### 社区生态

- [ ] 插件市场（浏览 / 搜索 / 一键安装社区插件）
- [ ] Agent 角色市场（分享 / 下载社区 Agent 模板）
- [ ] 工作流市场（分享编排模板）

### 云同步

- [x] 对话历史云同步插件（WebDAV / GitHub Gist / S3），CLI 提供 S3 手动同步入口
- [ ] 配置同步
- [ ] 冲突解决策略

### A2A 协议

- [ ] A2A Server：暴露自身 Agent 能力给外部
- [ ] A2A Client：发现和调用外部 Agent
- [ ] Agent Card 管理

---

## 明确排除（Out of Scope）

| 功能 | 排除理由 |
|------|---------|
| **代码编辑器 / IDE** | 我们不是 Cursor/VSCode，专注 Agent 控制台 |
| **模型训练 / 微调** | 专注推理和编排，不涉及训练 |
| **SaaS 多租户服务** | 桌面端软件，用户自持数据 |
| **移动端（iOS / Android）** | 远期可能考虑，当前不在范围内 |
| **语音输入 / 输出** | 可通过插件实现，核心不内置 |
| **实时协作（多人同时编辑）** | 单用户桌面工具，不做协作编辑 |
| **自研 LLM 模型** | 对接第三方和开源模型，不自研 |
| **付费功能 / 商业化** | 开源免费，不设付费墙 |

---

## 验收标准（Phase 1 MVP）

| 场景 | 验收条件 |
|------|---------|
| 基础对话 | 用户能与 Claude 和 GPT-4o 流式对话，Markdown 正确渲染 |
| 模型切换 | 在对话中通过下拉菜单切换模型，后续消息用新模型 |
| 对话管理 | 新建、切换、删除对话，重启后历史保留 |
| 设置管理 | 配置 API Key 后能立即使用对应模型 |
| 插件加载 | Cordis 内核能加载/卸载 Provider 插件，日志可见生命周期事件 |
| 桌面端 | Windows/macOS 上安装后能正常启动，sidecar 引擎自动拉起 |
| 性能 | 首次启动 < 3 秒，消息首 token 延迟 < 500ms（网络除外） |
