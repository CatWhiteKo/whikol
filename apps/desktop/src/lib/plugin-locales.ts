export const pluginZh = {
  market: '社区市场', contribute: '通过 PR 投稿', search: '搜索社区目录', kind: '条目类别', all: '全部', agent: '角色', workflow: '工作流模板', plugin: '声明式插件', noMatches: '没有匹配的条目', loadingMarket: '正在读取社区目录…', copy: '添加到本地', added: '已添加', invalid: '定义无效', blockedName: '已有同名模板', tool: '工具名', shareError: '无法打开投稿指南',
  desktopOnly: '请在桌面应用中修改权限。',
  permissions: '工具权限', permissionScope: '关闭后，任何会话都无法调用此工具。开启后，仍受角色权限限制。', allowed: '已允许', denied: '已禁止', saving: '正在保存…', noTools: '当前没有已注册的工具', loadingTools: '正在读取工具权限…', permissionError: '无法读取工具权限', saveError: '权限未保存，已恢复原设置。',
  enable: '启用', disable: '禁用', disabled: '已禁用',
  title: '插件管理', back: '返回聊天', loading: '正在加载插件…', empty: '没有可管理的插件', installed: '已安装', available: '未安装',
  install: '安装', reload: '应用配置并重载', uninstall: '卸载', retry: '重新加载列表', config: '配置', requestFailed: '插件请求失败（HTTP {{status}}）',
};
export const pluginEn: Record<keyof typeof pluginZh, string> = {
  market: 'Community marketplace', contribute: 'Contribute via pull request', search: 'Search community catalog', kind: 'Entry category', all: 'All', agent: 'Role', workflow: 'Workflow template', plugin: 'Declarative plugin', noMatches: 'No matching entries', loadingMarket: 'Loading community catalog…', copy: 'Add locally', added: 'Added', invalid: 'Invalid definition', blockedName: 'A template with this name already exists', tool: 'Tool name', shareError: 'Could not open contribution guide',
  desktopOnly: 'Open the desktop app to change permissions.',
  permissions: 'Tool permissions', permissionScope: 'Turning a tool off blocks it in every conversation. Enabled tools still respect role permissions.', allowed: 'Allowed', denied: 'Blocked', saving: 'Saving…', noTools: 'No tools are registered', loadingTools: 'Loading tool permissions…', permissionError: 'Could not load tool permissions', saveError: 'Permission was not saved. The previous setting has been restored.',
  enable: 'Enable', disable: 'Disable', disabled: 'Disabled',
  title: 'Plugins', back: 'Back to chat', loading: 'Loading plugins…', empty: 'No managed plugins', installed: 'Installed', available: 'Not installed',
  install: 'Install', reload: 'Apply and reload', uninstall: 'Uninstall', retry: 'Reload list', config: 'Configuration', requestFailed: 'Plugin request failed (HTTP {{status}})',
};
