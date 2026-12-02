import { expect, it, vi } from 'vitest';
import i18n, { getLanguagePreference, resolveLanguage, resources, setLanguagePreference, watchLanguage } from './i18n.js';

function signature(value: unknown, path = ''): string[] {
  if (typeof value === 'string') {
    expect(value.trim(), path).not.toBe('');
    return [path + ':' + [...value.matchAll(/{{\s*([^} ]+)\s*}}/g)].map(match => match[1]).sort().join(',')];
  }
  return Object.entries(value as Record<string, unknown>).flatMap(([key, child]) => signature(child, path + '.' + key)).sort();
}

it('所有命名空间的翻译键和插值参数在两种语言中一致', () => {
  expect(signature(resources.zh)).toEqual(signature(resources.en));
});

it('手动偏好可持久化，选择跟随系统后按语言优先级切换并更新页面语言', () => {
  const preferences = new Map<string, string>();
  const windowStub = Object.assign(new EventTarget(), {
    localStorage: { getItem: (key: string) => preferences.get(key), setItem: (key: string, value: string) => preferences.set(key, value) },
    navigator: { languages: ['fr', 'zh-Hans'] },
  });
  vi.stubGlobal('window', windowStub);
  vi.stubGlobal('localStorage', windowStub.localStorage);
  vi.stubGlobal('document', { documentElement: { lang: '' } });
  const cleanup = watchLanguage();
  try {
    setLanguagePreference('en');
    expect(getLanguagePreference()).toBe('en');
    expect(i18n.t('settings.title')).toBe('Settings');
    setLanguagePreference('system');
    expect(document.documentElement.lang).toBe('zh');
    expect(i18n.t('sidebar.new')).toBe('新对话');
    windowStub.navigator.languages = ['en-US'];
    windowStub.dispatchEvent(new Event('languagechange'));
    expect(document.documentElement.lang).toBe('en');
    expect(resolveLanguage('system', ['fr'])).toBe('en');
  } finally {
    cleanup();
    vi.unstubAllGlobals();
  }
});
