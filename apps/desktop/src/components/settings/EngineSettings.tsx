import { invoke, isTauri } from '@tauri-apps/api/core';
import { RotateCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useChatStore } from '../../stores/chat-store.js';

interface EngineStatus {
  running: boolean;
  healthy: boolean;
  startup_engine_ms: number | null;
  startup_ui_ms: number | null;
}

export function EngineSettings() {
  const { t } = useTranslation();
  const streaming = useChatStore(state => state.isStreaming);
  const [status, setStatus] = useState<EngineStatus>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!isTauri() || busy) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const result = await invoke<EngineStatus>('get_engine_status').catch(() => undefined);
      if (!active) return;
      setStatus(result);
      // 等待上一轮探测结束，避免慢回执覆盖较新的状态。
      timer = setTimeout(() => void poll(), 1000);
    };
    void poll();
    return () => { active = false; clearTimeout(timer); };
  }, [busy]);

  if (!isTauri()) return null;
  async function restart() {
    const chat = useChatStore.getState();
    if (busy || chat.isStreaming) return;
    setBusy(true);
    setError('');
    useChatStore.setState({ engineHealthy: false });
    try {
      await invoke('restart_engine');
      // IPC 返回后子进程还可能在初始化。探测通过再刷新聊天的数据。
      const deadline = Date.now() + 5000;
      do {
        const result = await invoke<EngineStatus>('get_engine_status');
        setStatus(result);
        if (!result.running) break;
        if (result.healthy) {
          await chat.loadInitial();
          if (useChatStore.getState().engineHealthy) {
            window.dispatchEvent(new Event('whikol-engine-ready'));
            return;
          }
        }
        await new Promise(resolve => setTimeout(resolve, 250));
      } while (Date.now() < deadline);
      setError(t('engineSettings.failed'));
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  }

  const label = busy ? 'restarting' : !status ? 'unknown' : status.healthy ? 'ready' : status.running ? 'waiting' : 'stopped';
  // 保留空测量和零毫秒的区别，便于验收时识别尚未收到的回执。
  const duration = (ms?: number | null) => ms == null ? t('engineSettings.unmeasured') : t('engineSettings.milliseconds', { ms });
  return <section aria-labelledby="engine-settings-title" className="space-y-2 border-t border-[var(--border)] pt-3">
    <h3 id="engine-settings-title" className="text-sm font-medium">{t('engineSettings.title')}</h3>
    <p role="status" className="text-xs">{t('engineSettings.' + label)}</p>
    <dl className="space-y-1 text-xs">
      <div className="flex flex-wrap justify-between gap-x-3">
        <dt>{t('engineSettings.startupEngine')}</dt>
        <dd className="tabular-nums">{duration(status?.startup_engine_ms)}</dd>
      </div>
      <div className="flex flex-wrap justify-between gap-x-3">
        <dt>{t('engineSettings.startupFrame')}</dt>
        <dd className="tabular-nums">{duration(status?.startup_ui_ms)}</dd>
      </div>
    </dl>
    <button type="button" disabled={busy || streaming}
      className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm disabled:opacity-50"
      onClick={() => void restart()}>
      <RotateCw className="h-4 w-4" aria-hidden="true" />
      {t('engineSettings.restart')}
    </button>
    {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
  </section>;
}
