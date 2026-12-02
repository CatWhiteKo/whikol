import { Paperclip, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { attachmentAccept, AttachmentError, readAttachment, type DraftAttachment } from '../../lib/attachments.js';
import { ImagePreview } from '../common/ImagePreview.js';
export type { DraftAttachment } from '../../lib/attachments.js';

interface PickerProps {
  items: DraftAttachment[];
  onChange: (next: DraftAttachment[]) => void;
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
}

export function AttachmentPicker({ items, onChange, disabled, onBusyChange }: PickerProps) {
  const { t } = useTranslation('media');
  const picker = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [error, setError] = useState<{ key: string; name?: string }>();
  async function add(files: File[]) {
    if (disabled || pending.current || !files.length) return;
    setError(undefined);
    if (files.length + items.length > 4) { setError({ key: 'count' }); return; }
    pending.current = true;
    setBusy(true);
    onBusyChange?.(true);
    try {
      const added = await Promise.all(files.map(readAttachment));
      onChange([...items, ...added]);
    } catch (error) {
      setError(error instanceof AttachmentError
        ? { key: error.reason, name: error.fileName } : { key: 'failure', name: files.map((file) => file.name).join(', ') });
    } finally {
      pending.current = false;
      setBusy(false);
      onBusyChange?.(false);
    }
  }
  return <div className={`rounded-lg px-2 py-1 text-xs ${over ? 'bg-[var(--accent-fill)]/15' : ''}`}
    onDragOver={(event) => { event.preventDefault(); setOver(!disabled && !busy); }}
    onDragLeave={() => setOver(false)}
    onDrop={(event) => { event.preventDefault(); setOver(false); void add(Array.from(event.dataTransfer.files)); }}>
    <input ref={picker} type="file" multiple hidden accept={attachmentAccept}
      onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ''; void add(files); }}/>
    <div className="flex flex-wrap items-center gap-2 text-[var(--text-secondary)]">
      <button type="button" disabled={disabled || busy} onClick={() => picker.current?.click()}
        className="flex items-center gap-1.5 rounded px-1 py-1 hover:bg-[var(--bg-tertiary)]">
        <Paperclip size={14}/>{t('attach')}
      </button><span>{t(busy ? 'loading' : 'drop')}</span>
    </div>
    {items.map(({ id, name, part }) => <div key={id} className="mt-1 flex items-start gap-2">
      <details className="min-w-0 flex-1">
        <summary className="cursor-pointer break-all" aria-label={t('preview', { name })}>{name}</summary>
        {part.type === 'image' ? <ImagePreview alt={name} className="my-1 max-h-32 max-w-full rounded"
          src={`data:${part.source.mediaType};base64,${part.source.data}`}/>
          : <pre className="max-h-32 overflow-auto whitespace-pre-wrap break-words">{part.text.slice(name.length + 2)}</pre>}
      </details>
      <button type="button" aria-label={t('remove', { name })} disabled={disabled || busy}
        onClick={() => onChange(items.filter((entry) => entry.id !== id))}><X size={14}/></button>
    </div>)}
    {error && <p role="alert" className="text-red-500">{t(error.key, { name: error.name })}</p>}
  </div>;
}
