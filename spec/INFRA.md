# INFRA — 部署、托管、CI/CD、监控方案

## 部署模型

2026-12-02最新Windows x64 MSI：SHA256 `C2BE10A2EF39E3FEC00806C85F87DD2FE6E00E1C80E4C734CF3F77B9700992F2`，NotSigned，打包退出0。随包Node24及 `node-llama-cpp@3.22.4` 已通过空PATH原生加载与完整引擎冒烟；DTF只读解包后实际GGUF两轮推理、历史与EOF退出0。包含官方win-x64/win-arm64 CPU包，无CUDA/Vulkan；不随包提供模型，不允许运行时下载或编译原生库。未系统安装，签名及其他平台待验。

2026-12-01最新Windows MSI为50,554,702字节（48.21MiB），SHA256 `1E4DD5D5C693A84265BB58CAB684D254C6A8598151D41FF75B0F2D1F2E65A5E7`，NotSigned；TypeScript+tsx打包退出0。解包runtime149,314,134字节/5325文件，构建内空PATH引擎完整冒烟通过。包含前端和云SDK、tiktoken WASM及MCP按需加载；原生可见设置页工作集487,448,576字节（历史诊断样本）；未系统安装，正式签名与其他平台仍待验。

前端页面使用React Router HashRouter（`#/workflow`等），刷新和前进/后退保留页面，不要求本机HTTP服务器提供路由回退。设置使用shadcn/Radix共享组件，桌面构建资源包含其完整MIT授权；画布使用@dnd-kit处理指针及键盘移动。

上下文预算使用本地tiktoken 1.0.22 WASM：仅官方映射精确模型名使用相应编码，并按有限编码种类缓存；未知/缺失模型使用UTF8字节估算，不猜别名或前缀。特殊标记作为用户字面内容分词，WASM故障直接失败。JSON文本分词后仍保守预留协议、每图4096及输出token，总量超过模型窗口80%时执行原历史压缩策略；这不是厂商最终计费统计。暂存资源需保留tiktoken WASM及编码资源。

**桌面端本地部署** — 用户下载安装包，所有运行在本机完成。无需服务端。

macOS 安装包最低系统版本为 13.5，Tauri `bundle.macOS.minimumSystemVersion` 与随包官方 Node 24 保持一致；真实安装与启动仍需 macOS 发布环境验收。

### 受信本机Cordis插件

显式设置 `WHIKOL_PLUGINS_CONFIG`，例如以下清单（`directory` 相对清单位置解析）：

```json
{
  "directory": "./plugins/installed",
  "plugins": [
    { "name": "my-provider", "entry": "my-provider/index.mjs", "config": {} }
  ]
}
```

入口默认导出Cordis函数/类或含 `apply` 的组件对象，依赖声明使用 `inject`，清理使用Cordis作用域；启动按清单顺序等待就绪，对外监听前完成。校验整份清单的唯一名称与真实路径，拒绝绝对入口、穿越及符号链接逃逸；加载失败撤销本批插件并使启动失败。清单接入现有加密配置备份，模块代码不进入配置备份。

该入口执行用户信任的本机JavaScript，拥有引擎进程权限，并非代码沙箱。默认不扫描目录、不下载或安装远程模块；社区声明式工具目录与此入口分离。模块自身的顶层副作用不能由Cordis撤销，资源应在组件作用域内注册和清理。

```
用户本机
├── Tauri 桌面应用（Rust 进程）
│   └── WebView（React UI）
├── 微内核引擎（Node.js sidecar 进程）
│   ├── Cordis 内核 + 插件
│   ├── HTTP Server (127.0.0.1:19831)
│   └── WebSocket Server
├── MCP Server 进程（按需启动）
├── SQLite 数据库文件
└── 用户配置 & 插件目录
```

---

## 目录结构（运行时）

### Windows

