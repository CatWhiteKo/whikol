export const memoryZh = {
  title: '记忆管理', back: '返回聊天', query: '搜索记忆', search: '搜索', empty: '暂无记忆', noMatch: '没有找到相关记忆',
  edit: '编辑', remove: '删除', save: '保存', cancel: '取消', confirm: '确认删除这条记忆？', loading: '正在读取记忆…',
  source: '来源会话', text: '记忆内容', requestFailed: '记忆请求失败（HTTP {{status}}）',
};
export const memoryEn: Record<keyof typeof memoryZh, string> = {
  title: 'Memory', back: 'Back to chat', query: 'Search memories', search: 'Search', empty: 'No memories yet', noMatch: 'No matching memories',
  edit: 'Edit', remove: 'Delete', save: 'Save', cancel: 'Cancel', confirm: 'Delete this memory?', loading: 'Loading memories…',
  source: 'Source conversation', text: 'Memory text', requestFailed: 'Memory request failed (HTTP {{status}})',
};
