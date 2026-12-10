# MCP 工具配置

桌面端「插件管理」可逐项撤销或重新允许启动白名单中的工具。引擎会在执行前重新检查授权，重启后保留选择。普通浏览器只能查看权限。

引擎启动时读取环境变量 `WHIKOL_TOOLS_CONFIG` 指向的 UTF-8 JSON 文件。未配置时不开放工具。修改后重启引擎。桌面聊天输入框旁的工具按钮可列出并调用已授权工具。

下面的配置仅允许读取指定工作区内的文件。将 root 改为实际存在的绝对目录。

```json
{
  "filesystem": {
    "root": "E:/whikol",
    "allowedTools": ["read_file"]
  }
}
```

内置工具接收工作区相对路径。启用 `write_file` 后可以在已有目录中新建文件，单个文本文件上限为 1 MiB。

外部 MCP 服务使用顶层 `servers` 数组。每项需要唯一的 `id` 和显式的 `allowedTools`。`transport: "stdio"` 使用 `command` 和可选的 `args` 启动进程，`transport: "sse"` 使用 `url`。设置 `enabled: false` 可停用服务。内置工具和外部工具不能重复注册同名工具。工具名和参数格式以该服务公布的定义为准。

顶层 `a2a` 段启用 A2A（`plugins/a2a-bridge`），未声明则不加载、相关端点返回 404。`a2a.server` 需要 `agentId`（远端任务以该角色执行）、`name`、`description`、至少一项 `skills`，可选 `allowedTools`（默认为空，实际权限为引擎白名单、此列表与角色白名单的交集）与 `maxTasks`（默认 100）；启用后提供 `GET /.well-known/agent.json` 与 `POST /a2a`（JSON-RPC `message/send`、`tasks/get`，仅纯文本、不支持续接已有任务）。`a2a.client.remotes` 列出 `{ id, url }`，注册工具 `a2a_send_task`，模型只能选择已配置的 `id`，客户端拒绝重定向及端点与配置来源不一致的 Agent Card。引擎仍只监听回环地址，跨机访问需自行配置代理。在 a2a.server.publicEndpoint 填写代理对外提供的完整 RPC 地址，并代理发现路径 /.well-known/agent.json。客户端配置的来源须与公开 RPC 地址同源。

桌面边车可从启动进程接收 `ANTHROPIC_API_KEY` 和 `DEEPSEEK_API_KEY`。工具配置不含模型凭据。聊天记录包含工具参数和返回内容，写入引擎会话数据库。