```
%APPDATA%/com.whikol.agent/
├── config/
│   ├── settings.yaml         # 用户配置
│   └── providers.yaml        # Provider 密钥配置（加密）
├── data/
│   ├── whikol.db             # SQLite 主数据库
│   ├── whikol-vec.db         # 向量数据库
│   └── backups/              # 自动备份
├── plugins/
│   ├── installed/            # 已安装插件
│   └── cache/                # 插件缓存
├── logs/
│   ├── engine.log            # 引擎日志
│   └── app.log               # 应用日志
└── stronghold/               # 加密密钥存储
```

### macOS

```
~/Library/Application Support/com.whikol.agent/
└── （结构同上）
```

### Linux

```
~/.config/whikol-agent/       # 配置
~/.local/share/whikol-agent/  # 数据
~/.cache/whikol-agent/        # 缓存
```

---

## CI/CD

### 仓库托管

- **平台**：GitHub
- **分支策略**：
  - `main` — 稳定分支，保护规则，仅通过 PR 合入
  - `develop` — 开发分支，日常合入
  - `feature/*` — 功能分支
  - `release/*` — 发布分支
  - `hotfix/*` — 紧急修复

### CI 流水线（GitHub Actions）

```yaml
# .github/workflows/ci.yml
name: CI
on: [push, pull_request]

jobs:
  lint:
    # ESLint + Prettier 检查
    
  typecheck:
    # tsc --noEmit 全量类型检查
    
  test:
    # Vitest 单元测试 + 覆盖率
    
  build:
    # turbo build 全量构建验证
    
  e2e:
    # Playwright E2E 测试（仅 PR 和 main）
    matrix:
      os: [ubuntu-latest, windows-latest, macos-latest]
```

### 发布流水线

运行 `pnpm package:desktop --bundles msi` 可生成本机 Windows 包。发布流水线使用同一入口，在目标架构生成 Node、生产依赖和 sqlite-vec 的独立资源树。打包前用随包 Node 在空 PATH 和独立数据目录中验证聊天及向量库。

```yaml
# .github/workflows/release.yml
name: Release
on:
  push:
    tags: ['v*']

jobs:
  build-desktop:
    strategy:
      matrix:
        include:
          - os: windows-latest
            target: x86_64-pc-windows-msvc
            artifact: .msi
          - os: macos-latest
            target: aarch64-apple-darwin
            artifact: .dmg
          - os: macos-latest
            target: x86_64-apple-darwin
            artifact: .dmg
          - os: ubuntu-latest
            target: x86_64-unknown-linux-gnu
            artifact: .deb, .AppImage
    
    steps:
      - Checkout
      - Setup Node.js + pnpm
      - Setup Rust
      - Install dependencies
      - Build frontend (Vite)
      - Build engine (esbuild)
      - Build Tauri (cargo tauri build)
      - Code sign (platform-specific)
      - Upload artifacts
  
  publish:
    needs: build-desktop
    steps:
      - Create GitHub Release
      - Upload all platform artifacts
      - Update update manifest (Tauri updater)
```

### 版本管理

- **语义化版本**：MAJOR.MINOR.PATCH
- **工具**：Changesets 2.31.1（适配 pnpm 9），通过 `pnpm changeset` 记录变更，`@whikol/*` 固定组含私有桌面包；不自动提交或发布。
- **正式版本准备**：显式运行 `pnpm version:packages` 才更新工作区版本和 changelog，再同步根 package、Cargo.toml/Cargo.lock 根包及 Tauri 版本、刷新 pnpm 锁文件。接入工具不执行版本提升，当前仍为 0.1.0。`pnpm version:check` 在打包、普通 CI 及 Release CI 前校验全部版本，标签构建还须匹配 `v<版本>`；`pnpm version:sync` 只用于已确认的原生版本同步。
- **发布节奏**：
  - 补丁版本：每周（bug fix）
  - 次要版本：每 2-4 周（新功能）
  - 主要版本：按里程碑（Breaking Changes）

---

## 自动更新

- Windows MSI 使用 `apps/desktop/src-tauri/wix/main.wxs`，源自 Tauri CLI 2.12.6 官方模板，仅增加 `CompressionLevel="high"` 及来源/许可注释。升级 CLI 时需核对模板差异，避免遗漏上游安装逻辑。该压缩方式保留完整 Node 与引擎；实际体积仅作产物记录，不设验收目标。

