import { afterEach, expect, it, vi } from 'vitest';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { scheduleUpdateChecks, useUpdateStore } from './update-store.js';

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(), isTauri: vi.fn() }));
afterEach(() => {
  useUpdateStore.setState(useUpdateStore.getInitialState());
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('普通浏览器和关闭模式不请求更新，手动模式只响应主动检查', async () => {
  vi.mocked(isTauri).mockReturnValue(false);
  await useUpdateStore.getState().check();
  vi.mocked(isTauri).mockReturnValue(true);
  useUpdateStore.setState({ mode: 'off' });
  await useUpdateStore.getState().check();
  useUpdateStore.setState({ mode: 'manual' });
  expect(scheduleUpdateChecks('manual')).toBeUndefined();
  await useUpdateStore.getState().check('startup');
  expect(invoke).not.toHaveBeenCalled();
  vi.mocked(invoke).mockResolvedValueOnce(null);
  await useUpdateStore.getState().check();
  expect(useUpdateStore.getState().status).toBe('current');
});

it('自动检查静默处理未启用的测试包，六小时后获取版本，确认后才下载并安装指定版本', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('window', {setInterval, clearInterval});
  vi.mocked(isTauri).mockReturnValue(true);
  vi.mocked(invoke).mockRejectedValueOnce(new Error('updater disabled')).mockResolvedValueOnce({ version: '1.2.3' });
  const cleanup = scheduleUpdateChecks('auto');
  await vi.advanceTimersByTimeAsync(0);
  expect(useUpdateStore.getState().status).toBe('idle');
  expect(useUpdateStore.getState().error).toBeUndefined();
  await vi.advanceTimersByTimeAsync(6 * 60 * 60 * 1000);
  expect(useUpdateStore.getState().release?.version).toBe('1.2.3');
  await useUpdateStore.getState().install(() => false);
  expect(invoke).toHaveBeenCalledTimes(2);
  await useUpdateStore.getState().install((version) => version === '1.2.3');
  expect(invoke).toHaveBeenLastCalledWith('updater_install', {version: '1.2.3'});
  cleanup?.();
});
