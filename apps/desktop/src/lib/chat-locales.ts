export const desktopChatZh = {
  codingPreset: '编程助手', writingPreset: '写作助手', dataPreset: '数据分析师',
  codingPrompt: '帮助用户理解、编写和检查代码，说明关键实现和验证方法。', writingPrompt: '根据读者和写作目标组织内容，保留原意并改善表达。', dataPrompt: '依据提供的数据分析问题，区分观察与推断，说明数据限制。',
  role: '角色', noRole: '无角色', roles: '管理角色', editRole: '编辑角色', newRole: '新建角色', template: '复制预置模板', name: '名称', instructions: '系统提示词', modelDefault: '默认模型', allowTools: '允许的工具', importRole: '导入 JSON', exportRole: '导出 JSON', save: '保存', deleteRole: '删除角色', confirmDelete: '确认删除此角色？', close: '关闭', invalidRole: '角色 JSON 的字段或格式无效。', agentError: '角色请求失败（HTTP {{status}}）', editChoice: '选择已有角色', loading: '正在加载…',
  sidebar: '切换侧栏', model: '选择模型或自动路由策略', automatic: '自动选择模型', auto: '自动', follow: '跟随引擎', manual: '手动选择模型',
  quality_first: '质量优先', cost_first: '成本优先', speed_first: '速度优先', balanced: '均衡', online: '引擎已连接', offline: '引擎离线',
  theme: '切换主题', welcome: '基于 Cordis 微内核的多模型协作桌面平台', tools: '工具面板', prompt: '输入消息…（Enter 发送，Shift+Enter 换行）',
  stop: '停止生成', send: '发送', compare: '模型对比', back: '返回聊天', choose: '选择 2–4 个模型', column: '模型 {{n}}', add: '添加模型',
  remove: '移除', start: '开始对比', needModels: '需要至少两个可用模型才能对比。', tokens: 'Token', time: '耗时', cost: '预计费用',
  unavailable: '未提供', continue: '继续此回答', running: '生成中', done: '已完成', stopped: '已停止', failed: '失败',
  regenerate: '用其他模型重新生成', image: '消息图片', branch: '选择分支模型', newChat: '新对话',
};

export const desktopChatEn: Record<keyof typeof desktopChatZh, string> = {
  codingPreset: 'Coding assistant', writingPreset: 'Writing assistant', dataPreset: 'Data analyst',
  codingPrompt: 'Help the user understand, write and review code. Explain key implementation choices and verification methods.', writingPrompt: 'Organize the text for its audience and purpose. Preserve the intended meaning and improve clarity.', dataPrompt: 'Analyze the supplied data, distinguish observations from inferences and explain limitations.',
  role: 'Role', noRole: 'No role', roles: 'Manage roles', editRole: 'Edit role', newRole: 'New role', template: 'Copy a preset', name: 'Name', instructions: 'System prompt', modelDefault: 'Default model', allowTools: 'Allowed tools', importRole: 'Import JSON', exportRole: 'Export JSON', save: 'Save', deleteRole: 'Delete role', confirmDelete: 'Delete this role?', close: 'Close', invalidRole: 'Invalid role JSON or fields.', agentError: 'Role request failed (HTTP {{status}})', editChoice: 'Choose an existing role', loading: 'Loading…',
  sidebar: 'Toggle sidebar', model: 'Choose model or routing strategy', automatic: 'Automatic routing', auto: 'Auto', follow: 'Engine default', manual: 'Choose a model',
  quality_first: 'Quality first', cost_first: 'Cost first', speed_first: 'Speed first', balanced: 'Balanced', online: 'Engine connected', offline: 'Engine offline',
  theme: 'Toggle theme', welcome: 'A multi-model desktop workspace powered by Cordis', tools: 'Tool panel', prompt: 'Message… (Enter to send, Shift+Enter for a new line)',
  stop: 'Stop generating', send: 'Send', compare: 'Compare models', back: 'Back to chat', choose: 'Choose 2–4 models', column: 'Model {{n}}', add: 'Add model',
  remove: 'Remove', start: 'Compare', needModels: 'At least two available models are needed to compare.', tokens: 'Tokens', time: 'Elapsed', cost: 'Estimated cost',
  unavailable: 'Unavailable', continue: 'Continue this answer', running: 'Generating', done: 'Complete', stopped: 'Stopped', failed: 'Failed',
  regenerate: 'Regenerate with another model', image: 'Message image', branch: 'Choose a branch model', newChat: 'New chat',
};
