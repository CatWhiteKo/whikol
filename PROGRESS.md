# PROGRESS — 当前开发进度

> 实时维护。状态标记：`[ ]` 待办 · `[/]` 进行中 · `[x]` 已完成 · `[!]` 受阻

## 当前阶段

- [!] 三平台 CI 等待提交授权。远端 `main` 为 `abdaa86`，现有 Actions 记录仅覆盖旧提交。候选补丁排除本机编辑器配置和临时权限检查文件，保留 CLI 文档引用的基线示例。拟推送 `ci/spec-acceptance` 分支并创建草稿 PR 触发四目标构建。
- [x] Ubuntu 22.04 amd64 隔离容器通过项目脚本安装 WebKitGTK、Ayatana、SVG loader 和 FUSE2，随后 `--check deb`、`--check appimage` 均退出 0。WSL Ubuntu 26.04 的 `--check deb` 正确报告缺少两项桌面库且均有候选。本机 WSL 的 AppImage 依赖仍缺 FUSE2 候选。Linux 安装包启动、窗口和托盘仍待实机验收。
- [x] 2026-12-02 Windows MSI 发行组件与独立安装的 `@a2a-js/sdk@0.2.5` 完成本机双向 HTTP 联调。官方客户端发现 Whikol、提交任务并按 ID 读回完成状态和含请求标识的结果。Whikol 客户端发现官方 SDK 服务端并收到匹配请求标识的文本回复。
- [x] 2026-12-02 Windows MSI 解包版通过 SeaweedFS 的 HTTPS S3 联调。错误签名收到 403，过期写入被拒，重新读取保留已成功提交的快照。两个独立引擎分别运行 `whikol sync` 后，会话中两条消息及元数据逐项一致，两个引擎正常退出。实际 AWS 账号验收待提供测试桶与凭据。
- [x] Windows MSI 中的 WebDAV 适配器通过本机 Apache 2.4.71 HTTPS 双客户端联调。首次创建返回 201，基于强 ETag 更新返回 204，旧版本写入返回 412，重新读取与成功更新的快照一致。临时服务已停止。部署端账号及同步配置仍待提供。
- [x] `pnpm verify:cloud` 支持 Claude、OpenAI、DeepSeek 和 Gemini，可逐家或合并验收。Node 24 脚本类型检查通过，DeepSeek 和 Gemini 缺少密钥时均在请求前明确退出。当前环境缺少四家的密钥和测试模型名，线上两轮对话仍待验。
- [x] 2026-12-02 Windows MSI 解包版通过 Ollama 0.40.19 实机验收。导入 `stories260K.gguf` 后自动发现 `whikol-check:latest`，收到 16 个文本分片及结束事件。引擎 HTTP 两轮均返回非空文本，会话保留四条有序消息，EOF 退出码为 0。临时容器已停止。
- [x] GGUF 原生运行时约束：按官方3.22.4类型接口启用 `build: 'never'` 与 `skipDownload: true`，禁止推理时下载源码或自动编译。Node24 provider-local类型检查、GGUF定向1/1通过；发行闭包仍待补齐。
- [x] GGUF 候选依赖审计：独立解析131个锁定包（其中111个版本不在工作区锁文件），逐项官方 integrity/许可证核对均可采用现白名单；候选在线 audit 0公告。主包与 Windows x64 CPU 包发行物 SHA512/随包 MIT原文一致；已核实 postinstall 可触发下载或编译，发行须固定预编译包。未安装依赖或修改项目锁；GPU 第三方许可及实际合并闭包待核验，见 `spec/DEPENDENCY-AUDIT.md`。
- [x] 用户取消全部性能指标要求：已同步 AGENTS.md、SPEC、CONSTRAINTS、PRD、FEATURES、INFRA；内存、体积、启动、首 token 及并发加速不再作为验收或阻塞项。
- [x] GGUF 可选运行时：固定3.22.4，禁postinstall及CUDA/Vulkan，984个实际锁包许可0受阻、在线audit 0公告；Node24 provider-local类型检查和定向1/1、脚本tsc、引擎构建19/19通过。Windows发行暂存299包、空PATH原生库及完整冒烟通过；官方公开微型 `stories260K.gguf`（SHA256 `047BF46455A544931CFF6FEF14D7910154C56AFBC23AB1C5E56A72E69912C04B`）实际HTTP两轮非空回复、user/assistant四条历史及EOF退出0，模型不随包。最新MSI构建退出0，DTF只读解包再验真实两轮、历史及EOF退出0；macOS/Linux原生包待验。
- [x] 最新 Windows MSI（2026-12-02）：`apps/desktop/src-tauri/target/release/bundle/msi/Whikol Agent_0.1.0_x64_en-US.msi`，SHA256 `C2BE10A2EF39E3FEC00806C85F87DD2FE6E00E1C80E4C734CF3F77B9700992F2`，NotSigned；解包含官方win-x64及win-arm64 CPU包，使用x64原生库且哈希与暂存一致，无CUDA/Vulkan。未执行系统安装。
- [x] 引擎空闲内存优化：云 SDK 启用时加载、tiktoken 命中支持模型时初始化、MCP 有启用服务时加载。受影响类型检查、密钥轮换/插件3用例、分词6用例及MCP配置1用例通过；最新发行包空PATH冒烟通过。
- [x] 最新 Windows MSI：50,554,702 字节（48.21MiB），SHA256 `1E4DD5D5C693A84265BB58CAB684D254C6A8598151D41FF75B0F2D1F2E65A5E7`，NotSigned；构建退出0，解包runtime149,314,134字节/5325文件。原生可见设置页就绪1926ms、首帧944ms（宿主run入口），完整进程树工作集487,448,576字节，Node73,412,608字节；历史诊断样本，未系统安装。
- [x] 验证规范精简：AGENTS.md 改为受影响范围类型检查及必要定向测试，不再强制每次 lint、全仓检查或重复验证；Playwright 不保留 trace，发布验收门禁保持。
- [x] TypeScript+tsx工具链实打包退出0：最新优化MSI50,538,318字节（48.20MiB），SHA256 DC02EB541498D9CE8A8E5725FCE7A2123235DE529B86CD002D954596483E0B10，NotSigned；解包runtime149,313,183字节/5325文件。空PATH冒烟和原生引擎健康通过。

