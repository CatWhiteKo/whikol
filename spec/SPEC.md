# SPEC — 活的规格总账

> **本文件是 Whikol Agent 项目的规格总账**，记录需求演进、决策日志、问答记录和实现状态。它不替代其他原子文件（PURPOSE / FEATURES / STACK / UI / INFRA / CONSTRAINTS / CONTEXT），而是作为跨文件的索引和追踪器，解决上下文窗口限制导致的"遗忘"问题。

---

- 2026-12-02：内置GGUF版本固定3.22.4，发行仅含各平台基础原生包（Windows/Linux/macOS Intel CPU、Apple Silicon Metal），不引入CUDA/Vulkan，禁止postinstall及运行时源码下载/编译。984个锁包许可证通过，在线npm audit零公告；Windows暂存发行引擎实际原生加载、公开微型GGUF两轮非空回复、历史与正常退出通过，其他平台待验。

- 2026-12-01：用户取消全部性能指标要求，包括内存、体积、冷启动、首 token 延迟、并发加速等；取消性能专项测量、优化任务及发布门槛。保留现有诊断、已实现优化和历史样本；功能、安全及可靠性验收继续有效。

- 2026-12-01：GGUF候选 `node-llama-cpp@3.22.4` 独立解析131包，许可声明均有现白名单分支，在线npm audit零公告；发行须复核合并后锁文件及原生包第三方许可。推理禁用源码下载和自动编译，定向验证通过，实际随包范围及模型文件仍待确认。
- 2026-12-01：用户批准LICENSE-REVIEW列明的七类许可证，分别扩充npm/Cargo白名单；不授权RustSec忽略项。

- 2026-12-01：修复被撤回的构建依赖sha2 0.11.2，按原兼容约束升0.11.3；cargo check通过，许可证通过，原两项RustSec公告继续阻断。

- 2026-12-01：补齐PRD ChatChunk六分支Zod协议与Provider输出边界校验；坏分片不广播、执行工具或保存助手记录，固定错误脱敏；Schema2/2、引擎专项及相关回归16/16通过。

- 2026-12-01：用户选择按STACK迁移TypeScript+tsx；构建/审计/版本/发布及测试启动脚本改.ts，命令/CI/脚本间调用同步，发行引擎保持纯Node运行时、不引入tsx生产依赖。严格类型/lint、版本/Hooks专项2/2、Rust差分专项1/1及纯Node空PATH暂存冒烟通过。

- 2026-12-01：历史性能优化：切断非聊天路由/比较/Markdown静态链，并按代码块/执行动作加载高亮器与解释器；保留设置模态生命周期，首屏JS降至542,273字节。首次导航及复制验证通过；优化包隐藏状态工作集487,690,240字节（历史样本，原目标已取消）。

- 2026-12-01：云 SDK、tiktoken WASM、MCP 协议客户端分别在启用 Provider、命中支持模型、启用 MCP 服务时加载。保留同步 Provider 配置提交、凭据轮换及精确分词，定向验证与最新 MSI 构建内冒烟通过。最新可见设置页总工作集487,448,576字节（历史样本，原目标已取消）。

## 文件索引

2026-12-02 Windows 发行引擎完成 Ollama 0.40.19 真实服务验收，覆盖模型发现、逐块文本、同一会话两轮回复和历史读取。详见 `FEATURES.md` 与 `PROGRESS.md`。

| 文件 | 内容 | 最后更新 |
|------|------|---------|
| [PURPOSE.md](./PURPOSE.md) | 项目为何存在，为谁服务 | 2026-11-28 |
| [PRD.md](./PRD.md) | 分阶段构建计划与可测试验收标准 | 2026-12-01 |
| [FEATURES.md](./FEATURES.md) | 核心功能、规划功能、明确排除项 | 2026-12-01 |
| [STACK.md](./STACK.md) | 批准使用的技术栈和禁止技术 | 2026-12-01 |
| [UI.md](./UI.md) | 界面类型、平台目标、UX 偏好 | 2026-12-01 |
| [INFRA.md](./INFRA.md) | 部署、CI/CD、监控方案 | 2026-12-01 |
| [CONSTRAINTS.md](./CONSTRAINTS.md) | 预算、时间、团队、许可证约束及锁文件审计命令 | 2026-12-01 |
| [CONTEXT.md](./CONTEXT.md) | 参考项目、竞品、术语、杂项 | 2026-11-28 |

---

## 项目总览

**Whikol Agent** 是一个基于 Cordis 微内核架构的多 Agent 编排桌面平台。

