import { isTauri } from '@tauri-apps/api/core';
import { useTranslation } from 'react-i18next';
import { useUpdateStore, type UpdateMode } from '../../stores/update-store.js';

export function UpdateSettings() {
  const { t } = useTranslation();
  const { status, release, error, check, install, mode, setMode } = useUpdateStore();
  if (!isTauri()) return null;
  const busy = status === 'checking' || status === 'installing' || status === 'installed';
  const buttonStyle = 'rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm disabled:opacity-50';
  return <section aria-labelledby="update-title" className="space-y-2 border-t border-[var(--border)] pt-3">
    <h3 id="update-title" className="text-sm font-medium">{t('updater.title')}</h3>
    <select value={mode} aria-label={t('updater.mode')} className={buttonStyle + ' bg-[var(--bg-tertiary)]'} disabled={busy} onChange={(event) => setMode(event.target.value as UpdateMode)}>
      {(['auto', 'manual', 'off'] as const).map((option) => <option key={option} value={option}>{t('updater.' + option)}</option>)}
    </select>
    <div className="flex gap-2">
      <button type="button" disabled={busy || mode === 'off'} className={buttonStyle} onClick={() => void check()}>{t('updater.check')}</button>
      {release && <button type="button" disabled={busy} className={buttonStyle} onClick={() =>
        void install((version) => window.confirm(t('updater.confirm', {version})))
      }>{t('updater.install', {version: release.version})}</button>}
    </div>
    {status !== 'idle' && status !== 'failed' && <p role="status" className="text-xs">{t('updater.' + status, {version: release?.version})}</p>}
    {release?.body && <p className="max-h-32 overflow-auto whitespace-pre-wrap break-words text-xs">{release.body}</p>}
    {error && <p role="alert" className="text-sm text-red-500">{t('updater.failed')} {error}</p>}
  </section>;
}
