import { invoke, isTauri } from '@tauri-apps/api/core';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

type Mode = 'off' | 'local' | 'send';
interface Status { mode: Mode; receiver: string | null }
const endpoint = 'http://127.0.0.1:19831/diagnostics/crash';

export function CrashSettings() {
  const { t } = useTranslation();
  const [status, setStatus] = useState<Status>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!isTauri()) return;
    const controller = new AbortController();
    void fetch(endpoint, { signal: controller.signal }).then(async response => {
      if (response.ok) setStatus(await response.json() as Status);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, []);
  async function change(mode: Mode) {
    setBusy(true);
    setFailed(false);
    try {
      const token = await invoke<string>('tool_permission_token');
      const response = await fetch(endpoint, { method: 'PUT', redirect: 'error',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ mode }) });
      if (!response.ok) throw new Error('configuration');
      setStatus(await response.json() as Status);
    } catch { setFailed(true); } finally { setBusy(false); }
  }
  if (!status && !failed) return null;
  return <div>{status && <label className="block text-sm">{t('crash.title')}
    <select value={status.mode} disabled={busy} onChange={e => void change(e.target.value as Mode)} className="ml-2 rounded border p-1">
      <option value="off">{t('crash.off')}</option><option value="local">{t('crash.local')}</option>
      {status.receiver && <option value="send">{t('crash.send', { receiver: status.receiver })}</option>}
    </select><span className="block text-xs">{t('crash.help')}</span></label>}
    {failed && <p role="alert">{t('crash.error')}</p>}</div>;
}
