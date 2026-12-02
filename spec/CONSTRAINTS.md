# CONSTRAINTS — 预算、时间、团队规模、许可证限制

## 系统兼容边界

桌面最低要求为 Windows 10+、macOS 13.5+、Ubuntu 22.04+。macOS 保留官方 Node 24 独立引擎及完整功能，不继续支持 13.5 以下系统。

## 时间约束

### 总体时间线

| 阶段 | 时长 | 目标 | 交付日期（预估） |
|------|------|------|----------------|
| **Phase 1 — MVP** | 6 周 | 核心骨架：微内核 + 2 Provider + 基础 Chat UI | W6 |
| **Phase 2 — 完善** | 6 周 | 更多 Provider + MCP + 路由 + 模型对比 + Agent 角色 | W12 |
| **Phase 3 — 高级** | 6 周 | 多 Agent 编排 + 工作流 + 记忆 + CLI | W18 |
| **Phase 4 — 生产化** | 4 周 | 插件市场 + 自动更新 + 云同步 + 安全加固 | W22 |

### Phase 1 周级里程碑

| 周次 | 交付物 | 验收标准 |
|------|--------|---------|
| W1-2 | Cordis 微内核 + 事件系统 + 插件加载器 | 内核可加载/卸载 Provider 插件，日志可见生命周期 |
| W3 | Claude + OpenAI 适配插件 + 统一消息格式 | 通过 HTTP API 能与两个模型流式对话 |
| W4 | Tauri 项目 + React 基础框架 + sidecar 通信 | 桌面窗口能显示 UI，能与引擎通信 |
| W5 | Chat UI + 流式渲染 + Markdown/代码高亮 | 能在桌面端与 LLM 对话，渲染正确 |
| W6 | SQLite 存储 + 会话管理 + 设置页 + 集成测试 | MVP 可演示：对话、切换模型、保存历史 |

### 时间风险缓冲

- 每个 Phase 预留 1 周缓冲（包含在上述时长中）
- Cordis 微内核如果遇到坑，允许 Phase 1 延长 1-2 周

---

## 预算约束

### 开发成本

| 类别 | 预算 | 说明 |
|------|------|------|
| **人力** | 自主开发 | 核心开发者主导 |
| **设计** | 自行设计 + AI 辅助 | shadcn/ui 现成组件减少设计工作量 |
| **API 调用（开发测试）** | ≤ \$100/月 | Claude + OpenAI + DeepSeek 测试费用 |
| **基础设施** | ≤ \$0 | 无服务端，GitHub Actions 免费额度 |

### 运营成本（发布后）

| 类别 | 预算 | 说明 |
|------|------|------|
| **GitHub Actions** | 免费 | 开源仓库免费额度（2000 min/月） |
| **代码签名证书** | ~\$200/年 | Apple Developer (\$99) + Windows Authenticode (~\$100) |
| **域名** | ~\$15/年 | whikol.dev（文档 + 更新服务器） |
| **更新服务器** | 免费 | GitHub Releases 托管 |
| **Sentry（可选）** | 免费 | 开源免费额度 |

### 用户侧成本

- 软件本身：**免费**
- LLM API 费用：用户自备 API Key，自行承担
- 本地模型：硬件自备，软件免费

---

## 团队约束

### 当前团队

| 角色 | 人数 | 职责 |
|------|------|------|
| 核心开发者 | 1 | 架构设计、全栈开发、项目管理 |
| AI 辅助 | ∞ | 代码生成、文档、测试、review |

### 团队约束下的策略

| 约束 | 应对策略 |
|------|---------|
| 单人开发效率有限 | 大量使用 AI 辅助；选用成熟框架减少重复工作 |
| 无专职设计师 | 使用 shadcn/ui 现成组件 + Tailwind 快速出界面 |
| 无专职 QA | Vitest 单测 + Playwright E2E + AI review |
| 无专职运维 | 无服务端 → 无运维；Tauri updater 自动更新 |
| 无法覆盖所有平台测试 | CI 多平台矩阵（GitHub Actions macOS/Windows/Linux runner） |

