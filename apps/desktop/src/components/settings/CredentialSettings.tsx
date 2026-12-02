import { invoke, isTauri } from '@tauri-apps/api/core';
import { useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { engineClient } from '../../lib/engine-client.js';
import { useChatStore } from '../../stores/chat-store.js';

const providers = ['claude', 'openai', 'deepseek', 'gemini'] as const;
const field = 'w-full rounded-lg border border-[var(--border)] bg-[var(--bg-tertiary)] px-3 py-2 text-sm';

export function CredentialSettings() {
  const { t } = useTranslation();
  const [password, setPassword] = useState('');
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [removed, setRemoved] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const pending = useRef(false);
  const demo = useChatStore(s => s.providers.some(p => p.id === 'demo'));
  const [legacy, setLegacy] = useState(() => Boolean(localStorage.getItem('whikol.apiKeys')));
  const enabled = isTauri() && !demo;

  async function refreshProviders() {
    setStatus('refreshing');
    try {
      const available = await engineClient.listProviders();
      useChatStore.setState(state => ({
        providers: available,
        ...(state.selectedProviderId !== 'auto' && !available.some(p => p.id === state.selectedProviderId)
          ? { selectedProviderId: 'auto', selectedModelId: '' } : {}),
      }));
      setStatus('applied');
    } catch {
      // 密钥已被宿主保存并交给引擎；清单读取失败不能误报写入失败，更不能重新提交密钥。
      setStatus('refreshFailed');
    }
  }
  async function reloadProviders() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    await refreshProviders();
    pending.current = false;
    setBusy(false);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setStatus('');
    try {
      // 旧版密钥仅在用户解锁迁移时读取，加密保存和引擎确认之后再清除旧副本。
      const previous: Record<string, unknown> = legacy ? JSON.parse(localStorage.getItem('whikol.apiKeys') ?? '{}') : {};
      const values: Record<string, string | null> = {};
      const migration: Record<string, string> = {};
      for (const id of providers) {
        if (removed[id]) values[id] = null;
        else if (edits[id]?.trim()) values[id] = edits[id].trim();
        const old = previous?.[id];
        if (typeof old === 'string' && old.trim()) migration[id] = old.trim();
      }
      await invoke<string[]>('apply_provider_credentials', { password, edits: values, legacy: migration });
      if (legacy) { localStorage.removeItem('whikol.apiKeys'); setLegacy(false); }
      setPassword('');
      setEdits({});
      setRemoved({});
      await refreshProviders();
    } catch (error) {
      setStatus(error === 'unlock' || error === 'missing' || error === 'engine' ? error : 'failed');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return <form onSubmit={save} className="space-y-2">
    <h3 className="font-medium">{t('vault.title')}</h3>
    <p className="text-xs text-[var(--text-secondary)]">{t(enabled ? 'vault.help' : 'vault.desktop')}</p>
    {enabled && <fieldset disabled={busy} className="space-y-2">
      {legacy && <p role="status">{t('vault.legacy')}</p>}
      <label className="block text-sm">{t('vault.password')}
        <input required className={field} type="password" value={password} autoComplete="off" onChange={e => setPassword(e.target.value)} />
      </label>
      {providers.map(id => <div key={id}><label className="block text-sm">{t('vault.' + id)}
        <input className={field} type="password" disabled={removed[id]} value={edits[id] ?? ''} autoComplete="off" maxLength={8192}
          onChange={e => setEdits({ ...edits, [id]: e.target.value })} />
      </label><label className="inline-flex items-center gap-1 text-xs"><input type="checkbox" checked={Boolean(removed[id])}
        aria-label={t('vault.remove') + ' ' + id} onChange={e => setRemoved({ ...removed, [id]: e.target.checked })} />{t('vault.remove')}</label></div>)}
      <button type="submit" className="rounded bg-[var(--accent-fill)] px-3 py-2 text-sm text-white">{t('vault.apply')}</button>
    </fieldset>}
    {status && <p role={status === 'refreshFailed' ? 'alert' : 'status'} className="text-sm">{t('vault.' + status)}</p>}
    {status === 'refreshFailed' && <button type="button" disabled={busy} onClick={() => void reloadProviders()}
      className="rounded border border-[var(--border)] px-3 py-2 text-sm disabled:opacity-50">{t('vault.reloadProviders')}</button>}
  </form>;
}
