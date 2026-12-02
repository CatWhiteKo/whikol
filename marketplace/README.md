# 向 Whikol 社区市场投稿

桌面应用从本仓库 `main` 分支读取 [catalog.json](./catalog.json)。每个条目包含唯一的 `id`、类别 `kind`、名称 `name`、简介 `description` 和定义 `definition`。

1. 在自己的分支编辑目录。角色使用 `agent`，工作流使用 `workflow`，声明式文本工具使用 `plugin`。工具参照 `action-item` 定义占位字段和文本模板。安装后需要在引擎配置的 `marketplace.allowedTools` 中允许对应工具名，模型才可调用。可从桌面导出角色或工作流，将导出的定义放入条目，并参照同类别示例填写元数据。
2. 角色应声明所需工具。工作流应说明依赖的角色和工具，方便其他用户配置。提交前检查内容中是否含个人对话、令牌或机器路径。
3. 在仓库根目录运行 `pnpm install --frozen-lockfile`、`pnpm turbo build --filter=@whikol/engine...` 和 `pnpm exec tsx scripts/check-marketplace.ts`。
4. 向本仓库的 `main` 分支发起 PR，说明用途、使用方法和所需权限。维护者审核并合入后，重新打开桌面市场即可获取更新。
