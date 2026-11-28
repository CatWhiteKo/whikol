import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import App from '../../App.js';
import i18n from '../../i18n.js';
import type * as ChatStoreModule from '../../stores/chat-store.js';
import { parseFlow, preset } from '../../lib/workflows.js';
import { PluginCard } from '../plugins/PluginsView.js';

vi.hoisted(() => vi.stubGlobal('localStorage', { getItem: () => null }));
vi.mock('../../stores/chat-store.js', async (load) => {
  const { useChatStore } = await load<typeof ChatStoreModule>();
  return { useChatStore: useChatStore.getState };
});

it('桌面侧栏显示工作流入口，导航状态切换后主区呈现两套模板、六类节点和运行表单', async () => {
  await i18n.changeLanguage('en');
  const { useChatStore } = await vi.importActual<typeof ChatStoreModule>('../../stores/chat-store.js');
  expect(renderToStaticMarkup(<App />)).toMatch(/<aside[\s\S]*?>Workflows<\/button>/);
  useChatStore.getState().setPage('workflow');
  const html = renderToStaticMarkup(<App />);
  expect(html).toContain('Map–Reduce');
  expect(html).toContain('Review Chain');
  for (const type of ['input', 'agent', 'tool', 'condition', 'merge', 'output']) {
    expect(html).toContain('<option value="' + type + '"');
  }
  expect(html).toMatch(/type="submit"[^>]*disabled=""[^>]*>Run</);
  for (const type of ['map', 'review'] as const) {
    const flow = preset(type);
    expect(parseFlow(JSON.parse(JSON.stringify(flow)))).toEqual(flow);
  }
});

it('记忆侧栏入口和主界面使用同一导航状态，搜索框随语言切换', async () => {
  const { useChatStore } = await vi.importActual<typeof ChatStoreModule>('../../stores/chat-store.js');
  useChatStore.getState().setPage('memory');
  await i18n.changeLanguage('zh');
  const zh = renderToStaticMarkup(<App />);
  expect(zh).toMatch(/<aside[\s\S]*?>记忆管理<\/button>/);
  expect(zh).toMatch(/<main[\s\S]*?role="search"[\s\S]*?aria-label="搜索记忆"/);
  await i18n.changeLanguage('en');
  expect(renderToStaticMarkup(<App />)).toContain('aria-label="Search memories"');
});

it('已禁用插件仍可编辑配置、重载、启用或卸载，各字段按引擎给出的类型显示', async () => {
  const { useChatStore } = await vi.importActual<typeof ChatStoreModule>('../../stores/chat-store.js');
  useChatStore.getState().setPage('plugins');
  await i18n.changeLanguage('en');
  expect(renderToStaticMarkup(<App />)).toMatch(/<main[\s\S]*?>Plugins<\/h1>/);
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
