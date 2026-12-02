# Whikol Agent

Whikol Agent 是一个使用 Tauri 桌面窗口和本地 Node.js 引擎的多模型聊天工作台。

## 启动聊天原型

开发机需已安装 pnpm、Node.js 24.x（`.nvmrc`）、Rust 和 Tauri 桌面构建环境。引擎最低支持 Node.js 22.16.0，存储使用内置 `node:sqlite`。在仓库根目录运行：

```powershell
pnpm install --frozen-lockfile
pnpm hooks:install
pnpm prototype
```

第一次运行需要编译桌面程序。窗口打开后输入一句话并发送，「本地演示」会逐段回显消息摘要和对话轮次。可以继续对话、新建会话，或从侧栏打开已有记录。该模式无需模型密钥，使用独立的本地演示数据库。

`hooks:install` 为开发仓库安装提交前只读检查；已有pre-commit或自定义hooksPath时拒绝覆盖，应人工合并。新克隆需显式执行，依赖安装不会替换hook。受信本机Cordis插件清单见 [运行配置](spec/INFRA.md#受信本机cordis插件)。

构建、审计、版本和发布脚本统一使用TypeScript，由固定版本tsx执行；请使用pnpm命令入口，直接调用时使用 `pnpm exec tsx scripts/<名称>.ts`。提交前除工作区检查外，执行 `pnpm typecheck:scripts` 和 `pnpm lint:scripts`；脚本加载器仅用于开发与CI，不进入发行引擎。

桌面侧栏的「社区市场」支持搜索、添加角色和工作流，以及安装声明式工具。社区条目通过本仓库的 PR 投稿，格式和校验命令见 [投稿指南](marketplace/README.md)。

真实模型配置和 CLI 用法见 [CLI 说明](spec/CLI.md) 和 [模型路由说明](spec/ROUTER.md)。

正常模式下可在桌面设置中解锁 Stronghold，添加、轮换或移除云模型密钥。引擎启动时会探测 Ollama。若使用自建 OpenAI 兼容服务，可设置 `WHIKOL_LOCAL_BASE_URL` 并用 `WHIKOL_LOCAL_MODELS` 指定逗号分隔的模型名。发行引擎包含 `node-llama-cpp@3.22.4`；启动前设置 `WHIKOL_GGUF_MODEL_PATH` 为本机 GGUF 文本模型文件路径即可开启推理，未设置时不加载原生库。Windows/Linux/macOS Intel 使用 CPU，Apple Silicon 使用 Metal，不自动下载模型或编译运行时。

## Ubuntu 桌面运行依赖

Ubuntu 22.04+ 用户可在仓库根目录先检查，再显式选择安装：

```bash
bash scripts/install-linux-deps.sh --check deb
bash scripts/install-linux-deps.sh --install deb
```

使用 AppImage 时将 `deb` 替换为 `appimage`。省略格式时默认检查 AppImage。无参数仅显示用法。`--check` 只读取 dpkg/APT 状态，缺少依赖时退出 1。`--install` 通过 root/sudo 刷新 APT 索引并安装缺少的运行库，保留 APT 确认且禁止移除现有软件。仓库没有候选时请核对软件源及索引。

两种格式都需要 WebKitGTK 4.1、Ayatana 托盘和 SVG 图像 loader。AppImage 模式还会检查 FUSE2，Ubuntu 22.04 检查 `libfuse2`，从 24.04 起检查 `libfuse2t64`。若当前发行版的软件源没有对应候选，可选择 `.deb` 包并按 `deb` 模式检查依赖。包依据见 [Tauri Linux 分发说明](https://v2.tauri.app/distribute/debian/)、[Ubuntu 22.04 WebKitGTK](https://packages.ubuntu.com/jammy/libwebkit2gtk-4.1-0)、[Ubuntu 24.04 托盘库](https://packages.ubuntu.com/noble/libayatana-appindicator3-1)、[SVG loader](https://packages.ubuntu.com/noble/librsvg2-common) 和 [AppImage FUSE 说明](https://docs.appimage.org/user-guide/troubleshooting/fuse.html)。

仅支持系统文件标识为 Ubuntu 且版本至少 22.04 的环境；依赖检查通过不等同于完成 Linux 实机验收。启动仍需图形桌面会话，托盘可见性还取决于桌面环境的 AppIndicator 支持，AppImage 还需要内核允许 FUSE。当前 Windows 验证不代表 Ubuntu 实际安装或运行通过。
