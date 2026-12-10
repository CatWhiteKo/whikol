import { expect, it, vi } from 'vitest';

it('恢复跟随系统偏好，实时刷新配色并保留快捷切换后的手动选择', async () => {
  const storage = new Map([['whikol.theme', 'system']]);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  const media = Object.assign(new EventTarget(), { matches: true });
  vi.stubGlobal('matchMedia', () => media);
  const setAttribute = vi.fn();
  vi.stubGlobal('document', { documentElement: { setAttribute } });
  const { useChatStore, watchSystemTheme } = await import('./chat-store.js');
  const stop = watchSystemTheme();
  expect(useChatStore.getState()).toMatchObject({ themePreference: 'system', theme: 'light' });
  media.matches = false;
  media.dispatchEvent(new Event('change'));
  expect(setAttribute).toHaveBeenLastCalledWith('data-theme', 'dark');
  expect(storage.get('whikol.theme')).toBe('system');
  useChatStore.getState().toggleTheme();
  expect(storage.get('whikol.theme')).toBe('light');
  media.dispatchEvent(new Event('change'));
  expect(useChatStore.getState()).toMatchObject({ themePreference: 'light', theme: 'light' });
  stop();
  setAttribute.mockClear();
  media.dispatchEvent(new Event('change'));
  expect(setAttribute).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