- 桌面设置支持自动、手动和关闭。自动模式在启动时及每六小时检查，安装前显示版本并要求确认。
- 发布版从 GitHub Releases 的 `CatWhiteKo/whikol-agent/releases/latest/download/latest.json` 检查更新。客户端需要能够匿名读取清单和下载包。
- 发布标签必须与 `tauri.conf.json` 版本一致，例如版本 `0.1.0` 对应 `v0.1.0`。在 GitHub Actions Variables 设置 `WHIKOL_UPDATER_PUBLIC_KEY`，Secrets 设置对应的 `TAURI_SIGNING_PRIVATE_KEY` 及其密码（如有）。
- 正式标签上传前：Windows 验证 MSI 的 Authenticode 状态及签名证书指纹；macOS 验证应用签名、公证票据及 Gatekeeper 执行许可。缺少平台签名配置或校验失败时停止。
- 四个目标均构建成功后，发布作业核验每个包的签名与签名版本，核对每个目标的手动安装文件（MSI、DMG 或 DEB）及对应平台的更新包均齐全且唯一，再汇总清单并上传草稿。将草稿发布为可访问的正式版本后，已安装的客户端才能检查到它。
- 创建 GitHub Release 草稿前，必须通过当前标签的桌面构建矩阵、npm 许可证检查、OSV 扫描和 Rust 许可证与安全公告检查。
- 发布作业将上一正式版同平台安装包与新版做内容分块，较小的差分文件随完整包发布。客户端首次更新会缓存完整签名包。下次更新时，匹配源版本和基准 SHA-256 后下载差分，重建完整安装包并校验 Tauri 签名和签名版本。差分不可用或校验失败时回退到完整签名包。真实发布版本间的安装与重启仍需发布环境验收。

---

## 监控与日志

### 日志系统

| 组件 | 日志库 | 输出 |
|------|--------|------|
| 引擎 | pino | 文件 + stdout |
| Tauri | tracing (Rust) | 文件 |
| 前端 | console + 上报 | 引擎 HTTP |

前端通过 `POST /diagnostics/frontend-events` 仅上报 `runtime-error` 或 `unhandled-rejection` 固定kind。入口严格拒绝额外字段、限制1KiB并沿用本机Host/Origin保护，成功202；引擎仅写固定事件，不接收异常正文、堆栈、URL或用户内容，也不发送第三方。浏览器默认console保留；前端每类10秒一次、最多一个在途请求、5秒超时，无自动重放，离线/异常不会递归制造未处理拒绝。

```typescript
// 日志级别
const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  transport: {
    targets: [
      { target: 'pino/file', options: { destination: logPath } },
      { target: 'pino-pretty', options: { colorize: true } }  // dev only
    ]
  }
})
```

### 日志轮转

- 单文件最大 10MB
- 保留最近 7 天 / 5 个文件
- 用户可在设置中导出日志（用于 bug 报告）

引擎在加载配置前初始化文件日志，启动失败、未捕获异常、未处理拒绝、输出管道故障和关闭失败分别记录固定 fatal 事件；异常文本、路径、密钥和用户内容不落盘。写入顺序为本机文件先于 stdout，不依赖崩溃报告授权。

每日SQLite备份失败只记录固定history/memory失败事件，不传递原始异常、路径或数据库内容。独立存储插件默认诊断也只输出固定文本；失败不推进当天完成标记，下分钟仍可重试。配置备份失败同样保留固定事件。

Tauri 使用独立 `tracing` Subscriber，在当前配置的 `logs/host-*.jsonl` 保存固定生命周期事件、版本、时间、PID 和实际退出码，按上述规则轮转。后台每 250 毫秒观察所管理子进程，即使窗口隐藏也会记录退出；查询、重启和宿主退出共用一次性退出标记，不自动重启或推断退出原因。设置中的「导出桌面日志」通过原生 IPC 导出这些文件，不依赖引擎连接；原始标准错误和异常内容不写入该日志。

