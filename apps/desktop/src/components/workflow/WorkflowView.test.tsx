import { Writable } from 'node:stream';
import type { ReactNode } from 'react';
import { renderToPipeableStream, renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import App from '../../App.js';
import i18n from '../../i18n.js';
import type * as ChatStoreModule from '../../stores/chat-store.js';
import { parseFlow, preset } from '../../lib/workflows.js';
import { PluginCard } from '../plugins/PluginsView.js';

vi.hoisted(() => vi.stubGlobal('localStorage', { getItem: () => null }));
vi.mock('../../stores/chat-store.js', async (load) => {
  const actual = await load<typeof ChatStoreModule>();
  return { ...actual, useChatStore: actual.useChatStore.getState };
});

function renderLoadedRoute(element: ReactNode): Promise<string> {
  // 路由真实使用 Suspense，必须等全部模块完成，不能把加载占位当成最终页面断言。
  return new Promise((resolve, reject) => {
    let html = '';
    const output = new Writable({
      write(chunk: Buffer, _encoding, callback) { html += chunk.toString('utf8'); callback(); },
      final(callback) { resolve(html); callback(); },
    });
    output.on('error', reject);
    const stream = renderToPipeableStream(element, {
      onAllReady() { stream.pipe(output); },
      onShellError: reject,
      onError: reject,
    });
  });
}

it('桌面侧栏显示工作流入口，导航状态切换后主区呈现内置模板、六类节点和运行表单', async () => {
  await i18n.changeLanguage('en');
  expect(renderToStaticMarkup(<MemoryRouter><App /></MemoryRouter>)).toMatch(/<aside[\s\S]*?>Workflows<\/button>/);
  const html = await renderLoadedRoute(<MemoryRouter initialEntries={['/workflow']}><App /></MemoryRouter>);
  expect(html).toContain('Map–Reduce');
  expect(html).toContain('Review Chain');
  for (const type of ['input', 'agent', 'tool', 'condition', 'merge', 'output']) {
    expect(html).toContain('<option value="' + type + '"');
  }
  expect(html).toContain('This is my first workflow.');
  expect(html).toMatch(/type="submit"(?![^>]* disabled="")[^>]*>Run</);
  for (const type of ['echo', 'map', 'review'] as const) {
    const flow = preset(type);
    expect(parseFlow(JSON.parse(JSON.stringify(flow)))).toEqual(flow);
  }
});

it('记忆侧栏入口和主界面使用同一导航状态，搜索框随语言切换', async () => {
  await i18n.changeLanguage('zh');
  const zh = await renderLoadedRoute(<MemoryRouter initialEntries={['/memory']}><App /></MemoryRouter>);
  expect(zh).toMatch(/<aside[\s\S]*?>记忆管理<\/button>/);
  expect(zh).toMatch(/<main[\s\S]*?role="search"[\s\S]*?aria-label="搜索记忆"/);
  await i18n.changeLanguage('en');
  expect(await renderLoadedRoute(<MemoryRouter initialEntries={['/memory']}><App /></MemoryRouter>)).toContain('aria-label="Search memories"');
});

it('已禁用插件仍可编辑配置、重载、启用或卸载，各字段按引擎给出的类型显示', async () => {
  await i18n.changeLanguage('en');
  expect(await renderLoadedRoute(<MemoryRouter initialEntries={['/plugins']}><App /></MemoryRouter>)).toMatch(/<main[\s\S]*?>Plugins<\/h1>/);
  const html = renderToStaticMarkup(<PluginCard update={() => {}} plugin={{
    id: 'example', name: 'Example', installed: true, enabled: false, config: { paths: ['a,b', 'c'] },
    configSchema: { type: 'object', properties: {
      mode: { type: 'string', enum: ['fast', 'slow'] }, paths: { type: 'array', items: {type: 'string'} }, model: { type: 'string' },
    }, required: ['paths'] },
  }} />);
  expect(html).toContain('<textarea');
  expect(html).toContain('a,b\nc');
  expect(html).toContain('<option>fast</option>');
  expect(html).toContain('name="model"');
  for (const action of ['Enable', 'Apply and reload', 'Uninstall']) expect(html).toContain(action);
});
