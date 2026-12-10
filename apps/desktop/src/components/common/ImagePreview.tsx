import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { X } from 'lucide-react';

export function ImagePreview({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const { t } = useTranslation('desktopChat');
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!open) return;
    // 原生模态层负责焦点约束及底层 inert，避免图片查看与聊天快捷键争抢输入。
    const modal = dialog.current;
    modal?.showModal();
    const opener = trigger.current;
    return () => { modal?.close(); if (opener?.isConnected) opener.focus(); };
  }, [open]);
  return <>
    <button ref={trigger} type="button" aria-label={t('enlargeImage', { name: alt })}
      onClick={event => {
        // Markdown 图片可能同时位于链接内，查看原图时不再触发外层链接跳转。
        event.preventDefault(); event.stopPropagation(); setOpen(true);
      }} className="inline-block max-w-full cursor-zoom-in rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]">
      <img src={src} alt={alt} className={className} />
    </button>
    {open && createPortal(<dialog ref={dialog} aria-label={t('imageViewer')}
      className="m-auto max-h-[95dvh] max-w-[95vw] overflow-auto rounded-lg border border-[var(--border)] bg-[var(--bg-primary)] p-3 text-[var(--text-primary)] backdrop:bg-black/80"
      onCancel={event => { event.preventDefault(); event.stopPropagation(); setOpen(false); }}
      onKeyDown={event => {
        // 当前只有关闭按钮可交互，显式环回可避免 Tab 离开 WebView 到浏览器外壳。
        if (event.key === 'Tab') { event.preventDefault(); dialog.current?.querySelector('button')?.focus(); }
        // Escape 只关闭最上层图片，不能继续触发底层设置关闭或停止生成。
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); }
      }}>
      <div className="mb-2 flex items-center justify-between gap-4 text-sm">
        <span>{t('imageViewer')}</span>
        <button type="button" autoFocus aria-label={t('close')} onClick={() => setOpen(false)}
          className="rounded p-2 hover:bg-[var(--bg-tertiary)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]"><X className="h-5 w-5" /></button>
      </div>
      <img src={src} alt={alt} className="max-h-[80dvh] max-w-full object-contain" />
    </dialog>, document.body)}
  </>;
}
