import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { startComparison, type CompareColumn, type ModelOption } from '../../lib/compare-streams.js';
import type { ContentPart } from '../../lib/engine-client.js';
import type { Theme } from '../../stores/chat-store.js';
import { MarkdownRenderer } from '../common/MarkdownRenderer.js';
import { AttachmentPicker, type DraftAttachment } from './AttachmentPicker.js';

interface Props {
  models: ModelOption[];
  theme: Theme;
  initialText: string;
  agentId?: string;
  initialAttachments: DraftAttachment[];
  onBack: () => void;
  onContinue: (column: CompareColumn) => Promise<void>;
}

export function CompareView({ models, theme, initialText, initialAttachments, onBack, onContinue, agentId }: Props) {
  const { t, i18n } = useTranslation('desktopChat');
  // 首选不同提供商，使默认两列具备实际对照意义。
  const other = models.findIndex((m) => m.providerId !== models[0]?.providerId);
  const [selected, setSelected] = useState([0, other > 0 ? other : 1]);
  const [draft, setDraft] = useState(initialText);
  const [files, setFiles] = useState(initialAttachments);
  const [busy, setBusy] = useState(false);
  const [columns, setColumns] = useState<CompareColumn[]>([]);
  const [error, setError] = useState('');
  const active = useRef<ReturnType<typeof startComparison> | null>(null);
  useEffect(() => () => active.current?.close(), []);
  const generating = columns.some((column) => column.state === 'running');
  const canStart = models.length >= 2 && !generating && !busy && (draft.trim() || files.length);
  function run() {
    if (!canStart) return;
    const content: ContentPart[] = draft.trim() ? [{ type: 'text', text: draft.trim() }] : [];
    content.push(...files.map((file) => file.part));
    setError('');
    active.current = startComparison(selected.map((index) => models[index]), [
      { id: crypto.randomUUID(), role: 'user', content },
    ], setColumns, agentId);
  }
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-auto p-4">
      <header className="flex items-center justify-between"><h2 className="font-semibold">{t('compare')}</h2>
        <button onClick={onBack} className="rounded border border-[var(--border)] px-3 py-1">{t('back')}</button>
      </header>
      <fieldset disabled={generating} className="flex flex-wrap gap-2">
        <legend className="mb-1 text-sm">{t('choose')}</legend>
        {models.length < 2 ? <p>{t('needModels')}</p> : selected.map((value, index) => (
          <div key={index} className="flex gap-1">
            <select aria-label={t('column', { n: index + 1 })} value={value} className="max-w-56 rounded border border-[var(--border)] bg-[var(--bg-secondary)] p-1" onChange={(e) => setSelected(selected.map((v, i) => i === index ? Number(e.target.value) : v))}>
              {models.map((model, i) => <option key={i} value={i} disabled={i !== value && selected.includes(i)}>{model.providerName} · {model.modelId}</option>)}
            </select>
            {selected.length > 2 && <button aria-label={t('remove') + ' ' + (index + 1)} onClick={() => setSelected(selected.filter((_, i) => i !== index))}>×</button>}
          </div>
        ))}
        {selected.length < Math.min(4, models.length) && <button onClick={() => setSelected([...selected, models.findIndex((_, i) => !selected.includes(i))])}>{t('add')}</button>}
      </fieldset>
      <textarea aria-label={t('prompt')} className="rounded border border-[var(--border)] bg-[var(--bg-secondary)] p-2" rows={2} placeholder={t('prompt')} value={draft} onChange={(e) => setDraft(e.target.value)} />
      <AttachmentPicker items={files} onChange={setFiles} disabled={generating} onBusyChange={setBusy} />
      <button onClick={run} disabled={!canStart} className="self-start rounded bg-[var(--accent-fill)] px-3 py-1.5 text-white disabled:opacity-40">{t('start')}</button>
      {error && <p role="alert">{error}</p>}
      {columns.length > 0 && <div className="min-h-0 overflow-x-auto"><div className="grid gap-3" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(220px, 1fr))` }}>
        {columns.map((column, index) => (
          <article key={column.conversationId} className="flex min-h-48 min-w-0 flex-col rounded-lg border border-[var(--border)] p-3">
            <h3 className="break-all text-sm font-semibold">{column.model.modelId}</h3>
            <span className="mb-2 text-xs text-[var(--text-secondary)]">{column.model.providerName} · {t(column.state)}</span>
            <div className="min-w-0 flex-1 break-words"><MarkdownRenderer content={column.text} theme={theme} /></div>
            {column.error && <p role="alert" className="text-red-500">{column.error}</p>}
            <footer className="mt-3 space-y-1 border-t border-[var(--border)] pt-2 text-xs">
              <p>{t('tokens')} · {column.tokens ? (column.tokens.inputTokens + column.tokens.outputTokens).toLocaleString(i18n.language) : t('unavailable')}</p>
              <p>{t('time')} · {column.elapsedMs === undefined ? '—' : (column.elapsedMs / 1000).toLocaleString(i18n.language, { maximumFractionDigits: 2 }) + ' s'}</p>
              <p>{t('cost')} · {column.costUsd === undefined ? t('unavailable') : new Intl.NumberFormat(i18n.language, { style: 'currency', currency: 'USD', maximumSignificantDigits: 4 }).format(column.costUsd)}</p>
              {column.state === 'running' && <button className="underline" onClick={() => active.current?.stop(index)}>{t('stop')}</button>}
              {column.state === 'done' && <button className="underline" onClick={() => void onContinue(column).catch((cause: unknown) => setError(String(cause)))}>{t('continue')}</button>}
            </footer>
          </article>
        ))}
      </div></div>}
    </section>
  );
}
