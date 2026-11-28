export const pluginZh = {
  enable: '启用', disable: '禁用', disabled: '已禁用',
  title: '插件管理', back: '返回聊天', loading: '正在加载插件…', empty: '没有可管理的插件', installed: '已安装', available: '未安装',
  install: '安装', reload: '应用配置并重载', uninstall: '卸载', retry: '重新加载列表', config: '配置', requestFailed: '插件请求失败（HTTP {{status}}）',
};
export const pluginEn: Record<keyof typeof pluginZh, string> = {
  enable: 'Enable', disable: 'Disable', disabled: 'Disabled',
  title: 'Plugins', back: 'Back to chat', loading: 'Loading plugins…', empty: 'No managed plugins', installed: 'Installed', available: 'Not installed',
  install: 'Install', reload: 'Apply and reload', uninstall: 'Uninstall', retry: 'Reload list', config: 'Configuration', requestFailed: 'Plugin request failed (HTTP {{status}})',
};
