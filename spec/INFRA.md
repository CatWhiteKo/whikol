# INFRA — 部署、托管、CI/CD、监控方案

## 部署模型

**桌面端本地部署** — 用户下载安装包，所有运行在本机完成。无需服务端。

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
- **工具**：changesets（自动 changelog 生成）
- **发布节奏**：
  - 补丁版本：每周（bug fix）
  - 次要版本：每 2-4 周（新功能）
  - 主要版本：按里程碑（Breaking Changes）

---

## 自动更新

- 桌面设置支持自动、手动和关闭。自动模式在启动时及每六小时检查，安装前显示版本并要求确认。
- 发布版从 GitHub Releases 的 `CatWhiteKo/whikol-agent/releases/latest/download/latest.json` 检查更新。客户端需要能够匿名读取清单和下载包。
- 发布标签必须与 `tauri.conf.json` 版本一致，例如版本 `0.1.0` 对应 `v0.1.0`。在 GitHub Actions Variables 设置 `WHIKOL_UPDATER_PUBLIC_KEY`，Secrets 设置对应的 `TAURI_SIGNING_PRIVATE_KEY` 及其密码（如有）。
- 四个目标均构建成功后，发布作业核验每个包的签名与签名版本，汇总清单并上传草稿。将草稿发布为可访问的正式版本后，已安装的客户端才能检查到它。
- 目前下载完整签名更新包。PRD 要求的二进制差分传输待实现。实际跨版本安装和安装后引擎启动仍需发布环境验收。

---

## 监控与日志

### 日志系统

| 组件 | 日志库 | 输出 |
|------|--------|------|
| 引擎 | pino | 文件 + stdout |
| Tauri | tracing (Rust) | 文件 |
| 前端 | console + 上报 | 引擎 HTTP |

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

### 崩溃报告（P3）

- **方案**：Sentry（可选，用户 opt-in）
- **内容**：错误栈、OS 信息、版本号
- **不包含**：对话内容、API 密钥、个人数据

### 性能指标（内部）

| 指标 | 测量方式 |
|------|---------|
| 启动时间 | 从进程创建到 UI 渲染完成 |
| 首 token 延迟 | 从发送请求到收到第一个 token |
| 插件加载时间 | 单个插件 load → ready |
| 内存占用 | 引擎进程 RSS |
| SQLite 查询耗时 | Drizzle 日志 |

---

## 安全基础设施

| 层面 | 措施 |
|------|------|
| **密钥存储** | Tauri Stronghold（Rust 端加密存储），不存明文 |
| **进程隔离** | 引擎 ≠ UI ≠ MCP Server，各自独立进程 |
| **CSP** | WebView 严格 Content Security Policy |
| **IPC 安全** | Tauri IPC 白名单，仅暴露必要命令 |
| **代码签名** | 发布包全平台签名 |
| **依赖审计** | `pnpm audit` + Dependabot 自动 PR |
| **供应链** | lockfile 锁定，Renovate 自动升级 + CI 验证 |

---

## 备份策略

- 自动备份 SQLite 数据库（每天一次，保留 7 天）
- 配置文件变更时自动备份
- 用户可手动导出全部数据（JSON / SQLite dump）
- 支持从备份恢复
