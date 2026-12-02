import { expect, test } from '@playwright/test';

test('Markdown层级列表引用长表与无语言代码块在宽窄屏完整渲染', async ({ context, page }, info) => {
  const lines = Array.from({ length: 60 }, (_, index) => `plain line ${index + 1}`).join('\n');
  const content = '# 一级标题\n\n正文含有 `inline sample`、**粗体**与~~删除线~~。\n\n## 二级标题\n\n### 三级标题\n\n#### 四级标题\n\n##### 五级标题\n\n###### 六级标题\n\n1. 有序一\n2. 有序二\n\n- 无序一\n- 无序二\n\n- [x] 已办任务\n- [ ] 待办任务\n\n> 这是引用中的正文。\n\n| ' + Array.from({ length: 8 }, (_, index) => `长列标题${index}`).join(' | ') + ' |\n| ' + Array(8).fill('---').join(' | ') + ' |\n| ' + Array(8).fill('需要横向阅读的内容').join(' | ') + ' |\n\n```\n' + lines + '\n```\n\n```c++\nstd::cout << 1;\n```\n\n```c#\nConsole.WriteLine(1);\n```\n\n```mermaid\ngraph LR\n  A[开始] --> B[结束]\n```';
  await context.addInitScript(() => {
    const copied: string[] = [];
    Object.assign(window, { __markdownCopies: copied });
    // 复制仅记录在测试内存中，不触碰本机剪贴板。
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { copied.push(text); } } });
  });
  await context.route('http://127.0.0.1:19831/**', route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({ json: path === '/health' ? { status: 'ok', storage: true }
      : path === '/conversations' ? { conversations: [{ id: 'markdown', title: 'Markdown验收', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' }] }
      : path.endsWith('/messages') ? { messages: [{ id: 'answer', role: 'assistant', content: [{ type: 'text', text: content }] }] }
      : path === '/providers' ? { providers: [{ id: 'local', name: 'local', models: ['model'] }] } : { agents: [] } });
  });
  await page.goto(process.env.WHIKOL_E2E_URL!);
  const markdown = page.locator('.whikol-markdown');
  await expect(markdown.getByRole('heading', { name: '一级标题', exact: true })).toBeVisible();
  const sizes = await markdown.locator('h1,h2,h3,h4,h5,h6').evaluateAll(nodes => nodes.map(node => parseFloat(getComputedStyle(node).fontSize)));
  expect(sizes).toHaveLength(6);
  for (let index = 1; index < sizes.length; index++) expect(sizes[index - 1]).toBeGreaterThan(sizes[index]);
  expect(await markdown.locator('ol').evaluate(node => getComputedStyle(node).listStyleType)).toBe('decimal');
  expect(await markdown.locator('ul').first().evaluate(node => getComputedStyle(node).listStyleType)).toBe('disc');
  expect(await markdown.locator('.task-list-item').first().evaluate(node => getComputedStyle(node).listStyleType)).toBe('none');
  await expect(markdown.getByRole('checkbox')).toHaveCount(2);
  expect(await markdown.locator('blockquote').evaluate(node => parseFloat(getComputedStyle(node).borderTopWidth))).toBeGreaterThan(0);
  const table = markdown.getByRole('region', { name: '消息表格（可横向滚动）' });
  expect(await table.evaluate(node => node.scrollWidth > node.clientWidth && getComputedStyle(node).overflowX === 'auto')).toBe(true);
  await table.focus();
  await expect(table).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => table.evaluate(node => node.scrollLeft)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const plain = markdown.locator('[data-code-language="text"]');
  await expect(plain.getByRole('button', { name: '复制', exact: true })).toBeVisible();
  await expect(plain.locator('span').first()).toHaveText('text');
  const codeScroll = plain.locator('.overflow-auto').first();
  expect(await codeScroll.evaluate(node => node.scrollHeight > node.clientHeight && node.clientHeight <= 500)).toBe(true);
  await plain.getByRole('button', { name: '复制', exact: true }).click();
  expect(await page.evaluate(() => (window as unknown as { __markdownCopies: string[] }).__markdownCopies)).toEqual([lines]);
  for (const language of ['c++', 'c#']) {
    const block = markdown.locator(`[data-code-language="${language}"]`);
    await expect(block.locator('span').first()).toHaveText(language);
    await expect(block.locator('pre.shiki')).toHaveCount(1);
  }
  await expect(markdown.locator('p > code').first()).toHaveText('inline sample');
  await expect(markdown.getByRole('img', { name: 'Mermaid 图表' })).toBeVisible();
  await markdown.getByRole('heading', { name: '一级标题', exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('markdown-layout.png') });
});
