import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isTauri } from '@tauri-apps/api/core';
import { engineClient, type ToolPermission } from '../../lib/engine-client.js';

export function ToolPermissions() {
  const { t } = useTranslation('plugins');
  const [tools, setTools] = useState<ToolPermission[]>([]);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(false);
    void engineClient.listToolPermissions(controller.signal).then((result) => {
      if (!controller.signal.aborted) setTools(result);
    }).catch(() => {
      if (!controller.signal.aborted) setError(true);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [revision]);
  return <section aria-labelledby="tool-permissions-title" className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-4">
    <h2 id="tool-permissions-title" className="font-semibold">{t('permissions')}</h2>
    <p className="my-1 text-sm text-[var(--text-secondary)]">{t('permissionScope')}</p>
    {!isTauri() && <p className="text-sm">{t('desktopOnly')}</p>}
    {loading && <p role="status">{t('loadingTools')}</p>}
    {error && <p role="alert">{t('permissionError')} <button className="underline" onClick={() => setRevision(revision + 1)}>{t('retry')}</button></p>}
    {!loading && !error && (tools.length ? tools.map((tool) => <PermissionRow key={tool.name} tool={tool}/>) : <p>{t('noTools')}</p>)}
  </section>;
}

function PermissionRow({ tool }: { tool: ToolPermission }) {
  const { t } = useTranslation('plugins');
  const [allowed, setAllowed] = useState(tool.allowed);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function change(next: boolean) {
    const previous = allowed;
    setBusy(true);
    setFailed(false);
    setAllowed(next);
    try {
      const confirmed = await engineClient.setToolPermission(tool.name, next);
      setAllowed(confirmed.allowed);
    } catch {
      // 保留最后一次确认过的授权，使写入失败后仍可按原状态重试。
      setAllowed(previous);
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return <div className="border-t border-[var(--border)] py-2">
    <label className="flex items-center gap-3 text-sm">
      <input type="checkbox" checked={allowed} disabled={busy || !isTauri()} onChange={(event) => void change(event.target.checked)} />
      <span className="min-w-0 flex-1 break-all">{tool.name}</span>
      <span role="status" className="text-[var(--text-secondary)]">{t(busy ? 'saving' : allowed ? 'allowed' : 'denied')}</span>
    </label>
    {failed && <p role="alert" className="mt-1 text-sm text-red-500">{t('saveError')}</p>}
  </div>;
}
