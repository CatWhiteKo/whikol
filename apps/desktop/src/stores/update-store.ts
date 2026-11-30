import { invoke, isTauri } from '@tauri-apps/api/core';
import { create } from 'zustand';

interface Release { version: string; body?: string }
export type UpdateMode = 'auto' | 'manual' | 'off';
const modeKey = 'whikol.updater.mode';
const savedMode = typeof window !== 'undefined' ? window.localStorage.getItem(modeKey) : null;
type Status = 'idle' | 'checking' | 'current' | 'available' | 'installing' | 'installed' | 'failed';
interface UpdateState {
  status: Status;
  release?: Release;
  error?: string;
  started: boolean;
  mode: UpdateMode;
  setMode: (mode: UpdateMode) => void;
  check: (reason?: 'startup' | 'interval' | 'manual') => Promise<void>;
  install: (confirm: (version: string) => boolean) => Promise<void>;
}

export const useUpdateStore = create<UpdateState>((set, get) => ({
  status: 'idle',
  started: false,
  mode: savedMode === 'manual' || savedMode === 'off' ? savedMode : 'auto',
  setMode: (mode) => {
    window.localStorage.setItem(modeKey, mode);
    set({ mode, started: false, error: undefined, release: undefined, status: 'idle' });
  },
  check: async (reason = 'manual') => {
    const { started, status, mode } = get();
    if (!isTauri() || mode === 'off' || (mode !== 'auto' && reason !== 'manual') ||
        (reason === 'startup' && started) || status === 'checking' || status === 'installing' || status === 'installed') return;
    // StrictMode 会重复挂载组件，启动检查只需访问更新服务一次。
    set({ started: true, status: 'checking', error: undefined, release: undefined });
    try {
      const release = await invoke<Release | null>('updater_check');
      set(release ? { status: 'available', release } : { status: 'current' });
    } catch (cause) {
      // 预览包可能没有配置更新服务。只有主动发起的检查才向用户提示失败。
      set(reason !== 'manual' ? { status: 'idle' } : { status: 'failed', error: String(cause) });
    }
  },
  install: async (confirm) => {
    const { release, status } = get();
    if (!isTauri() || get().mode === 'off' || !release || (status !== 'available' && status !== 'failed') || !confirm(release.version)) return;
    set({ status: 'installing', error: undefined });
    try {
      await invoke('updater_install', { version: release.version });
      set({ status: 'installed', release: undefined });
    } catch (cause) {
      set({ status: 'failed', error: String(cause) });
    }
  },
}));

export function scheduleUpdateChecks(mode: UpdateMode) {
  if (!isTauri() || mode !== 'auto') return;
  void useUpdateStore.getState().check('startup');
  const timer = window.setInterval(() => void useUpdateStore.getState().check('interval'), 6 * 60 * 60 * 1000);
  return () => window.clearInterval(timer);
}
