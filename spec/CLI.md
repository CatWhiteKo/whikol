# CLI 与桌面端共用引擎

在仓库根目录执行 `pnpm turbo build`。启动桌面端后，CLI 可连接其本机引擎。单独开发时也可在一个终端运行 `node packages/engine/dist/bin.js`，再用另一个终端执行下列命令。

```powershell
pnpm whikol --help
pnpm whikol plugin list
pnpm whikol run examples/cli/echo.workflow.json --goal "检查引擎连接"
```

示例工作流将输入原样传给输出节点，可在没有配置模型时检验连接。桌面画布导出的工作流也可交给 `run`。执行含角色或工具节点的工作流时，相应角色和工具须已在同一引擎配置。

```powershell
pnpm whikol chat "列出这次讨论的要点"
pnpm whikol chat --conversation <会话ID> "把第二点展开"
pnpm whikol repl
```

对话需要引擎中至少有一个可用模型。将示例中的 `<会话ID>` 替换为实际 ID。CLI 和桌面端通过同一引擎读取会话记录，使用其他本机端口时可用 `--url` 指定引擎地址。

在 REPL 中输入 `/sessions` 查看会话 ID，`/use <会话ID>` 接续已有会话，`/new` 开始新对话，`/exit` 退出。单次 `chat` 将模型文本写入标准输出，将会话 ID 写入标准错误，方便保存回复或交给脚本处理。

在桌面侧栏打开「插件管理」，或使用 `pnpm whikol plugin list` 查看引擎提供的插件 ID、安装状态和可配置字段。CLI 通过 `--config` 读取 JSON 配置文件。插件所需的云模型密钥由引擎启动环境提供。

引擎支持手动同步会话和消息到 S3。启动引擎前设置 `WHIKOL_SYNC_BACKEND=s3`、`WHIKOL_SYNC_S3_BUCKET`、`AWS_REGION`、`AWS_ACCESS_KEY_ID` 和 `AWS_SECRET_ACCESS_KEY`。临时凭据还需要 `AWS_SESSION_TOKEN`。可用 `WHIKOL_SYNC_S3_KEY` 指定对象键（默认 `whikol-sync.json`），使用兼容服务时可指定 HTTPS 地址 `WHIKOL_SYNC_S3_ENDPOINT`。

运行 `pnpm whikol sync` 后，引擎拉取远端快照，与本机全部会话（含已归档会话）及消息合并，再上传并更新本机数据库。CLI 输出本轮是否拉取到远端快照及冲突记录。凭据只由引擎进程读取，启动服务不会触发上传。
