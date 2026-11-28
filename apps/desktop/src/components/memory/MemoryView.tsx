import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { engineClient, type MemoryEntry } from '../../lib/engine-client.js';

const control = 'rounded border border-[var(--border)] bg-[var(--bg-primary)] px-3 py-1.5';

export function MemoryView({ back }: { back: () => void }) {
  const { t, i18n } = useTranslation('memory');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState({ text: '', revision: 0 });
  const [entries, setEntries] = useState<MemoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState<string>();
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    // 搜索或编辑会改变排序，旧请求不能覆盖当前结果。
    void engineClient.listMemories(search.text, controller.signal).then((items) => {
      if (!controller.signal.aborted) setEntries(items);
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(String(cause));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [search]);

  async function mutate(operation: () => Promise<unknown>) {
    setSaving(true);
    setError('');
    try {
      await operation();
      setEditingId(undefined);
      setSearch((current) => ({ ...current, revision: current.revision + 1 }));
    } catch (cause) {
      setError(String(cause));
    } finally {
      setSaving(false);
    }
  }

  return <main className="min-w-0 flex-1 overflow-auto p-5 text-[var(--text-primary)]">
    <div className="mx-auto max-w-3xl space-y-4">
      <header className="flex items-center justify-between"><h1 className="text-lg font-semibold">{t('title')}</h1><button className={control} onClick={back}>{t('back')}</button></header>
      <form role="search" className="flex gap-2" onSubmit={(event) => {
        event.preventDefault();
        if (saving) return;
        setEditingId(undefined);
        setSearch((current) => ({ text: query.trim(), revision: current.revision + 1 }));
      }}>
        <input type="search" aria-label={t('query')} placeholder={t('query')} value={query} onChange={(event) => setQuery(event.target.value)} className={control + ' min-w-0 flex-1'} />
        <button type="submit" disabled={saving} className={control}>{t('search')}</button>
      </form>
      {error && <p role="alert" className="text-red-500">{error}</p>}
      {loading && <p role="status">{t('loading')}</p>}
      {!loading && !error && !entries.length && <p>{t(search.text ? 'noMatch' : 'empty')}</p>}
      {!loading && <ul className="space-y-2">{entries.map((item) =>
        <li key={item.id} className="space-y-2 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3">
          <p className="break-all text-xs text-[var(--text-secondary)]">{t('source')} · {item.conversationId} · <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString(i18n.language)}</time></p>
          {editingId === item.id ? <>
            <textarea autoFocus rows={4} aria-label={t('text')} disabled={saving} value={draft} onChange={(event) => setDraft(event.target.value)} className={control + ' w-full'} />
            <div className="flex gap-2"><button className={control} disabled={saving || !draft.trim()} onClick={() => void mutate(() => engineClient.updateMemory(item.id, draft.trim()))}>{t('save')}</button>
              <button className={control} disabled={saving} onClick={() => setEditingId(undefined)}>{t('cancel')}</button></div>
          </> : <>
            <p className="whitespace-pre-wrap break-words">{item.text}</p>
            <div className="flex gap-3 text-sm"><button disabled={saving} onClick={() => {setEditingId(item.id);setDraft(item.text);}}>{t('edit')}</button>
              <button disabled={saving} onClick={() => {if (window.confirm(t('confirm'))) void mutate(() => engineClient.deleteMemory(item.id));}}>{t('remove')}</button></div>
          </>}
        </li>)}</ul>}
    </div>
  </main>;
}