- [x] PRD统一消息校验：ChatChunk六分支Zod与Provider输出边界已实现，固定脱敏错误；Schema2/2、引擎专项及回归16/16通过，Node24统一build/typecheck/lint/test84/84通过（18缓存），引擎70文件168用例通过。
- [x] 最新MSI含ChatChunk校验及sha2构建依赖更新：50,485,491字节（48.15MiB），SHA256 A85C88C0F1AB89D792D7705B33D42CEC197C541211868B4FFE7EA3A26336F432，NotSigned，原生退出0；解包runtime149,318,013字节/5328文件，空PATH完整引擎冒烟通过。
- [x] 最新解包版原生启动单样本：引擎1489ms/UI首帧531ms（宿主run入口计时，非严格进程创建计时）。仅读设置未发送模型请求；工作集完整进程树548,814,848字节（约523.39MiB）；本轮宿主已按精确路径校验后结束、边车退出。
- [x] TypeScript+tsx迁移：16脚本改.ts，入口/CI/严格类型门禁同步、无旧wrapper；tsx4.23.15 MIT为唯一新锁包。脚本/根tsc、脚本lint、版本/Hooks2/2、目录3条、E2E启动HTTP200/关闭及Rust差分调用TS编码器1/1通过；在线pnpm audit0、许可证879包0受阻。迁移后stage/smoke真实通过，发行运行时无tsx/工作区test入口，空PATH引擎完整冒烟通过。
- [x] 首屏按需加载：工作流、Markdown、高亮与表达式模块延迟加载，设置模态保持常驻；首屏JS1,309,227降至542,273字节。测试服务新增有限预热等待，根类型检查和首次导航/复制验证通过。
- [x] 历史内存诊断样本（指标要求已取消）：最新可见设置页样本487,448,576字节，早期同类样本548,814,848字节。单样本下降约11.2%，不代表长期稳定收益；WebView2进程仍占主要部分。原生验收实例已结束。

- [x] 最新Rust审计撤回版本修复：sha2 0.11.2精确升0.11.3，tauri-codegen的^0.11约束兼容、MSRV仍1.88、MIT/Apache-2.0；保留0.10.9。cargo check --locked通过；cargo-deny联合复检licenses ok、撤回错误消除，仅余原两项RustSec公告。当前MSI为该构建依赖升级前快照，未重打包。

- [x] 原七类许可证按用户批准加入npm/Cargo白名单：npm完整878包、0受阻；cargo-deny0.22.2 licenses ok，两者退出0。Node24 typecheck/lint/test82/82通过（79缓存）。安全公告不忽略，RustSec仍独立阻断。

