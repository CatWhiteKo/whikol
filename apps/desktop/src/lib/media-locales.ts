export const mediaZh = {
  attach: '添加附件', drop: '或将图片、文本文件拖到这里', remove: '移除 {{name}}',
  preview: '预览 {{name}}', loading: '正在读取附件…', unsupported: '不支持此文件类型：{{name}}',
  size: '图片不能超过 5 MiB，文本不能超过 256 KiB：{{name}}', count: '每条消息最多添加 4 个附件',
  invalidText: '不是有效的 UTF-8 文本：{{name}}', failure: '无法读取文件：{{name}}',
  copy: '复制', copied: '已复制', run: '运行表达式', result: '运行结果',
  expression: '支持有限的 JavaScript 数值运算、Math 函数和 console.log。', rejected: '无法运行该表达式',
  diagram: 'Mermaid 图表', diagramError: '图表无法渲染，已显示源码。',
};
export const mediaEn: typeof mediaZh = {
  attach: 'Add attachments', drop: 'or drop images and text files here', remove: 'Remove {{name}}',
  preview: 'Preview {{name}}', loading: 'Reading attachments…', unsupported: 'Unsupported file type: {{name}}',
  size: 'Images must be at most 5 MiB and text files 256 KiB: {{name}}', count: 'Up to 4 attachments per message',
  invalidText: 'Not a valid UTF-8 text file: {{name}}', failure: 'Unable to read file: {{name}}',
  copy: 'Copy', copied: 'Copied', run: 'Run expression', result: 'Result',
  expression: 'Supports a subset of JavaScript arithmetic, Math functions and console.log.', rejected: 'Cannot run this expression',
  diagram: 'Mermaid diagram', diagramError: 'Could not render this diagram. Source shown below.',
};