### 社区参与（远期）

- Phase 1-2：核心开发者独立完成
- Phase 3+：开放社区贡献，重点方向：
  - 新的 Provider 适配插件
  - MCP 工具插件
  - Agent 角色模板
  - 翻译/国际化
  - Bug 报告和修复

---

## 许可证约束

### 项目许可证

- **Apache License 2.0**
- 允许商用、修改、分发
- 要求保留版权声明和许可证
- 包含专利授权条款（保护贡献者）

### 依赖许可证白名单

以下许可证的依赖允许使用：

| 许可证 | 状态 |
|--------|------|
| MIT | ✅ 允许 |
| Apache 2.0 | ✅ 允许 |
| BSD-2-Clause / BSD-3-Clause | ✅ 允许 |
| ISC | ✅ 允许 |
| 0BSD | ✅ npm依赖允许（2026-12-01用户批准，tslib逐项依据见LICENSE-REVIEW.md；不扩Cargo白名单） |
| BlueOak-1.0.0 / Python-2.0 / CC-BY-4.0 | npm允许，2026-12-01用户批准 |
| Unicode-3.0 / Zlib / Apache-2.0 WITH LLVM-exception / CDLA-Permissive-2.0 | Cargo允许，2026-12-01用户批准；依据见LICENSE-REVIEW.md |
| MPL-2.0 | ⚠️ 允许，但需注意文件级 copyleft |
| CC0 / Unlicense | ✅ 允许 |

### 依赖许可证黑名单

| 许可证 | 状态 | 理由 |
|--------|------|------|
| GPL-2.0 / GPL-3.0 | ❌ 禁止 | 强 copyleft，会传染整个项目 |
| AGPL-3.0 | ❌ 禁止 | 更强 copyleft |
| SSPL | ❌ 禁止 | 不兼容 |
| BSL (Business Source License) | ❌ 禁止 | 商用限制 |
| 无许可证 | ❌ 禁止 | 法律风险 |

### 许可证检查

```bash
# 从仓库根目录检查 pnpm 锁定的全部平台依赖
pnpm license-checker
osv-scanner scan source --offline-vulnerabilities --download-offline-databases --lockfile=pnpm-lock.yaml

# 从桌面 Rust 工程检查 Cargo.lock 对应的许可证和 RustSec 公告
cd apps/desktop/src-tauri
cargo deny --locked check advisories licenses
```

---

## 技术约束

| 约束 | 说明 |
|------|------|
| **Node.js 22.16.0+** | 引擎最低版本；开发与构建使用 24.x |
| **Rust stable** | Tauri 编译要求 |
| **WebView2 (Windows)** | Windows 10+ 自带或自动安装 |
| **WebKitGTK (Linux)** | `scripts/install-linux-deps.sh` 按 `deb` 或 `appimage` 检查、安装运行库。Ubuntu 22.04 amd64 容器已验证安装及两种格式的依赖检查。桌面启动与托盘待验。 |
| **最小屏幕** | 1280 × 720 |

2026-12-01 用户取消全部性能指标的强制要求。启动耗时、首 token 延迟、内存、安装包体积、吞吐及并发加速比例等均不设验收门槛，不要求专项测量或优化。安全、资源保护和故障处理限制继续有效。

---

## 风险约束

| 风险 | 概率 | 影响 | 缓解 |
|------|------|------|------|
| Cordis 微内核学习曲线高 | 中 | 高 | 先做 2-3 天原型验证 |
| Tauri sidecar 进程管理不稳定 | 中 | 高 | 完善进程守护和重启机制 |
| Provider API 变更 | 高 | 低 | 适配层薄且独立，快速更新 |
| 单人开发精力不足 | 高 | 中 | 严格按优先级排期，P2+ 功能可推迟 |
| 跨平台兼容性问题 | 中 | 中 | CI 多平台测试 + 社区反馈 |
