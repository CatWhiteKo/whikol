import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { invoke, isTauri } from '@tauri-apps/api/core';

export function LogSettings() {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<'engine' | 'host'>();
  async function download(source: 'engine' | 'host') {
    setBusy(true);
    setError(undefined);
    try {
      // 宿主导出走原生 IPC，引擎已停止时仍可取得退出码和进程生命周期记录。
      let data: Blob;
      if (source === 'host') {
        data = new Blob([await invoke<string>('export_host_logs')], { type: 'application/x-ndjson' });
      } else {
        const response = await fetch('http://127.0.0.1:19831/diagnostics/logs');
        if (!response.ok) throw new Error('export');
        data = await response.blob();
      }
      const url = URL.createObjectURL(data);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `whikol-${source}-${crypto.randomUUID()}.jsonl`;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch { setError(source); }
    finally { setBusy(false); }
  }
  return <div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={() => void download('engine')}
    className="rounded border border-[var(--border)] px-3 py-2 text-sm">{t('logs.export')}</button>
    {isTauri() && <button type="button" disabled={busy} onClick={() => void download('host')}
      className="rounded border border-[var(--border)] px-3 py-2 text-sm">{t('logs.exportHost')}</button>}
    {error && <p role="alert">{t(error === 'host' ? 'logs.hostError' : 'logs.error')}</p>}</div>;
}