- [x] 前端固定事件日志：仅两类kind经本机HTTP严格校验/1KiB限制/来源保护后固定日志，不上传原始正文/堆栈/URL；前端保留console、限频/单并发/超时、无重放。Node24前端/真实HTTP日志专项4/4、两包类型/lint通过。
- [x] 依赖维护工具链：独立pnpm audit CI硬门禁，Dependabot负责npm/Cargo、Renovate仅GitHub Actions且不自动合并；当前schema/YAML/JSON验证通过，未激活远端机器人或声称自动PR已验。
- [x] Ubuntu22.04+运行依赖脚本：scripts/install-linux-deps.sh提供显式--check/--install，硬校验真实平台、只安装运行库、--no-remove保留已有软件；bash语法与12隔离夹具通过，未实际执行APT/Ubuntu安装。README含命令与官方包名依据。
- [x] 在线audit新critical已修复：cross-spawn7.0.6精准替换7.1.2，其他包integrity及其依赖不变；在线pnpm audit退出0、各严重度0。真实MCP stdio/SSE2/2、Changesets/hook各1/1、Windows.cmd参数与换行拒绝专项通过，无安全忽略项。
- [x] 本批最终统一检查与重新打包：Node24 build/typecheck/lint/test84/84通过（无缓存），最新MSI含前端固定日志与cross-spawn7.1.2；原生句柄确认打包退出0。50,509,926字节（48.17MiB），SHA256 CFA39368024B8B5A0C183B6C335845CB832E646420610DB4367B55DC03845FA6，NotSigned。只读解包runtime149,315,301字节/5327文件；shadcn授权哈希一致，随包cross-spawn7.1.2；空PATH真实WASM/日志拒原始异常/插件生命周期/Provider/聊天/向量/WS与EOF退出冒烟通过。未系统安装或重做原生GUI验收。
- [x] 最新MSI已包含本轮前端栈/Markdown/WASM及此前启动清理/API/目录插件：50,550,886字节（48.21MiB），SHA256 `805940D35E7D6E160AC471DB23B8D80AB8D7E0C2AF43BA7181097B0C01B38EC0`，NotSigned。原生句柄确认打包退出0；只读解包空PATH通过真实WASM预算、目录插件加载/释放、Provider更新/拒绝密钥、两轮聊天/历史防伪/分支/单删/向量库/WS断开与EOF退出0；shadcn完整授权随包哈希一致。运行时149,307,134字节、5327文件，未系统安装或重做该包原生GUI验收。
- [x] 本轮Node24统一build/typecheck/lint/test84/84（73缓存）、根tsc、版本门禁、改动脚本ESLint及定向diff检查通过。设置与抽屉集成回归宽窄2/2通过，仅测试等待Radix关闭后再继续下一Escape，未改生产Sidebar守卫。
- [x] Markdown明确规格补齐：标题/列表/引用/长表排版，无语言fence默认text且有复制/500px限高，完整c++/c#与Mermaid保留；单元5/5、宽窄代码/排版4/4、消息媒体回归6/6及截图通过。
- [x] 前端栈落实：React Router7 HashRouter统一导航且移除store.page；导航宽窄2/2、快捷键4/4、组件3/3。shadcn/Radix共享Button/Dialog/Tabs与设置迁移，设置/引擎设置4/4及精确焦点2/2、视觉检查通过。@dnd-kit替换手写拖动，宽窄指针/键盘/取消/非负边界/保存2/2通过。
- [x] 用户批准Token策略已实现：tiktoken1.0.22/WASM官方精确模型映射、有限编码缓存，未知/缺失模型UTF8估算；特殊标记按字面、WASM故障抛出，原80%压缩及协议/图像/输出预留不变。Node24真实WASM/预算/图片/故障及原压缩专项8/8、engine类型与lint通过。
- [x] 用户批准新增npm许可证0BSD：tslib2.9.1发行物与原文已逐项核验，npm检查器/CONSTRAINTS/LICENSE-REVIEW已同步；该次仅批准0BSD；后续七类批准与复检见顶部最新记录。
- [x] 启动删除记忆清理：每次启动按有效删除事件精确清理向量，失败事务回滚、固定日志且不监听；真实硬杀/重启、搜索及新会话模型上下文专项共7/7通过，保留独立来源/未命中编辑/已撤销目标。
- [x] UI纠错：整会话删除确认独立原生模态，宽窄Escape/Tab与焦点归还一致；密钥已应用而清单刷新失败时保留原模型、仅GET重试，无需重输。新增宽窄专项4/4、相关回归8/8及截图检查通过。
- [x] PRD明确接口补齐：PUT /providers严格拒绝密钥并复用现持久化/回滚与启停状态，实际HTTP/重开专项2/2；目录插件显式JSON清单、真实路径约束、Cordis依赖/卸载、失败回滚及实际bin启动/EOF专项4/4通过，清单纳入加密配置备份。见PRD/INFRA与packages/engine。
- [x] Git Hooks工程补齐：simple-git-hooks2.14.0+lint-staged17.6.3，受保护显式安装、禁止依赖自动写hook；本仓库已安装pre-commit，无提交/格式化现有暂存文件。临时真实Git专项1/1、版本门禁及CI YAML检查通过；新增4包为3MIT/1ISC，OSV同离线快照838包0公告。
- [x] 上一批Node24统一typecheck/lint/test82/82（0缓存）、build21/21（19缓存）通过；旧MSI未包含当批改动，已由顶部最新包重新打包验收。
- [x] 最新许可证复检878包0受阻；原七类许可与0BSD均已获用户批准，依据见spec/LICENSE-REVIEW.md。
- **阶段**：Phase 4 生产化
- **当前焦点**：[/] 继续全规格剩余验收；所有性能目标已按用户决定取消。当前MSI48.17MiB，许可证已通过，剩余签名、安全与外部环境验收。
- [x] 2026-12-01用户取消30MB安装包体积目标：已同步CONSTRAINTS/INFRA/SPEC，移出验收与阻塞项；保留体积记录及既有优化，停止仅为该目标补工具链或自编译Node。
- [x] 本批最终MSI：42,602,895字节（40.63MiB），SHA256 `47F30BE5FD66BEB43EF829AB51406DE7BC6E23933C421E1FBD245B0BCA0A051C`，NotSigned。通过保留的原生进程句柄确认打包主体退出0；只读解包后的Node24引擎空PATH通过两轮续聊、伪造历史拒绝、编辑分支、单删、向量库、WS断开及退出0。运行时125,721,311字节、5285文件；包含本批源码修复。未系统安装或对本包复做原生GUI验收。
- [x] 工具硬中断恢复：启动对外监听前单事务补确定尾部未知结果错误，保留已有结果、禁止重执行、幂等；非尾部腐坏不擅改。Node24存储6/6、真实硬杀重启续聊/同步1/1通过。备份失败固定脱敏事件与可重试3/3、日志1/1通过。
- [x] 可访问性复核：深浅主题文字/焦点强调色与白字填色分离，按钮正常6.29:1/悬停约7.90:1；统一可见焦点，窄屏背景inert、Tab循环、Escape按层关闭归还，宽屏非模态。专项及受影响回归12/12、截图/typecheck/根tsc/ESLint通过。追加修复浅色用户气泡白色焦点边界，宽窄真实键盘2/2通过，portal确认弹窗不受覆盖。
- [x] 配置契约对齐：完整MCP数组唯一ID校验（含停用项）专项1/1通过；CLI同步帮助/Rust1.90前提已纠正；用户批准的macOS最低13.5已统一Tauri与规格，保留官方Node24。
- [x] Changesets规格补齐：2.31.1固定组含private桌面包，21工作区及根/Cargo/Cargo.lock/Tauri版本门禁、打包和CI检查；实际版本保持0.1.0，未提交/升版/发布。Node24版本检查、真实release-plan/临时同步专项1/1、脚本ESLint及Release YAML门禁检查通过。新增83包按MIT/ISC/BSD核对，精确发行物spawndamnit MIT证据已接入；完整许可证834包仅原5项受阻，OSV同2026-11-30快照834包0公告退出0。
- [x] 本批Node24统一build21/21通过；最终typecheck/lint/test82/82（40缓存）通过；引擎真实子进程测试已明确依赖本包build，避免旧dist/并发构建竞态。
- [x] 宿主体积优化实测：保留全部功能与panic unwind，宿主21,245,952降至14,690,816字节；Release崩溃授权专项2/2通过。新MSI42,557,839字节（40.59MiB），打包退出0，SHA256 `723E096E241391FBFC43511CB60F564AE40DC498E91E7E569C73503F9D344114`，NotSigned；只读解包空PATH通过两轮聊天/拒绝伪造历史/分支/单删/存储/WS断开与退出0，运行时125,715,798字节、5285文件。原30MB目标已取消；未系统安装或对本包重复原生GUI验收。
- [x] 普通聊天权威历史与输入协议：HTTP/WS仅收本轮单条文本/图片user；引擎锁内读取持久历史，桌面/对比/CLI同步调整；空历史加载失败显示错误与重试，防迟到回执覆盖。引擎相关31/31、桌面专项17/17、宽窄Playwright6/6；Node24统一build21/21、typecheck/lint/test82/82（36缓存）通过。新暂存及实际MSI解包引擎空PATH两轮续聊与伪造历史拒绝均通过。
- [x] UI规格补齐：输入框随正文/宽度自动长高、160px封顶滚动与清空复位；仅当前流式助手显示光标，完成/停止/失败消失、减少动画时静止；system独立居中底色与本地化标签。宽窄Playwright2/2及截图检查、根tsc、定向ESLint通过；最新统一typecheck/lint/test82/82（19缓存）通过。包含本批UI的最终MSI打包退出0：42,615,183字节（40.64MiB），SHA256 `0C37226E00ED33A862F80A60C4B2D07F5077BAEC597E6A006760B89505DA8823`，NotSigned；只读解包空PATH两轮聊天、伪造历史拒绝、分支、存储及管道退出检查通过。原30MB目标已取消；未系统安装或原生GUI复验。
- [x] Node体积专项已取消：继续使用官方Node24，不再因原30MB目标补装ClangCL/NASM或进行自编译实验。
- [x] 本机源码安全复核与修复：非回环监听拒绝、同会话生成互斥、执行前角色权限复核、取消时工具结果配对、HTTP异常固定日志、完整更新限源/限时/限量。引擎专项15/15、Rust真实HTTP大小边界1/1、代码块复制失败Chrome1/1通过；RustSec/许可证及目录并发替换边界仍未关闭，详见 spec/DEPENDENCY-AUDIT.md。
- [x] Node24正式构建基线：官方24.23.0下载zip校验SHA256，暂存/打包脚本拒绝偏离.nvmrc，省略纯类型和已知源码映射；Node24下强制统一检查82/82、0缓存通过。Rust离线编译通过（保留原unused dependency/PDB警告）。
- [x] 本轮MSI打包退出码0，43,647,229字节（41.63MiB，较上一批少22.3%），SHA256 `2B3D201CC5CA04DF6C758399AFFF52E09C856E5A69A338760B2F4ECBCA741077`，NotSigned。只读解包后的Node24引擎在空PATH完成聊天/分支/单删/存储/WS断开及退出0；运行时125,712,459字节、5285文件。包含本轮安全与云同步v2改动，尚未系统安装或重做原生窗口验收。
- [x] 可运行的桌面聊天原型：`pnpm prototype` 无需密钥即可流式回显；Windows 原生窗口及重启恢复历史已验证。
- [x] Windows WebView2 原生 ProcessFailed 诊断已接入，仅保存固定失败类别、版本和系统，实时遵循诊断授权。Rust 离线编译及授权/撤销/脱敏专项测试 1/1 通过；macOS/Linux 接入待验。
- [x] Windows 原生故障注入：`pnpm.cmd prototype` 启动后，仅终止该宿主所属 renderer，收到 `renderer-exited` 报告；宿主仍响应，`/health` 返回存储就绪。将演示诊断关闭后终止该实例 browser，报告 SHA-256 保持不变。测试后宿主与引擎均已退出，19831 无监听；本次引擎就绪 1490 ms，界面首帧 5848 ms。
- **最近更新**：2026-12-01
- [x] 对话全文搜索：SQLite 参数化检索标题及消息正文，HTTP q 参数传递，侧栏防抖与撤销迟到请求；存储专项 3/3、API 专项 2/2、Chrome 宽窄屏 2/2 通过。
- [x] 引擎致命错误日志：初始化提前，固定来源先落盘；真实启动失败、未捕获异常与未处理拒绝验证退出码 1 且不含私密错误文本，连同轮转专项共 4/4 通过。
- [x] 宿主 tracing 文件日志与后台实际退出码：10 MB/5份/7天轮转，导出仅宿主命名空间；日志/导出专项 1/1，真实子进程生命周期 2/2 通过。Windows Rust 最终编译通过；桌面日志独立于引擎连接的 Chrome 用例 1/1 通过。
- [x] 窗口正常几何持久恢复已集成，负坐标、多屏变更、非法尺寸和原子替换专项 3/3 通过；新Windows解包版单屏跨启动恢复已验，多屏/DPI变更实机待验。
- [x] 补齐 Mod+K/Mod+,/Escape/Mod+Shift+R，保留 IME/弹层/编辑器行为；Chrome 宽窄屏 4/4、桌面类型/lint 通过。
- [x] 开机启动可选开关：Windows 仅当前用户自有启动项且路径带引号，写入后回读；演示模式不可修改。Windows Rust 编译、隔离后端/UTF-16专项 3/3、Chrome 4/4 通过；未修改本机真实启动项，macOS/Linux 与真实系统启动仍待验收。新增八个 crate 可选现有 MIT/Apache-2.0 白名单，详见 spec/DEPENDENCY-AUDIT.md。
- [x] 最近成功删除单步撤销：主库严格恢复、精确记忆快照、单槽令牌及失败保槽；只合并恢复项，保留后来新建/同步内容。SQLite 2/2、引擎 3/3、状态 2/2、完整侧栏宽窄 4/4、撤销键盘宽窄 2/2 通过。跨独立 WAL 的崩溃窗口仍存在，普通失败补偿已验证。
- [x] 侧栏断点补齐：800–1199 自动折叠，<800 抽屉，≥1200 展开；同区间保留手动选择。Chrome 跨断点专项 1/1 与中/窄/宽截图检查通过。
- [x] 设置七分类：分类切换保留草稿，关闭卸载密钥输入节点，原生 dialog 约束焦点；新增宽窄屏 2/2、既有受影响回归 18/18 通过。
- [x] 整条消息复制、真实时间/模型/token、消息/Markdown/草稿图片放大与减少动画：Chrome 宽窄屏 6/6 通过；图片 Escape 不终止底层生成，截图检查通过。
- [x] 本轮统一检查 `pnpm.cmd turbo typecheck lint test`：82/82 成功，35 项命中缓存。引擎构建与测试并行时出现一次 source map 读取警告，44 个引擎测试文件全部通过。
- [x] 侧栏统一右键/键盘/更多菜单：重命名、确认删除、置顶/取消、归档/恢复；归档可搜索及撤销删除，本周按本地周一与日历日期分组。菜单/DST/失败重试及原侧栏、撤销/快捷键共16个宽窄场景通过，截图检查与精确检测通过。
- [x] 历史用户消息编辑新分支与单条确认删除：服务端历史快照/角色继承、图片与工具配对检查，跨会话与流中删除保护；失败保草稿可重试。后端11/11、存储撤销2/2、前端状态5/5、消息操作与展示宽窄16/16通过，截图检查通过。跨库崩溃窗口仍存在；云同步跨轮删除见本轮完成项。
- [x] 本批统一构建21/21、`pnpm.cmd turbo typecheck lint test` 82/82成功（33缓存）。Rust最低版本按锁定Tauri声明改为1.90，补根stable工具链配置；本机1.100.1离线编译通过。
- [x] 新 Windows MSI 已生成并只读解包：56,201,820字节（53.60MiB），SHA256 `7E080E62D7F9EB637DE04DB7BED176A9571038D9F3459440EF09AA0F854A6D33`，仍NotSigned。随包引擎在空PATH通过聊天、编辑独立分支、原会话不变、单条删除、存储及管道关闭断开WS/退出0。打包日志报告Finished 1 bundle；PowerShell重定向将原生stderr记为错误并返回1，未将该包装退出码计作通过。
- [x] 新解包版原生生命周期：宿主53992/边车47540正常启动，Node无独立窗口；关闭主窗后健康与进程保持，实际托盘Quit使两者退出0且19831释放。宿主日志记录host-exiting、engine-stop-requested、engine-exited(code=0)；本次约191秒存活样本不证明旧版间歇问题已彻底消除。
- [x] 新解包版窗口跨启动恢复：设置外框(120,140,1080,760)，关闭保存逻辑尺寸1064×721；重启宿主28456准确恢复同一外框。随后恢复原几何，WM_QUIT清理宿主与边车60976，均退出0、端口释放。Windows单屏已验，多屏/DPI变更实机与其他平台仍待验收。
- [x] 云同步跨轮删除传播：SDK事件及SQLite事务、sync-cloud协议v2/原子快照/整轮串行、引擎上传锁与关联记忆补偿已实现。存储专项10/10、云同步源码33/33、引擎跨设备/补偿/并发5/5通过；旧格式拒绝、不推断历史删除，Gist竞写和两库崩溃窗口保留。详见 spec/INFRA.md、spec/CLI.md。
- [x] 本轮统一构建21/21；`pnpm.cmd turbo typecheck lint test --output-logs=errors-only` 82/82成功（53缓存）。首轮发现新测试依赖同毫秒写入的顺序断言，已改为验证恢复正文/元数据和现存消息顺序后通过。上一批MSI不含本轮同步改动。
- [!] 旧 MSI 解包实例复核：宿主 51784 仍活，边车 23136 已退出，19831 不可用。通过宿主仍持有的进程对象读取实际退出码 3221225786（0xC000013A / STATUS_CONTROL_C_EXIT）；微软定义为 Ctrl+C 控制事件终止。未发现 Application 1000/1001；触发来源未知。Windows spawn 已增加 CREATE_NO_WINDOW，编译和真实子进程专项通过，新发布版仍待复现验证。依据：https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-erref/596a1078-e883-4972-9bbc-49e60bebca55
- [x] Orca 重启恢复核验：原宿主仍在，原生 `IsIconic` 确认最小化；以不激活接口恢复后尺寸为 1296×839。通过原生设置再次重启边车，Windows 进程退出事件监控 25 秒未见退出，监控后进程与 `/health` 存储就绪仍正常；此前两次退出原因尚无证据定论。
- [x] 托盘菜单交互验收：用户授权前台并手动展开托盘后，实际右键读取宿主菜单；关闭主窗口确认 Visible=false 且宿主仍活，点击 Show Whikol Agent 后 Visible=true、非最小化；再次右键点击 Quit 后宿主 51784 退出，19831 无监听。退出码未取到；测试前边车已退出，本次不覆盖运行中边车回收验收。
- [x] 最新 MSI 解包版原生窗口：最大化后尺寸扩大且按钮变为还原，最小化后 `IsIconic=true`，不激活还原后恢复 1296×839。原生设置发起重启后新 Node 子进程启动，`/health` 返回存储就绪，界面恢复连接；未触碰模型密钥。
- [!] 发布版后台运行调查：旧版边车曾以 STATUS_CONTROL_C_EXIT 退出，触发来源仍未知；新包隐藏保活、托盘回收退出0及约191秒存活已验，尚不能证明间歇问题彻底消失。
- [x] Windows MSI 高压缩：采用 Tauri CLI 2.12.6 官方 WiX 模板，仅新增 `CompressionLevel="high"` 与许可/来源注释。同一旧安装内容重新链接由 61,662,882 降至 50,869,922 字节（约 17.5%）；只读解包后空 PATH 下聊天、存储及正常退出通过。
- [x] 最新源码执行 `pnpm.cmd package:desktop --bundles msi` 成功，生成 MSI 56,078,812 字节（53.48 MiB）；包含升级后的 SDK，不能直接把它与旧包的大小差异归因于压缩。只读解包后随包引擎空 PATH 烟雾检查通过，未执行系统安装，正式签名验收仍未完成；原30MB目标已取消。
- [x] macOS 原生诊断接入 Tauri `on_web_content_process_terminate`，报告固定运行时 `wkwebview` 与故障类别，复用授权与脱敏保存；不替换导航代理。CI 原生矩阵覆盖 Windows/Linux/macOS，YAML 校验通过。Windows Rust 离线编译、授权专项 1/1、全仓检查 82/82 通过；macOS/Linux 编译与真实事件尚未验证。
- [x] 按用户要求提供许可证逐项证据：`spec/LICENSE-REVIEW.md` 列出 npm 5 包与 Rust 25 crate 的精确版本、声明及原文链接，覆盖七类许可证；白名单未改，待用户审阅确认。
- [x] Linux WebKitGTK 原生进程终止监听已接入，共享实时授权及脱敏保存；Windows Rust 离线编译、授权专项 1/1、全仓检查 82/82 通过。新增 Linux/Windows 原生诊断 CI 矩阵且 YAML 解析通过；Linux 编译与真实故障事件尚未验证，macOS 接入仍待完成。
- [x] Zod 4.6.7、OpenAI SDK 6.49.0、Gemini SDK 1.52.0 迁移完成；字符串字典改用显式键 Schema，凭据增量命令改用 `partialRecord`。真实边车管道验证单厂商启用/撤销、非法厂商及多余元组项拒绝、凭据不写日志。全仓构建 21/21、类型/lint/测试 82/82 通过。
- [x] 同一 OSV 离线快照扫描 751 包，退出码 0，未报告 npm 公告；不代表最新在线公告与 Rust 审计通过。许可证全检 751 包仍有 5 项白名单受阻，详见 `spec/DEPENDENCY-AUDIT.md`。
- [x] KaTeX/uuid 安全修复：所有 KaTeX 统一 0.19.1，gaxios 的 uuid 升为 11.1.1。同一 OSV 快照扫描 735 包，仅剩 Zod 一条公告。全仓检查 82/82、桌面生产构建、公式资源限制回归与 gaxios multipart 真实本地 HTTP 验证通过；详情见 `spec/DEPENDENCY-AUDIT.md`。
- [x] 本轮全仓检查：`pnpm.cmd turbo typecheck lint test` 通过，82/82 任务命中缓存；Windows PowerShell 使用 `.cmd` 入口避免脚本执行策略阻止启动。
- [x] 云适配器功能对账：Claude、OpenAI、DeepSeek、Gemini 四个包强制重跑测试；7 个源码用例通过（编译副本亦通过）。`spec/FEATURES.md` 已区分适配器实现与真实服务验收。
- [x] SQLite 选型已确认：保留 `node:sqlite`；工程约束、规格和最低 Node 22.16.0 已统一，新增 `.nvmrc` 24。打包排除 Drizzle 未使用的 `better-sqlite3` 可选驱动；189 包暂存资源在空 PATH 下通过聊天、存储、WebSocket 关闭及正常退出检查。全仓检查 82/82 实际重跑通过（无缓存）。
- [x] PRD 1.5 Windows 原生调试版演示模式：修复宿主初始化 Rustls 加密后端前构建 HTTP 客户端导致的 panic。两次实测引擎通过 `/health` 并确认存储就绪，分别为 1,404 ms 和 1,419 ms（历史诊断样本）。
- [x] Windows 原生调试窗口首帧：`pnpm prototype` 两次收到 `startup_ui_ms`，分别为 49,564 ms（期间 Vite 新增依赖预构建并重载）和 2,548 ms（再次启动）。对应引擎就绪为 1,428 ms 和 1,436 ms。调试宿主可独立诊断 Ready 和 WebView 导航阶段；全仓检查 82/82。
- [x] Windows 开发版首屏：Vite 显式预构建 Tauri Shell 依赖。用 `--force` 重建隔离缓存后，元数据确认 Shell 已优化，未出现 Shell 迟发现或重载；该次原生首帧为 10,720 ms，引擎就绪为 1,422 ms。全仓检查 82/82。
- [!] 签名发布包安装与启动：本机现有 Windows MSI 的 Authenticode 状态为 `NotSigned`；待正式签名安装包提供后，核验签名、安装及正常启动，不测量耗时。
- [x] Windows 发布版离线启动：用 WiX DTF 只读解包未签名 MSI，从解包目录启动，无需 Vite。两次宿主首帧为 950 ms 和 390 ms，引擎就绪为 1,921 ms 和 1,398 ms；第二次验证了本机 HTTP 流式演示回复和存储就绪。未安装 MSI，签名包验收仍受阻。
- [x] 发布版启动指标：本地引擎设置显示两项宿主计时，缺失样本标记为「未测得」。Chrome 宽窄屏 2/2（模拟宿主 IPC），全仓类型检查、lint 和测试 82/82；安装后实测步骤见 `spec/INFRA.md`。
- [x] 重启后重新读取模型列表；选中模型失效时切回自动路由，保留会话和路由策略，并通知偏好同步恢复。全仓类型检查、lint 和测试 82/82；原生 IPC 联动待实机验收。
- [x] PRD 1.5 就绪计时已实现：宿主记录初始边车首次通过 `/health` 的 `startup_engine_ms`，与 WebView 首帧分开。Rust 离线编译通过，全仓类型检查、lint 和测试 82/82。
- [x] 桌面设置提供本地引擎状态和手动重启，聊天生成期间禁用重启，恢复就绪后刷新模型和会话。真实 Chrome 宽窄屏两项通过（模拟 Tauri IPC 和 HTTP）；原生窗口发起重启仍待实机验收。
- [x] Windows Rust 专项测试使用真实 Node 子进程，验证两次并发替换、退出时回收当前进程、退出后拒绝再次启动。全仓类型检查、lint 和测试 82/82；原生窗口和 IPC 交互仍待实机验收。
- [x] 边车停止与替换在同一把锁内执行，停止失败保留旧进程句柄，宿主退出后拒绝排队的重启。更新器沿用同一停止逻辑。Rust 离线编译和全仓类型检查、lint、测试（82/82）通过；原生并发重启待实机验收。
- [x] 宿主边车状态同时检查所管理的子进程与本机 `/health` 回执，回执需确认存储就绪；探测不经代理或重定向。Rust 离线编译通过，全仓类型检查、lint 和测试任务 82/82；原生窗口就绪耗时仍待复测。
- [x] 宿主管道关闭时，边车停止接入新连接并主动断开打开的 WebSocket。Windows 打包暂存测试保留一条打开的连接，验证连接关闭且边车以状态码 0 退出；全仓检查 84/84。
- [x] Windows 宿主异常退出：桌面模式下 stdout 断管 `EPIPE` 不再抢占 stdin EOF 的正常清理。强制结束原生调试宿主后，边车以状态码 0 退出，`/health` 不再响应；引擎构建 19/19，全仓检查 82/82。
- [x] 桌面宿主主动退出或重启时关闭边车控制管道，最多等待两秒再终止。Windows 打包暂存边车在空 PATH 下完成真实 HTTP 聊天及存储检查，收到管道 EOF 后以状态码 0 退出。Rust 编译检查通过，全仓任务 84/84；原生托盘退出交互仍待实机验收。
- [x] 桌面断流后撤回未完成回复、显示错误并重新读取已保存的会话。回归验证下一轮不携带残片，迟到的历史不会覆盖新回复。全仓构建、类型检查、lint 和测试共 84/84 项任务通过。
- [x] 模型流缺失完成标记时返回错误，不保存当轮助手消息或执行当轮工具。HTTP 与 SQLite 回归验证用户提问保留、工具未执行。全仓构建 21/21，类型检查、lint 和测试及前置任务 82/82。
- [x] Gemini 同名并行工具调用各自保留标识，续聊按标识恢复函数名并区分成功与失败。SDK 夹具验证结果逆序返回，全仓构建、类型检查、lint 和测试 84/84；真实 Gemini 服务待验。
- [x] 发布目录要求 Windows MSI、两个 macOS 架构各自的 DMG 与更新包，以及 Linux DEB 与 AppImage；缺包、重复包或缺更新签名时停止。四目标本地清单用例通过，真实发布仍待验。
- [x] 发布工作流在上传前验证 MSI 的 Authenticode 签名与签名者指纹，以及 macOS 应用签名、公证票据和 Gatekeeper 检查。已验证任务顺序；正式证书签名产物待线上验收。
- [x] 发布草稿要求同一标签的四目标构建及依赖审计成功。本地解析两份工作流验证任务依赖；未触发线上发布。
- [x] Claude 和 OpenAI 的续聊请求均保留工具调用标识、参数和结果，已通过 SDK 请求断言。全仓构建、类型检查、lint 和测试共 84/84 项任务通过。
- [!] PRD 1.3 云模型多轮验收入口为 pnpm verify:cloud claude openai；当前环境缺少密钥与模型名，未发送在线请求。
- [x] 模型健康探测等待完成事件，完整流、空流及首片后异常均有回归覆盖。全仓构建、类型检查、lint 和测试及前置任务 84/84。
- [x] Windows 原生关闭行为：调试版演示模式向主窗口发送 `WM_CLOSE` 后，窗口隐藏、原宿主仍运行，`/health` 确认存储就绪；再次启动时第二实例正常退出，原主窗口句柄恢复可见。托盘菜单「退出」仍待实测。
- [x] Windows 原生直接退出：独立应用标识的演示配置关闭托盘保留后，`WM_CLOSE` 使宿主以状态码 0 退出。边车记录正常关闭，原进程已退出且 `/health` 不再响应。
- [x] 引擎关闭时先注销业务插件，再释放 Cordis 根作用域。已验证同名重载、两次注销及根资源清理。全仓类型检查、lint 和测试及前置任务 82/82。
- [x] A2A 卡片支持公开 RPC 地址。真实 HTTP 代理下客户端发现、提交和获取模型回复成功，引擎 A2A 三项用例通过。第三方服务待验。
- [x] 桌面主题和语言逐字段同步，已用两份 SQLite 库和本地 WebDAV 验证。路由和工具配置变更生成加密备份，通过恢复、防篡改及拒绝覆盖检查。
- [x] Node 引擎崩溃诊断默认关闭，四次真实启动异常仅在授权发送时送达一份报告。Rust 宿主 setup 后的 panic 已通过三个子进程验证本机记录与撤销，Windows WebView2 原生 renderer 退出事件与撤销授权已实测；macOS/Linux 待接入。
- [x] 社区市场原型提供 GitHub 目录、PR 校验、桌面搜索、角色和工作流导入、声明式插件安装与卸载。三个示例均通过目录校验，宽窄屏交互已验。目录合入 main 后仍需线上验收。
- [x] 插件工具权限支持逐项撤销及恢复。HTTP 测试验证撤权后使用旧清单无法执行，SQLite 重开后仍被拒绝。桌面保存、失败回滚及浏览器只读通过两项 Playwright 测试。
- [x] SQLite 主库与记忆库可分别每日备份、导出、恢复。已从真实备份恢复编辑后的记忆并通过向量检索验证。
- [x] 引擎日志写入文件和标准输出，单文件 10 MB，最多五份，保存七天。设置提供导出，文件轮转与真实引擎导出已验证，原生窗口下载待验。
- [x] Windows x64 MSI 生成并用 WiX DTF 只读解包。提取的随包 Node 与引擎在临时数据目录通过健康及模型列表检查。安装包大小 64,108,973 字节，仅保留历史体积记录，原30MB目标已取消。系统安装、macOS 与 Linux 安装包待验。
- [x] Windows 打包裁剪：排除 `better-sqlite3` 编译输入，暂存目录减少 10,119,298 字节，保留运行入口和许可证。空 PATH 下聊天、存储和退出检查通过；全仓检查 82/82。新 MSI 为 61,662,882 字节。
- [x] Windows安装包体积目标已由用户取消；当前实际MSI40.63MiB，保留已验证裁剪及高压缩。
- [x] Windows CAB 压缩复测：当前 MSI 的嵌入 CAB 为 MSZIP。用系统 `makecab` 对同一 `node.exe` 单独打包，MSZIP 为 38,530,303 字节，LZX（21 位窗口）为 29,754,629 字节。未修改发布配置，也未将单文件结果计作整包体积。
- [x] INFRA 可选性能诊断（历史实现，不设验收要求）。Windows 原型单次首次渲染 1239 ms，查询会话后 Drizzle 计数增至 2。首个文本分片、插件就绪耗时及 RSS 通过引擎 HTTP 用例。指标边界见 `spec/INFRA.md`。
- [x] WebDAV、Secret Gist、S3 均可通过正常引擎和 CLI 手动同步。已验收本地模拟服务及并发保护。Gist 在提交前复查，最后一次读取与提交之间仍存在竞写窗口。配置见 `spec/CLI.md`，真实云端联调待验。
- [x] PRD 4.1 许可证验收：此前5项白名单阻塞已获批准；最新984个锁包0受阻，Rust许可证检查已通过，安全公告独立阻断。
- [x] 发布端生成差分，客户端重建安装包并校验签名，失败时回退到完整包。Node 编码器与 Rust 重建交叉测试通过。正式签名跨版本安装待验。
- [x] 侧栏新建、切换、重命名与删除已在 Chrome 宽窄屏验收。删除当前会话后载入下一条历史，删除失败保留原记录。系统窗口与托盘交互待实机验证。
- [/] 全规格验收。剩余工作包括真实模型与发布联调、社区目录上线、正式签名跨版本安装、WebView 崩溃诊断及安全审计。
- [x] PRD 1.2 缺少依赖时报告插件名与服务名，补齐服务后可同名重试。全仓构建 21/21，类型检查、lint、测试及前置任务 82/82。
- [x] PRD 1.6 浏览器交互。真实 Chrome 在 1280×800 和 390×844 下通过新建、切换模型、流式代码和刷新恢复，两项用例使用隔离的内存引擎夹具。
- [x] 已验证主库快照覆盖 WAL 数据、并发发布及恢复到新路径，操作见 `spec/INFRA.md`。路由及工具配置恢复操作见同文档。
- [x] 密钥轮换及移除通过本机 SDK 请求、重启和 Stronghold 重开验证。旧版明文在用户解锁并成功迁移后清除。
- [x] 正常桌面模式通过 Stronghold 与私有管道即时启用云 Provider。已验证保险库重开、错误密码及引擎收到凭据后的模型注册，真实云端回复待验。
- [x] 已接入 Ollama 模型发现与可选 GGUF 文本推理，两条路径均已用 Windows 发行引擎完成真实模型对话。
- [x] 工作流画布默认打开「输入回显」，预填可编辑的任务目标。真实引擎返回输入原文并完成两个节点，全仓 82 项检查通过。
- [x] 4.1 Vitest 升至 4.1.12，锁文件不再包含 Tinypool。OSV 复扫确认 4 条开发依赖公告均已消除，全仓 82 项检查通过。
- [x] 4.1 引擎及 MCP SDK 的 HTTP 适配器已升级至 2.1.11。OSV 复查确认 GHSA-rmxm-3fg6-px4f 已消除，全仓类型检查、lint、测试共 82 项通过。
- [x] 4.1 桌面更新检查、签名安装与四目标发布清单实现。配置见 `spec/INFRA.md`。
- [ ] 4.1 差分传输与真实安装包跨版本升级。
- [x] 4.1 S3 手动同步。入口为 `pnpm whikol sync`，配置见 `spec/CLI.md`。真实 SQLite 与模拟 S3 已验证签名、并发冲突和事务导入。全仓构建、类型检查、lint 和测试共 84 项通过。真实存储桶待联调。

