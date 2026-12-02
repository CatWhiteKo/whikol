import { invoke, isTauri } from '@tauri-apps/api/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

export function WindowSettings() {
  const { t } = useTranslation();
  const [enabled, setEnabled] = useState<boolean>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!isTauri()) return;
    void invoke<boolean>('get_close_to_tray').then(setEnabled).catch(cause => setError(String(cause)));
  }, []);
  // 窗口归宿由原生进程控制，浏览器中的预览没有对应选项。
  if (!isTauri()) return null;
  async function change(value: boolean) {
    setSaving(true);
    setError('');
    try {
      await invoke('set_close_to_tray', { enabled: value });
      setEnabled(value);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setSaving(false);
    }
  }
  return <div>
    <label className="flex items-center gap-2 text-sm text-[var(--text-primary)]">
      <input type="checkbox" checked={enabled ?? false} disabled={enabled === undefined || saving}
        onChange={event => void change(event.target.checked)} />
      {t('settings.closeToTray')}
    </label>
    {error && <p role="alert">{error}</p>}
    <AutostartSettings />
  </div>;
}

interface AutostartStatus {
  available: boolean;
  enabled: boolean | null;
}

function AutostartSettings() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<AutostartStatus>();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<'read' | 'write'>();
  const lifecycle = useRef({ active: false, request: 0, busy: false });
  const current = (request: number) => lifecycle.current.active && lifecycle.current.request === request;

  const load = useCallback(async () => {
    const state = lifecycle.current;
    if (!state.active || state.busy) return;
    const request = ++state.request;
    setLoading(true);
    setError(undefined);
    try {
      const result = await invoke<AutostartStatus>('get_autostart');
      if (state.active && state.request === request) setStatus(result);
    } catch {
      if (state.active && state.request === request) {
        setStatus(undefined);
        setError('read');
      }
    } finally {
      if (state.active && state.request === request) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const state = lifecycle.current;
    state.active = true;
    void load();
    // 关闭设置后不可把迟到回执应用到新打开的设置；IPC 本身不提供可取消的系统调用。
    return () => { state.active = false; state.request++; };
  }, [load]);

  async function change(enabled: boolean) {
    const state = lifecycle.current;
    if (!state.active || state.busy || !status?.available || status.enabled === null || loading) return;
    state.busy = true;
    const request = ++state.request;
    setSaving(true);
    setError(undefined);
    try {
      const actual = await invoke<AutostartStatus>('set_autostart', { enabled });
      if (current(request)) setStatus(actual);
    } catch {
      if (!current(request)) return;
      // 系统写入可能部分完成；重新读取实际状态，不能把旧状态或请求值当作结果。
      setStatus(undefined);
      const actual = await invoke<AutostartStatus>('get_autostart').catch(() => undefined);
      if (current(request)) {
        setStatus(actual);
        setError('write');
      }
    } finally {
      state.busy = false;
      if (current(request)) setSaving(false);
    }
  }

  if (status && !status.available) {
    return <p className="mt-2 text-xs text-[var(--text-secondary)]">{t('settings.autostartUnavailable')}</p>;
  }
  return <div className="mt-3 space-y-1">
    <label className="flex items-center gap-2 text-sm text-[var(--text-primary)]">
      <input type="checkbox" checked={status?.enabled ?? false} disabled={loading || saving || status?.enabled == null}
        onChange={event => void change(event.target.checked)} />
      {t('settings.autostart')}
    </label>
    <p className="text-xs text-[var(--text-secondary)]">{t('settings.autostartHelp')}</p>
    {(loading || saving) && <p role="status" className="text-xs">{t(loading ? 'settings.autostartLoading' : 'settings.autostartSaving')}</p>}
    {error && <p role="alert" className="text-sm text-red-500">{t(error === 'read' ? 'settings.autostartReadError' : 'settings.autostartWriteError')}</p>}
    {error && !loading && !saving && <button type="button" className="text-xs underline" onClick={() => void load()}>{t('settings.autostartRetry')}</button>}
  </div>;
}
