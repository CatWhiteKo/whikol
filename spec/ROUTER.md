# 智能路由配置

在桌面聊天顶部选择「自动」及所需策略。引擎会先筛除无法处理请求图片、显式工具、历史工具消息或指定模型的候选。一个请求中的多轮工具调用沿用首次选中的模型。手动指定 Provider 的请求不计入自动命中统计。

引擎从 `WHIKOL_ROUTER_CONFIG` 指向的 UTF-8 JSON 文件读取默认策略和模型配置，重启后生效。未指定默认策略时使用 `balanced`。仅设置成本优先时，文件内容可以是：

```json
{ "strategy": "cost_first" }
```

可选的 `profiles` 数组以 `providerId` 和 `modelId` 标识模型。`quality` 为自评质量分（0–100），`latencyMs` 为实测或配置的正数毫秒值。成本使用 Provider 声明的每百万输入、输出 token 单价之和。质量优先取较高分，速度优先取较低延迟，均衡策略对有数据的指标等权排名。同分按 Provider ID、模型 ID 排序。引擎不自动探测时延。要让已有本地模型参与选择，设置 `WHIKOL_LOCAL_MODELS` 为逗号分隔的已安装模型名，可用 `WHIKOL_LOCAL_BASE_URL` 指定兼容接口。

HTTP 和 WebSocket 聊天请求在顶层传 `providerId: "auto"`，可用 `strategy` 覆盖引擎默认值。HTTP 返回体的 `route` 字段和 WebSocket 的首个 `route` 事件包含策略和实际模型。每次自动选中模型都会记录命中，即使后续模型请求失败。`GET /router/stats` 返回当前引擎进程的命中统计，重启后清零。