Windows 边车使用 `CREATE_NO_WINDOW` 启动，避免 GUI 应用额外创建 Node 控制台。旧发布版仍持有的已退出边车对象实测返回 `0xC000013A`，微软将其定义为 [STATUS_CONTROL_C_EXIT](https://learn.microsoft.com/en-us/openspecs/windows_protocols/ms-erref/596a1078-e883-4972-9bbc-49e60bebca55)；该值指示 Ctrl+C 控制事件终止，不能据此确定触发者。后台窗口标志的编译与进程管理测试已通过，是否消除原生运行中的复现仍需新包实测。

### 崩溃报告（P3）

- 设置默认关闭。用户可选择仅保存在本机，或授权发送到当前 Sentry 接收端。更换接收端需重新授权。覆盖 Node 引擎启动失败、未捕获异常和未处理的 Promise 拒绝。Rust 宿主在 Tauri setup 后捕获 panic，每次读取同一诊断偏好。授权后在当前配置的 diagnostics/latest-host.json 保留最近一次版本、系统及模块行列，宿主报告仅存本机。Windows WebView2 通过原生 ProcessFailed 事件记录浏览器、渲染器、子帧、GPU 退出或渲染器无响应，只保存固定类别、版本和系统至 diagnostics/latest-webview.json。每次事件重新读取授权，默认关闭；send 模式下该原生报告仍仅保存本机。授权与脱敏字段测试通过。Windows 原生演示实例终止 renderer 后收到 renderer-exited 报告，宿主与独立引擎保持运行；撤销授权后终止 browser，报告哈希不变。Linux 已接入 WebKitGTK 原生 web-process-terminated 信号，固定记录崩溃、内存超限、API 终止或其他类别，沿用同一授权与本机保存策略；本机 Windows 编译和授权专项通过，Linux 编译与真实事件待 CI/实机验证。macOS 通过 Tauri 原生 on_web_content_process_terminate 钩子记录 renderer-terminated，运行时标识为 wkwebview，沿用同一授权和本机保存逻辑，不替换 WKNavigationDelegate。CI 已增加 Linux/Windows/macOS 原生诊断检查矩阵；Linux/macOS 编译与真实事件待各平台验证，尚未运行线上作业。
- 报告仅保存版本、操作系统、脱敏后的模块名与行列号。
- **不包含**：对话内容、API 密钥、个人数据

### 可选性能诊断（非验收项）

2026-12-01 用户取消全部性能指标要求。现有诊断仅在排查问题时按需使用，不要求例行采集、测量、性能专项测试或达标。

本地引擎提供 `GET /diagnostics/performance`。其中 `rssBytes` 表示当前进程内存，`firstText` 从引擎开始执行聊天计时至首个非空文本分片，`pluginReady` 从插件加载计时至就绪，`sqliteQuery` 覆盖经 Drizzle 代理的数据库操作。耗时返回样本数、均值、最大值及最近值，单位为毫秒。宿主的 `get_engine_status.startup_ui_ms` 从 Rust 的 `run()` 入口计时至首次 React 提交后的绘制机会及 IPC 回执。

`get_engine_status.startup_engine_ms` 从同一宿主入口计时至初始边车首次通过 `/health` 且存储就绪。成功时标准错误输出 `Whikol startup_engine_ms=<毫秒>`。初始子进程退出、被替换或十秒内未测得就绪时保持空值。

调试宿主记录 `Whikol startup_host_ready` 和 `Whikol startup_webview=Started|Finished`，用于区分宿主初始化、主窗口导航和首帧回执。Vite 预构建与重载会计入开发版首帧样本。

Windows 发布验收：确认 MSI 的 Authenticode 签名及签名者指纹，安装后确认应用能正常启动、引擎就绪并显示界面。无需测量耗时。

| 指标 | 测量方式 |
|------|---------|
| 启动时间 | 从进程创建到 UI 渲染完成 |
| 首 token 延迟 | 从发送请求到收到第一个 token |
| 插件加载时间 | 单个插件 load → ready |
| 内存占用 | 引擎 RSS 用于组件诊断；按需检查宿主、引擎及完整 UI 子进程树的 RSS/WorkingSet，注意共享页可能重复计数 |
| SQLite 查询耗时 | Drizzle 日志 |

---

## 安全基础设施

Windows 当前本机 MSI 基线为 Node 24.23.0，42,602,895字节（40.63MiB），SHA256 `47F30BE5FD66BEB43EF829AB51406DE7BC6E23933C421E1FBD245B0BCA0A051C`，未签名。`package-desktop.ts` 与 `stage-engine.ts` 在写入前按 `.nvmrc` 拒绝非 24.x；第三方复制仅排除类型包、声明和已知源码映射，保留许可证、Worker、WASM 和原生资源。解包实际运行时为空 PATH 烟雾验证通过，大小125,712,459字节、5285文件；先前基线180,727,012字节、11226文件。未删除用户数据或执行系统安装。

用户于2026-12-01取消全部性能目标（含安装包体积）；不再作为未完成验收或发布阻塞项。继续使用官方Node24，停止仅为性能达标开展的专项工作。以下为历史测量记录，保留已验证的高压缩、运行时裁剪和Rust优化。

Rust Release 已设置 `opt-level = "z"`、`lto = "thin"`、`codegen-units = 1`、`strip = "debuginfo"`，保留 `panic = "unwind"` 和现有崩溃诊断。`cargo build --release --offline --locked --features tauri/custom-protocol` 实测宿主由21,245,952降至14,690,816字节，SHA256 `2890D1B480017558FA6EFBA6DB95ED6C6D33F28C4158516C2BFE735D264DF275`；Release崩溃授权专项2项通过。随后实际打包退出0：MSI 42,557,839字节（40.59MiB），SHA256 `723E096E241391FBFC43511CB60F564AE40DC498E91E7E569C73503F9D344114`，未签名。只读解包后的实际引擎在空PATH完成两轮续聊、拒绝伪造历史、编辑分支、单删、向量库与宿主管道关闭清理；运行时125,715,798字节、5285文件。未系统安装或重复原生GUI验收。

本批UI补齐后再次打包退出0，最终MSI 42,615,183字节（40.64MiB），SHA256 `0C37226E00ED33A862F80A60C4B2D07F5077BAEC597E6A006760B89505DA8823`，NotSigned。只读解包实际引擎空PATH烟雾检查通过；UI宽窄专项2/2与截图检查通过。未系统安装或对本包执行原生GUI复验。

本批工具硬中断恢复、可访问性及配置修复后的MSI已通过保留原生进程句柄确认打包主体退出0；只读解包空PATH烟雾检查通过，运行时125,721,311字节、5285文件。当前最终包40.63MiB；未执行系统安装或本包原生GUI复验。此前包装进程空/未返回退出码的构建不计作退出码通过。

Node体积实验已取消，未补装ClangCL/NASM、未自编译运行时。此前查阅的关闭预生成代码缓存/启动快照及Windows LTO仅为未执行方案，不作为当前构建要求。依据：[configure.py](https://github.com/nodejs/node/blob/v24.23.0/configure.py)、[Windows构建前提](https://github.com/nodejs/node/blob/v24.23.0/BUILDING.md#windows-prerequisites)。

| 层面 | 措施 |
|------|------|
| **密钥存储** | Tauri Stronghold（Rust 端加密存储），不存明文 |
| **进程隔离** | 引擎 ≠ UI ≠ MCP Server，各自独立进程 |
| **CSP** | WebView 严格 Content Security Policy |
| **IPC 安全** | Tauri IPC 白名单，仅暴露必要命令 |
| **代码签名** | 发布包全平台签名 |
| **依赖审计** | `pnpm audit` + Dependabot 自动 PR |
| **供应链** | lockfile 锁定，Renovate 自动升级 + CI 验证 |

`dependency-audit.yml`提供独立 `javascript-audit` 作业，冻结安装后执行 `pnpm audit --audit-level high`，失败直接阻止通过；与许可证作业互不依赖，旧许可阻塞不能遮蔽在线漏洞。`.github/dependabot.yml`负责pnpm/npm和Cargo，`renovate.json`只负责GitHub Actions，自动合并关闭，避免两个机器人重复管理相同依赖。配置已校验，真实远端自动PR仍需GitHub仓库启用及线上验收。

引擎入口即使被集成代码传入其他地址，也必须在监听前拒绝非 `127.0.0.1` 绑定；HTTP/WS 同时限制 Host 与 Origin。HTTP 未处理异常仅产生固定日志事件与通用 500，不能将 SDK 异常、响应正文或认证头传给默认 stderr 处理器。同一会话只允许一条生成链，工具执行前重新核对当前角色权限；取消后补齐已持久化调用对应的成功或明确取消结果。

更新清单及完整包网络请求设置 120 秒超时。完整包与差分源仅接受本项目 HTTPS GitHub Release；完整包在分块追加前检查 512 MiB 上限，不依赖 Content-Length。大小/来源限制不能替代验签；缓存前仍使用 Tauri 插件校验公钥与目标版本，安装入口再次验签。此项已通过本机边界用例，正式签名跨版本升级仍待验。

---

## 备份策略

会话删除撤销在主库与向量库的同步临界段内执行精确快照及严格恢复，不在普通补偿之间让出事件循环。向量库失败时补偿主库；补偿再次失败会保留故障上下文并停止后续删除/撤销，不能报告成功。两个独立 WAL 库的两次提交之间仍存在进程或磁盘故障窗口，未提供跨库崩溃原子保证。撤销恢复推进会话更新时间，防止删除前已在飞的同步基线覆盖恢复后的会话。

引擎真实子进程测试运行编译后的入口，Turbo 的 engine test 明确依赖本包 build；不能只依赖上游包构建或借助其他任务碰巧生成 dist。

引擎启动对外监听前，在主库单事务内检查工具协议。仅为确定的尾部未完成调用补 `isError: true` 结果“上次运行中断，工具可能已执行，结果未知”；保留已有结果，不重执行工具，不伪造成功或安全取消。恢复消息与会话版本一起提交，重复启动不重复追加。非尾部错配、未知/重复结果等只记录固定跳过事件，不擅自改写；严重JSON解码损坏仍抛错阻止启动。Node24真实子进程硬杀、重启续聊及第二SQLite同步专项通过。

主库删除已提交、向量库清理前硬中断时，每次启动在历史导入标记判断前，按主库有效删除事件清理向量库；会话删除匹配会话ID，消息删除同时匹配会话/消息ID。整批向量清理单事务，失败记录固定 `startup memory deletion cleanup failed` 并使启动失败、禁止监听，重启可幂等重试。已撤销目标、未命中人工编辑和独立来源保持原样；不从主库缺失猜删、不重建记忆，不声称两个WAL跨库强原子。

普通聊天的 `request.messages` 严格只接受本轮一条非空文本/图片用户消息，拒绝客户端回传历史、助手/工具内容及消息附加字段，不兼容旧历史协议。续聊按会话 ID 从存储读取权威历史和绑定角色；路由评估完整历史，执行在会话活动锁内重新读取并校验工具配对、角色及图片能力，已删除会话不自动重建。仅持久化本轮新输入，不重复写回历史；编辑与重生成继续由服务端构造可信分支前缀。契约见 `packages/engine/src/resolve-chat.ts`、`chat.ts`。

单条删除复用串行协调器，不替换整会话撤销槽。主库按会话与消息双 ID 定位，在同步事务内检查工具配对、删除并推进版本；第二库普通失败精确恢复原 rowid、元数据与版本。runChat 活动计数覆盖 HTTP、WS 与内部调用，生成期间整会话及单条删除均拒绝。

云同步协议 v2 必须携带 `protocolVersion: 2` 和 `deletionEvents`。删除事件使用独立 ID 指向会话或会话/消息双 ID；撤销仅引用本次删除 ID，不能取消其他设备独立删除。同 ID 异值、未知版本、旧快照和无原始删除的撤销明确拒绝，不自动迁移，不从旧记录缺失臆造历史删除。事件没有 TTL；在缺少全部设备确认机制前不能清理，否则长期离线设备可能复活旧内容。

SQLite 同步读事务一次导出历史、偏好和事件；拉取后重读本机基线，将等待期间的删除/撤销纳入本轮上传。同步服务串行执行整轮操作；上传前锁定受删除或新撤销影响的会话，生成中拒绝同步删除，上传完成前禁止目标会话新生成、删除和撤销，无关会话仍可使用。上传期间新增的本地事件在导入事务中再次合并，下一轮上传传播。工具调用与结果不配对时整批拒绝，不扩大删除范围。

引擎通过 Cordis `historySyncCoordinator` 将主库导入和实际关联记忆清理串在同一同步临界段。普通失败精确补偿主库记录、原 rowid、偏好、版本、事件及已取出的向量；补偿再次失败保留故障上下文，阻止后续同步、聊天和删除并报错。云端已接受而本机应用失败时不会撤回云端写入，可补偿错误可重试。两库崩溃窗口仍存在；Gist 最后读取与 PATCH 之间没有原子条件写保证，设备必须轮流同步。会话绑定的角色尚不随历史同步，本机缺少对应角色时整批应用失败，不静默解除绑定。

- 主库与向量记忆库分别每日在线备份，包含各库已提交的 WAL 数据。快照位于 `<数据库目录>/backups/<数据库文件名>/YYYY-MM-DD.sqlite`，保留最近七个 UTC 自然日。两个快照的采集时间可能相差数秒。
- 构建存储包后运行 `pnpm --filter @whikol/plugin-storage-sqlite export <源数据库> <新文件> history` 手动导出主库，导出记忆库时将最后一项换为 `memory`。两个数据库均支持 `restore <快照> <新数据库路径> <history或memory>`。恢复校验完整性、外键和对应库的必需表。分别通过 `WHIKOL_DB_PATH` 和 `WHIKOL_MEMORY_DB_PATH` 指定恢复路径。密钥保存在独立的 Stronghold 保险库。
- 引擎启动及运行期间观察到有效路由或工具配置文件变更时，分别写入 `backups/config/router` 和 `backups/config/tools`。每份快照使用 AES-256-GCM 认证加密。本机密钥位于主库同目录的 `config-backup.key`，迁移时需单独保管。
- 构建引擎后可执行 `pnpm --filter @whikol/engine restore:config <本机备份密钥文件> <配置快照> <新文件>`。确认恢复内容后可将对应配置环境变量指向新文件，重启引擎生效。
- 用户可手动导出全部数据（JSON / SQLite dump）
- 支持从备份恢复


- 2026-12-01最新MSI：50,485,491字节（48.15MiB），SHA256 A85C88C0F1AB89D792D7705B33D42CEC197C541211868B4FFE7EA3A26336F432，NotSigned；含固定前端日志与cross-spawn7.1.2。只读解包runtime149,318,013字节/5328文件，完整shadcn授权哈希一致；空PATH真实WASM/日志接口/插件/Provider/聊天/向量/WS/EOF冒烟通过。未系统安装或原生GUI复验。

- 先前sha2升级前快照已由包含0.11.3与ChatChunk校验的新包替代；最新产物与原生测量见下文。

- 最新包已包含ChatChunk边界校验与sha2 0.11.3构建依赖。原生单样本引擎就绪1489ms、UI首帧531ms；均从Rust run入口计时，不等同于严格进程创建/OS冷缓存计时。宿主及完整子进程树WorkingSet总548,814,848字节（523.39MiB），含WebView2、Node与conhost；工作集相加可能含共享页，未用引擎RSS替代总量。实例已结束。

- 构建工具链按用户决定迁移TypeScript+tsx：scripts/、.github/scripts/与E2E启动脚本均使用.ts；开发期加载器不复制进发行引擎，生产边车继续由随包Node执行编译后的JS。

- 空白首屏优化：非聊天页面、比较及Markdown按实际内容加载；Shiki在代码块挂载后加载，有限表达式解释器/Acorn在点击执行后加载。设置Radix模态常驻，只有插件面板延迟；模块失败保留原文/固定提示。首屏JS由1,309,227降至542,273字节。优化包隐藏状态完整进程树工作集487,690,240字节，引擎健康；不能与前次可见设置页直接比较。
