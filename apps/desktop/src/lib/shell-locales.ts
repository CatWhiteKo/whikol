export const shellZh = {
  updater: {mode: '检查更新的方式', auto: '自动（启动时及每六小时）', manual: '手动', off: '关闭', title: '软件更新', check: '检查更新', install: '安装 {{version}}', confirm: '现在下载并安装 {{version}}？应用可能会重启。', checking: '正在检查更新…', available: '发现新版本 {{version}}', current: '当前已是最新版本。', installing: '正在下载并安装…', installed: '更新已安装。', failed: '更新失败。'},
  sidebar: {
    new: '新对话', search: '搜索对话…', today: '今天', yesterday: '昨天', older: '更早',
    rename: '重命名对话', remove: '删除对话',
  },
  settings: {
    title: '设置', close: '关闭设置', theme: '外观主题', dark: '深色', light: '浅色',
    language: '界面语言', system: '跟随系统', claude: 'Anthropic API 密钥（Claude）', openai: 'OpenAI API 密钥',
  },
  tools: {
    invalidJson: '参数不是有效的 JSON，请检查引号和逗号。', objectRequired: '参数需要是 JSON 对象。',
    run: '调用工具', running: '调用中…', loading: '正在读取工具…', empty: '没有已启用的工具。',
    tool: '工具', schema: '参数格式', argsJson: '调用参数（JSON）', args: '调用参数',
    pending: '等待结果', failed: '失败', done: '完成', error: '错误信息', result: '返回结果', emptyResult: '（空结果）',
  },
  client: {
    listTools: '读取工具失败（HTTP {{status}}）', callTool: '调用工具失败（HTTP {{status}}）',
    health: '引擎状态检查失败（HTTP {{status}}）', create: '创建对话失败（HTTP {{status}}）',
    update: '更新对话失败（HTTP {{status}}）', remove: '删除对话失败（HTTP {{status}}）', socket: '无法连接到引擎',
  },
};

export const shellEn = {
  updater: {mode: 'Update check preference', auto: 'Automatically (at startup and every six hours)', manual: 'Manually', off: 'Off', title: 'Software updates', check: 'Check for updates', install: 'Install {{version}}', confirm: 'Download and install {{version}} now? The app may restart.', checking: 'Checking for updates…', available: 'Version {{version}} is available.', current: 'You are up to date.', installing: 'Downloading and installing…', installed: 'Update installed.', failed: 'Update failed.'},
  sidebar: {
    new: 'New conversation', search: 'Search conversations…', today: 'Today', yesterday: 'Yesterday', older: 'Earlier',
    rename: 'Rename conversation', remove: 'Delete conversation',
  },
  settings: {
    title: 'Settings', close: 'Close settings', theme: 'Appearance', dark: 'Dark', light: 'Light',
    language: 'Display language', system: 'System default', claude: 'Anthropic API key (Claude)', openai: 'OpenAI API key',
  },
  tools: {
    invalidJson: 'Invalid JSON. Check the quotation marks and commas.', objectRequired: 'Enter a JSON object.',
    run: 'Run tool', running: 'Running…', loading: 'Loading tools…', empty: 'No tools are enabled.',
    tool: 'Tool', schema: 'Parameter schema', argsJson: 'Arguments (JSON)', args: 'Arguments',
    pending: 'Awaiting result', failed: 'Failed', done: 'Completed', error: 'Error', result: 'Result', emptyResult: '(Empty result)',
  },
  client: {
    listTools: 'Could not load tools (HTTP {{status}})', callTool: 'Tool call failed (HTTP {{status}})',
    health: 'Engine health check failed (HTTP {{status}})', create: 'Could not create conversation (HTTP {{status}})',
    update: 'Could not update conversation (HTTP {{status}})', remove: 'Could not delete conversation (HTTP {{status}})', socket: 'Could not connect to the engine',
  },
} satisfies typeof shellZh;