---

## 里程碑总览

| 阶段                 | 状态    | 说明                                                                |
| ------------------ | ----- | ----------------------------------------------------------------- |
| Phase 0: 需求澄清与规格文档 | `[x]` | `/spec/*`、`AGENTS.md`、`PROGRESS.md` 已就绪                           |
| Phase 1: 核心骨架（MVP） | `[x]` | Monorepo + Cordis 内核 + Claude/OpenAI + Tauri + Chat UI + SQLite   |
| Phase 2: 核心能力扩展    | `[x]` | DeepSeek/Gemini/本地模型 + MCP + 路由 + 对比视图 + Agent 角色 + i18n          |
| Phase 3: 高级编排与生态   | `[x]` | 多 Agent 协作/辩论/工作流 + RAG 记忆 + CLI + 插件热重载 UI                       |
| Phase 4: 生产化       | `[/]` | 自动更新、多平台签名、云同步、A2A 与安全审计；剩余问题见 [依赖审计](./spec/DEPENDENCY-AUDIT.md) |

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

- [x] SQLite 驱动冲突已由用户决策解决：统一 `node:sqlite`，使用 Drizzle `sqlite-proxy`，最低 Node 22.16.0。
- [!] 四家云模型与云同步的线上验收仍需测试凭据、模型名和云同步配置。
- [!] 正式签名、多平台安装与跨版本更新：需签名证书、发布环境及前后两个正式版本；当前本机 MSI 未签名。
- [!] 安全门槛未通过（许可证已通过）：详情见 `spec/DEPENDENCY-AUDIT.md`；不得将发布工作流存在视为审计通过。
- [x] 原Windows MSI小于30MB验收项已取消，不再作为阻塞；当前实际体积见顶部产物记录。
- [ ] 社区目录上线与 macOS/Linux 原生托盘菜单仍待实际环境验收。Windows 托盘和第三方 A2A SDK 双向互通已验。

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

