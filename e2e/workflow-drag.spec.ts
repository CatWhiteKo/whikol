import { expect, test } from '@playwright/test';

test('工作流指针和键盘移动、取消、非负边界与保存坐标一致', async ({ context, page }) => {
  await context.route('http://127.0.0.1:19831/**', route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({ json: path === '/preferences'
      ? { preferences: { language: 'zh', theme: 'dark' } } : { [path.slice(1)]: [] } });
  });
  await page.goto(process.env.WHIKOL_E2E_URL! + '/#/workflow');
  const input = page.locator('[data-workflow-node="input"]');
  const output = page.locator('[data-workflow-node="output"]');
  const coordinates = (selector: string) => page.locator(selector).evaluate(element => {
    const style = (element as HTMLElement).style;
    return { x: Number.parseFloat(style.left), y: Number.parseFloat(style.top) };
  });
  await expect(input).toBeVisible();
  await output.scrollIntoViewIfNeeded();
  const box = await output.boundingBox();
  if (!box) throw new Error('输出节点不可见');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 - 45, box.y + box.height / 2 + 20, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => coordinates('[data-workflow-node="output"]')).toEqual({ x: 195, y: 80 });

  await input.focus();
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect.poll(() => coordinates('[data-workflow-node="input"]')).toEqual({ x: 70, y: 85 });
  await page.keyboard.press('Space');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await expect.poll(() => coordinates('[data-workflow-node="input"]')).toEqual({ x: 70, y: 85 });
  await expect(page).toHaveURL(/#\/workflow$/);

  await input.focus();
  await page.keyboard.press('Space');
  for (let step = 0; step < 4; step++) await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await expect.poll(() => coordinates('[data-workflow-node="input"]')).toEqual({ x: 0, y: 85 });
  await page.getByRole('textbox', { name: '模板名称', exact: true }).fill('dnd-kit验证');
  await page.getByRole('button', { name: '保存模板', exact: true }).click();
  const saved = await page.evaluate(() => Object.entries(localStorage).find(([key]) => key.includes('workflow'))?.[1]);
  expect(saved).toBeDefined();
  const templates = JSON.parse(saved!) as Array<[string, { nodes: Array<{ id: string; x: number; y: number }> }]>;
  expect(templates.find(([name]) => name === 'dnd-kit验证')?.[1].nodes).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: 'input', x: 0, y: 85 }), expect.objectContaining({ id: 'output', x: 195, y: 80 }),
  ]));
});
