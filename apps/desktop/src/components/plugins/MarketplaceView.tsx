import { useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-shell';
import { useTranslation } from 'react-i18next';
import { engineClient } from '../../lib/engine-client.js';
import { readSaved, storageKey } from '../../lib/workflow-templates.js';
import { parseFlow } from '../../lib/workflows.js';
import { useChatStore } from '../../stores/chat-store.js';
import { readAgent } from '../chat/AgentManager.js';

type Kind = 'agent' | 'workflow' | 'plugin';
interface Entry { id: string; kind: Kind; name: string; description: string; definition: unknown }
interface InstalledPlugin { id: string; toolName: string }
const guide = 'https://github.com/CatWhiteKo/whikol-agent/blob/main/marketplace/README.md';
const control = 'rounded border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-1.5 text-sm';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch('http://127.0.0.1:19831/marketplace' + path, options);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || 'HTTP ' + response.status);
  return body as T;
}

export function MarketplaceView({ back }: { back: () => void }) {
  const { t } = useTranslation('plugins');
  const [entries, setEntries] = useState<Entry[]>([]);
  const [installed, setInstalled] = useState<InstalledPlugin[]>([]);
  const [added, setAdded] = useState<string[]>([]);
  const [agentNames, setAgentNames] = useState<string[]>([]);
  const [kind, setKind] = useState('all');
  const [search, setSearch] = useState('');
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    setLoading(true);
    setError('');
    void Promise.all([request<{ entries: Entry[] }>('', options), request<{ plugins: InstalledPlugin[] }>('/plugins', options), engineClient.listAgents()]).then(([catalog, plugins, agents]) => {
      if (controller.signal.aborted) return;
      setEntries(catalog.entries);
      setInstalled(plugins.plugins);
      setAgentNames(agents.map((agent) => agent.name));
    }).catch((cause: unknown) => { if (!controller.signal.aborted) setError(String(cause)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision]);

  async function install(entry: Entry) {
    setBusy(entry.id);
    setError('');
    try {
      if (entry.kind === 'agent') {
        const definition = readAgent(entry.definition);
        if (!definition) throw new Error(t('invalid'));
        const agent = await engineClient.saveAgent(definition);
        useChatStore.setState((state) => ({ agents: [...state.agents.filter((item) => item.id !== agent.id), agent] }));
      } else if (entry.kind === 'workflow') {
        const flow = parseFlow(entry.definition);
        if (!flow) throw new Error(t('invalid'));
        const saved = readSaved();
        if (saved.some(([name]) => name === entry.name)) throw new Error(t('blockedName'));
        localStorage.setItem(storageKey, JSON.stringify([...saved, [entry.name, flow]]));
      } else {
        const removing = installed.some((item) => item.id === entry.id);
        const path = '/plugins/' + encodeURIComponent(entry.id);
        const plugin = await request<InstalledPlugin>(path + (removing ? '' : '/install'), { method: removing ? 'DELETE' : 'POST' });
        setInstalled((current) => [...current.filter((item) => item.id !== entry.id), ...(removing ? [] : [plugin])]);
        return;
      }
      setAdded((current) => [...current, entry.id]);
    } catch (cause) { setError(String(cause)); }
    finally { setBusy(''); }
  }

  const query = search.trim().toLocaleLowerCase();
  const filtered = entries.filter((item) => (kind === 'all' || item.kind === kind) && [item.id, item.name, item.description].some((text) => text.toLocaleLowerCase().includes(query)));
  return <main className="min-w-0 flex-1 overflow-auto p-5"><div className="mx-auto max-w-3xl space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-2"><h1 className="text-xl font-semibold">{t('market')}</h1>
      <a href={guide} target="_blank" rel="noreferrer" className="text-sm underline" onClick={(event) => {
        if (isTauri()) { event.preventDefault(); void open(guide).catch(() => setError(t('shareError'))); }
      }}>{t('contribute')}</a><button className={control} onClick={back}>{t('back')}</button></header>
    <div className="flex flex-wrap gap-2"><input className={control + ' min-w-0 flex-1'} aria-label={t('search')} placeholder={t('search')} value={search} onChange={(event) => setSearch(event.target.value)}/>
      <select className={control} aria-label={t('kind')} value={kind} onChange={(event) => setKind(event.target.value)}>{['all', 'agent', 'workflow', 'plugin'].map((item) => <option key={item} value={item}>{t(item)}</option>)}</select></div>
    {error && <p role="alert">{error} <button className={control} onClick={() => setRevision(revision + 1)}>{t('retry')}</button></p>}
    {loading && <p role="status">{t('loadingMarket')}</p>}
    {!loading && !error && !filtered.length && <p>{t('noMatches')}</p>}
    {filtered.map((entry) => {
      const plugin = installed.find((item) => item.id === entry.id);
      const exists = added.includes(entry.id) || (entry.kind === 'agent' && agentNames.includes(readAgent(entry.definition)?.name ?? ''))
        || (entry.kind === 'workflow' && readSaved().some(([name]) => name === entry.name));
      return <article key={entry.id} className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-4">
        <p className="text-xs text-[var(--text-secondary)]">{t(entry.kind)}</p><h2 className="font-semibold">{entry.name}</h2><p className="my-2 text-sm">{entry.description}</p>
        {plugin && <p className="mb-2 text-sm">{t('tool')} · {plugin.toolName}</p>}
        <button className={control} disabled={Boolean(busy) || exists} onClick={() => void install(entry)}>{t(plugin ? 'uninstall' : exists ? 'added' : entry.kind === 'plugin' ? 'install' : 'copy')}</button>
      </article>;
    })}
  </div></main>;
}
