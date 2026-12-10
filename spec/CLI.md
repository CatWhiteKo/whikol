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

普通聊天只发送本轮一条文本/图片用户消息；续聊仅引用会话 ID，历史与绑定角色由引擎读取。HTTP、WebSocket及内部执行均不接收客户端历史重放；旧版多消息输入、助手或工具伪造输入明确报错，不静默截断。

在 REPL 中输入 `/sessions` 查看会话 ID，`/use <会话ID>` 接续已有会话，`/new` 开始新对话，`/exit` 退出。单次 `chat` 将模型文本写入标准输出，将会话 ID 写入标准错误，方便保存回复或交给脚本处理。

在桌面侧栏打开「插件管理」，或使用 `pnpm whikol plugin list` 查看引擎提供的插件 ID、安装状态和可配置字段。CLI 通过 `--config` 读取 JSON 配置文件。插件所需的云模型密钥由引擎启动环境提供。

引擎支持手动同步会话和消息到 S3。启动引擎前设置 `WHIKOL_SYNC_BACKEND=s3`、`WHIKOL_SYNC_S3_BUCKET`、`AWS_REGION`、`AWS_ACCESS_KEY_ID` 和 `AWS_SECRET_ACCESS_KEY`。临时凭据还需要 `AWS_SESSION_TOKEN`。可用 `WHIKOL_SYNC_S3_KEY` 指定对象键（默认 `whikol-sync.json`），使用兼容服务时可指定 HTTPS 地址 `WHIKOL_SYNC_S3_ENDPOINT`。

使用 WebDAV 时设置 `WHIKOL_SYNC_BACKEND=webdav` 和 `WHIKOL_SYNC_WEBDAV_URL`，后者指向 HTTPS 快照文件。Basic 认证需要同时设置 `WHIKOL_SYNC_WEBDAV_USERNAME` 和 `WHIKOL_SYNC_WEBDAV_PASSWORD`。服务器需支持强 ETag 和条件 PUT。版本冲突时重新运行同步。

在 Apache 2.4.71 上，快照刚创建后立即读取可能暂时取不到强 ETag。此时客户端会停止本轮同步，稍后重新同步即可。两个客户端从同一版本更新时，服务端拒绝后提交的旧版本，客户端重新读取可获得已成功保存的快照。

使用 GitHub Gist 时设置 `WHIKOL_SYNC_BACKEND=gist`、已建 Secret Gist 的 `WHIKOL_SYNC_GIST_ID`，以及有读写该 Gist 权限的 `WHIKOL_SYNC_GIST_TOKEN`。文件名默认为 `whikol-sync.json`，可用 `WHIKOL_SYNC_GIST_FILENAME` 修改。知道 Secret Gist 链接的人可读取其中的聊天记录。引擎在上传前重新检查可见性和文件内容，拒绝上传到公开 Gist 或覆盖已发现的变更。最后一次读取与 PATCH 之间仍可能发生竞写，请让设备轮流同步。

运行 `pnpm whikol sync` 后，引擎拉取远端快照，与本机全部会话（含已归档会话）、消息及桌面主题和语言偏好合并，再上传并更新本机数据库。CLI 输出本轮是否拉取到远端快照及冲突记录。凭据只由引擎进程读取，启动服务不会触发上传。

同步仅接受协议 v2（`protocolVersion: 2`、`deletionEvents`）；旧格式和未知版本报错，不自动覆盖或迁移。切换现有旧云快照前先保留备份，另选新的对象键或文件名；本次实现不会推断升级前的历史删除。请确保所有设备运行包含协议v2的版本。

会话和单条消息删除会持续传播，离线旧设备不能靠旧内容覆盖有效删除；撤销仅取消自己那次删除。关联记忆随删除清理，云端不传输向量记忆。受影响会话生成中或正在上传删除/撤销时返回冲突，结束后可重试；无关会话仍可使用。云端接受后本机应用失败会明确报错，普通补偿完成后可重试。绑定角色需在本机存在，否则同步整批失败；Gist 多设备仍需轮流同步。
