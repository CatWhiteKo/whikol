export const workflowZh = {
  dragRole: '可移动节点', dragInstructions: '按空格或回车开始移动，方向键调整位置，再按空格或回车确认，Escape取消。',
  dragStarted: '开始移动节点{{id}}。', dragMoved: '节点{{id}}已水平移动{{x}}、垂直移动{{y}}像素。', dragEnded: '节点{{id}}移动已确认。', dragCancelled: '节点{{id}}移动已取消。',
  echo: '输入回显', sampleGoal: '这是我的第一个工作流。',
  heading: '工作流', back: '返回聊天', basic: '自动协作', debate: '辩论', workflow: '工作流画布', goal: '任务目标', agents: '参与角色', judge: '裁判角色', rounds: '辩论轮数',
  run: '运行', running: '运行中…', result: '运行结果', steps: '执行步骤', input: '输入', agent: '角色', tool: '工具', condition: '条件', merge: '合并', output: '输出',
  newNode: '添加节点', from: '起点', to: '终点', when: '条件分支', always: '始终', true: '满足', false: '不满足', link: '连接', unlink: '断开', node: '配置节点',
  remove: '移除节点', choose: '请选择', prompt: '节点提示词', toolName: '工具名称', args: '调用参数（JSON 对象）', contains: '包含文本', badArgs: '工具参数必须是 JSON 对象。',
  templates: '模板', templateName: '模板名称', save: '保存模板', import: '导入 JSON', export: '导出 JSON', invalid: '工作流 JSON 无效。', missing: '请为角色和工具节点指定角色，为工具节点选择允许的工具。',
  saved: '模板已保存', edges: '连线', overwrite: '覆盖同名模板？', emptyRoles: '请先在聊天页创建所需角色。', apiError: '运行失败（HTTP {{status}}）',
};
export const workflowEn: Record<keyof typeof workflowZh, string> = {
  dragRole: 'Movable node', dragInstructions: 'Press Space or Enter to start moving, use arrow keys to adjust, then Space or Enter to confirm. Press Escape to cancel.',
  dragStarted: 'Started moving node {{id}}.', dragMoved: 'Node {{id}} moved {{x}} pixels horizontally and {{y}} pixels vertically.', dragEnded: 'Confirmed moving node {{id}}.', dragCancelled: 'Cancelled moving node {{id}}.',
  echo: 'Echo input', sampleGoal: 'This is my first workflow.',
  heading: 'Workflows', back: 'Back to chat', basic: 'Collaboration', debate: 'Debate', workflow: 'Workflow canvas', goal: 'Goal', agents: 'Participants', judge: 'Judge', rounds: 'Rounds',
  run: 'Run', running: 'Running…', result: 'Result', steps: 'Execution steps', input: 'Input', agent: 'Agent', tool: 'Tool', condition: 'Condition', merge: 'Merge', output: 'Output',
  newNode: 'Add node', from: 'From', to: 'To', when: 'Branch', always: 'Always', true: 'True', false: 'False', link: 'Connect', unlink: 'Disconnect', node: 'Edit node',
  remove: 'Remove node', choose: 'Select', prompt: 'Node prompt', toolName: 'Tool name', args: 'Arguments (JSON object)', contains: 'Contains text', badArgs: 'Tool arguments must be a JSON object.',
  templates: 'Templates', templateName: 'Template name', save: 'Save template', import: 'Import JSON', export: 'Export JSON', invalid: 'Invalid workflow JSON.', missing: 'Assign agents to agent and tool nodes, and select an allowed tool for each tool node.',
  saved: 'Template saved', edges: 'Connections', overwrite: 'Replace the template with this name?', emptyRoles: 'Create the required roles in chat first.', apiError: 'Run failed (HTTP {{status}})',
};
