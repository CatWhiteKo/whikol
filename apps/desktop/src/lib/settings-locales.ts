export const settingsSectionsZh = {
  categories: '设置分类', general: '通用', provider: 'Provider', plugins: '插件', agent: 'Agent',
  appearance: '外观', shortcuts: '快捷键', about: '关于',
  agentEmpty: '尚未创建角色。打开角色管理器可新建角色或导入 JSON。',
  manageAgents: '管理角色', agentLoading: '正在读取角色…', agentError: '无法读取角色，请重新打开此分类重试。',
  action: '操作', keys: '按键', newConversation: '新对话', toggleSidebar: '切换侧边栏', search: '搜索对话',
  openSettings: '打开设置', focusInput: '聚焦输入框', send: '发送消息', newline: '换行',
  stop: '停止生成（生成中）', regenerate: '重新生成已保存的回复', theme: '切换主题',
  undoDelete: '恢复最近删除的对话（非文本编辑区）',
  version: '版本', license: '许可证', repository: '项目仓库',
};

export const settingsSectionsEn: Record<keyof typeof settingsSectionsZh, string> = {
  categories: 'Settings categories', general: 'General', provider: 'Provider', plugins: 'Plugins', agent: 'Agent',
  appearance: 'Appearance', shortcuts: 'Shortcuts', about: 'About',
  agentEmpty: 'No roles yet. Open the role manager to create a role or import JSON.',
  manageAgents: 'Manage roles', agentLoading: 'Loading roles…', agentError: 'Could not load roles. Reopen this category to retry.',
  action: 'Action', keys: 'Keys', newConversation: 'New conversation', toggleSidebar: 'Toggle sidebar', search: 'Search conversations',
  openSettings: 'Open settings', focusInput: 'Focus message input', send: 'Send message', newline: 'New line',
  stop: 'Stop while generating', regenerate: 'Regenerate a saved reply', theme: 'Toggle theme',
  undoDelete: 'Restore the last deleted conversation (outside text editors)',
  version: 'Version', license: 'License', repository: 'Project repository',
};