- **架构**：Cordis 微内核（事件驱动 + 插件化 + 依赖注入）
- **桌面壳**：Tauri 2.0（Rust + WebView）
- **引擎**：独立 Node.js 进程（HTTP + WS Server）
- **前端**：React 19 + Tailwind CSS + shadcn/ui
- **数据**：SQLite（Node 内置 `node:sqlite` + Drizzle ORM `sqlite-proxy` + `sqlite-vec`）
- **协议**：MCP（工具）+ A2A（Agent 间通信）
- **协议**：Apache 2.0

---

## 实现状态追踪

### Phase 1 — MVP（6 周）

工程、内核、Provider、桌面设置、聊天和存储的实现路径及验收状态见 [实时进度](../PROGRESS.md)。Windows 原型、Stronghold 及浏览器聊天流程已有本地验证，安装包与真实云端模型仍需联调。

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
| 社区市场 | 本地原型已验，待上线 | 项目仓库 main 分支托管目录，贡献者通过 PR 提交插件、角色和工作流 |
| 自动更新 | 进行中 | 已实现四目标发布清单、差分生成、客户端重建及签名版本校验。真实跨版本升级待发布验收，见 [INFRA.md](INFRA.md) |
| 云同步 | 部分实现 | WebDAV、Gist、S3 支持会话、消息及桌面偏好，协议 v2 增加持久删除/精确撤销与记忆补偿。旧云格式拒绝；Gist 多设备需轮流同步，角色需本机已有；真实云端联调待验收 |
| 安全加固 | 进行中 | 已实现逐工具撤权、凭据加密与来源限制。依赖审计仍有未通过项，见 [DEPENDENCY-AUDIT.md](DEPENDENCY-AUDIT.md) |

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
| 2026-12-01 | 补前端固定事件本机HTTP日志通道、独立pnpm audit硬门禁、分工的Dependabot/Renovate配置及Ubuntu22.04+用户依赖脚本；在线审计发现cross-spawn critical后仅升级7.0.6→7.1.2，在线审计各严重度归零，无漏洞忽略 | INFRA.md、CONSTRAINTS.md、DEPENDENCY-AUDIT.md、scripts、.github、packages/engine、apps/desktop |
| 2026-12-01 | 最新Windows MSI48.21MiB（未签名），包含前端栈/Markdown/WASM及此前启动清理/API/目录插件；原生句柄确认打包退出0，解包空PATH实际WASM预算与完整引擎烟雾通过，shadcn随包完整授权哈希一致；统一build/typecheck/lint/test84/84通过，仍不冒充正式签名/系统安装/多平台验收 | PROGRESS.md、INFRA.md |
| 2026-12-01 | 用户批准支持模型使用tiktoken/WASM、未知/缺失模型保守UTF8字节估算；预算保留协议/图片/输出预留与80%压缩，WASM故障明确抛出。另单独批准npm白名单新增0BSD（tslib），此前七类许可证及Cargo白名单不变 | STACK.md、FEATURES.md、CONSTRAINTS.md、LICENSE-REVIEW.md、packages/engine |
| 2026-12-01 | 按原技术栈落实React Router7 HashRouter、@dnd-kit节点指针/键盘移动、shadcn/Radix共享组件与设置；补Markdown标题/列表/表格排版、无语言代码块复制限高及完整语言名 | STACK.md、UI.md、apps/desktop、e2e |
| 2026-12-01 | 补齐simple-git-hooks与lint-staged，只读检查暂存代码/格式；显式受保护安装保留用户其他hook并拒绝覆盖，依赖生命周期不自动写hook，临时真实Git专项接入CI | STACK.md、DEPENDENCY-AUDIT.md、scripts/install-git-hooks.ts、scripts/git-hooks.test.ts |
| 2026-12-01 | 整会话删除确认使用独立原生模态栈，宽窄屏Escape/Tab与焦点归还一致；密钥应用成功后的清单刷新失败单独反馈，可只读重试且不清空旧模型 | UI.md、apps/desktop、e2e/dialog-and-credentials.spec.ts |
| 2026-12-01 | 补齐PRD目录/配置插件入口与PUT /providers；本机入口仅执行显式信任的目录内组件，复用Cordis依赖/卸载；Provider更新严格排除密钥，复用已有持久化/回滚并保持启停状态 | PRD.md、INFRA.md、packages/engine |
| 2026-12-01 | 主库删除与向量库清理之间硬中断时，每次启动按有效持久删除事件精确清理；失败整批回滚且不监听，不覆盖独立来源/人工编辑或已撤销目标 | INFRA.md、packages/engine/src/memories.ts、plugins/memory-vector |
| 2026-12-01 | 用户取消30MB安装包体积目标；移出验收与阻塞清单，停止仅为该目标补装工具链或自编译Node；保留实际体积记录及既有优化，其他验收继续 | CONSTRAINTS.md、INFRA.md、PROGRESS.md |
| 2026-12-01 | 本批最终MSI40.63MiB，原生句柄确认打包主体退出0，解包空PATH续聊/分支/存储/退出通过；版本仍0.1.0，未签名（原体积目标已取消） | PROGRESS.md、INFRA.md |
| 2026-12-01 | 接入Changesets2.31.1固定组（含private桌面包）及原生版本同步/打包与CI版本门禁，保持0.1.0不自动升版提交；新增发行物MIT证据不扩许可证白名单 | STACK.md、INFRA.md、DEPENDENCY-AUDIT.md、.changeset、scripts/release-version.ts |
| 2026-12-01 | 工具硬中断启动恢复仅补明确未知结果、事务幂等且不重执行；每日备份失败固定脱敏日志；修复窄屏抽屉焦点隔离、键盘焦点与主题AA对比度 | INFRA.md、UI.md、packages/engine、plugins/storage-sqlite、apps/desktop |
| 2026-12-01 | 用户批准macOS最低统一13.5，保留官方Node24独立引擎与完整功能；MCP配置在过滤停用项前检查全部服务ID唯一性，CLI同步帮助改为云后端，开发前提Rust同步1.90 | UI.md、STACK.md、CONSTRAINTS.md、INFRA.md、CONTEXT.md、apps/desktop/src-tauri/tauri.conf.json、packages/engine/src/configure-tools.ts、apps/cli/src/bin.ts |
| 2026-12-01 | 普通聊天改为本轮单条用户文本/图片，服务端在活动锁内读取权威历史，拒绝旧历史重放；空历史错误及重读入口保持可见，过期读取回执不覆盖新状态 | INFRA.md、CLI.md、UI.md、packages/engine、apps/desktop |
| 2026-12-01 | Rust Release采用体积优化并保留panic展开；宿主实测14,690,816字节、Release崩溃专项2项通过。尚未重打MSI（原体积目标已取消） | INFRA.md、apps/desktop/src-tauri/Cargo.toml |
| 2026-12-01 | 校正随包Node为批准的24.x；暂存排除类型包/声明/源码映射，MSI由53.60降至41.63MiB。新MSI解包空PATH验证通过、仍未签名（原体积目标已取消）；Node24强制全仓检查82/82零缓存通过 | INFRA.md、scripts/package-desktop.ts、scripts/stage-engine.ts、PROGRESS.md |
| 2026-12-01 | 本机安全复核修复非回环监听、同会话并发、角色工具撤权、工具等待中取消、HTTP异常日志和完整更新下载边界；代码块复制增加失败反馈。发布安全门槛仍未放行 | DEPENDENCY-AUDIT.md、INFRA.md、UI.md、packages/engine、apps/desktop |
| 2026-12-01 | 云同步升级协议 v2：持久删除及精确撤销、原子导出、跨轮防复活、整轮串行、上传锁和关联记忆补偿；拒绝旧云格式，不臆造历史删除。保留两库崩溃窗口、Gist 非原子竞写及角色未同步限制 | INFRA.md、CLI.md、FEATURES.md、packages/sdk、plugins/storage-sqlite、plugins/sync-cloud、packages/engine |
| 2026-12-01 | 本批MSI 53.60MiB，解包后空PATH下新接口及退出通过；原生托盘退出回收运行中边车并记录退出0，窗口跨启动恢复通过。仍未签名（原体积目标已取消），跨轮同步删除传播待补 | PROGRESS.md、UI.md、FEATURES.md、scripts/smoke-staged-engine.ts |
| 2026-12-01 | 补齐侧栏菜单/归档/日历分组、历史用户消息编辑新分支、单条确认删除及后端配对/活动保护；统一构建21/21与检查82/82通过。Rust最低版本按当前Tauri声明升为1.90，配置stable工具链 | UI.md、INFRA.md、STACK.md、FEATURES.md、apps/desktop、packages/engine、packages/sdk、plugins/storage-sqlite、plugins/memory-vector |
| 2026-12-01 | 设置七分类、消息复制与真实元数据、图片键盘查看、减少动画已实现并通过宽窄屏验收；旧发布版托盘显示/退出实机通过，运行中边车回收仍待复测 | UI.md、PROGRESS.md、apps/desktop、e2e |
| 2026-12-01 | 增加最近一次成功删除的精确单步撤销，保存实际记忆并保护后续数据；严格恢复与失败补偿已验，跨独立 WAL 崩溃窗口未消除。侧栏补齐中屏自动折叠与跨断点调整 | UI.md、INFRA.md、packages/sdk、plugins/storage-sqlite、plugins/memory-vector、packages/engine、apps/desktop |
| 2026-12-01 | 补齐默认关闭的开机启动开关；Windows 仅当前用户启动项且路径安全引用，macOS/Linux 使用官方插件；新增依赖可选现有白名单许可，未扩白名单 | UI.md、DEPENDENCY-AUDIT.md、apps/desktop/src-tauri、WindowSettings.tsx |
| 2026-12-01 | 补齐对话标题与消息正文全文搜索；侧栏防抖、取消旧请求并显示失败/空结果，SQLite/API与宽窄屏浏览器验证通过 | UI.md、packages/sdk、plugins/storage-sqlite、packages/engine、apps/desktop |
| 2026-12-01 | 补充宿主 tracing 文件日志、真实边车退出码观察及独立日志导出；引擎固定 fatal 事件先落盘；正常窗口几何持久化并按显示器工作区恢复。原发布版间歇退出原因与原生重启恢复仍待实测 | INFRA.md、UI.md、apps/desktop/src-tauri、packages/engine |
| 2026-12-01 | Windows MSI 使用官方 WiX 模板启用高压缩；同内容包减少约 17.5%，最新源码 MSI 53.48 MiB，空 PATH 解包验证通过（原体积目标已取消） | INFRA.md、tauri.conf.json、wix/main.wxs |
| 2026-12-01 | macOS 通过 Tauri 原生 WebContent 终止钩子接入脱敏诊断；CI 原生矩阵扩为三平台，macOS/Linux 原生编译与事件待验 | INFRA.md、FEATURES.md、ci.yml |
| 2026-12-01 | Linux WebKitGTK 原生进程诊断接入；新增 Linux/Windows 原生 CI 检查矩阵，Linux 线上编译与事件待验；许可证白名单保持不变，按用户要求提供逐项证据 | INFRA.md、FEATURES.md、LICENSE-REVIEW.md、ci.yml |
| 2026-12-01 | 迁移 Zod 4.6.7 与支持该版本的 OpenAI 6.49.0、Gemini 1.52.0 SDK；枚举凭据使用稀疏映射；npm 离线安全公告复扫为零，许可证仍受阻 | packages/core、packages/engine、plugins、DEPENDENCY-AUDIT.md |
| 2026-12-01 | 用户确认保留 `node:sqlite`；统一工程约束与存储规格，最低 Node 22.16.0，开发/构建使用 24.x | AGENTS.md、STACK.md、PRD.md、CONSTRAINTS.md、CONTEXT.md、package.json、.nvmrc |
| 2026-12-01 | Windows WebView2 原生进程失败诊断接入；真实 renderer 退出事件已验证，撤销授权后 browser 退出不改写报告；macOS/Linux 待接入 | INFRA.md、FEATURES.md |
| 2026-11-30 | 新增桌面原型入口 `pnpm prototype`，显式启用无密钥的流式回显 Provider | README.md、FEATURES.md |
| 2026-12-01 | 补齐输入框自动长高、当前流式助手光标及system居中样式；光标遵循减少动画偏好 | UI.md |
| 2026-11-28 | 初始创建全部 spec 文件 | 全部 |
| 2026-11-28 | SQLite 驱动由 `better-sqlite3` 调整为 Node 内置 `node:sqlite` + `drizzle-orm/sqlite-proxy`（规避 Node 26 无预编译包问题） | STACK.md, SPEC.md |

---

## 下次讨论待定事项

- [x] Cordis 原型已验证 Provider 加载与卸载、缺失依赖报告、补齐依赖后重试及重复名称拒绝，见 packages/engine/src/__tests__/kernel.test.ts。
- [x] GGUF 推理使用随包的 node-llama-cpp 原生模块，模型文件由用户提供；Windows MSI 解包真实两轮推理通过，macOS/Linux 待验。
- [x] 社区市场使用本项目 GitHub 仓库。插件、Agent 及工作流条目经 PR 审核并合入 main 后进入目录。
- [x] 工作流节点与条件分支规则见 `plugins/orchestrator-workflow/src/schema.ts`
- [x] 主题和语言按字段时间合并，同一时间按字段值稳定裁决。远端快照加密方案待定。
