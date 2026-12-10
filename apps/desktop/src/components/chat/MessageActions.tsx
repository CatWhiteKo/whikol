import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { ChatMessage } from '../../lib/engine-client.js';

interface Props {
  message: ChatMessage;
  disabled: boolean;
  error: string | null;
  onEdit: (text: string) => void;
  onDelete: () => Promise<boolean>;
}

export function MessageActions({ message, disabled, error, onEdit, onDelete }: Props) {
  const { t } = useTranslation('desktopChat');
  const editable = message.role === 'user' && message.content.length > 0 && message.content.every(part => part.type === 'text' || part.type === 'image');
  const original = message.content.flatMap(part => part.type === 'text' ? [part.text] : []).join('\n');
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(original);
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const editor = useRef<HTMLTextAreaElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const pending = useRef(false);
  const mounted = useRef(false);
  const wasEditing = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    if (editing) editor.current?.focus();
    else if (wasEditing.current) {
      // 等按钮重新启用后再归还焦点；保存开始流式时回主编辑区。
      if (editButton.current && !editButton.current.disabled) editButton.current.focus();
      else document.querySelector<HTMLTextAreaElement>('[data-whikol-chat-input]')?.focus();
    }
    wasEditing.current = editing;
  }, [editing]);
  useEffect(() => {
    if (!confirming) return;
    const modal = dialog.current;
    modal?.showModal();
    const opener = deleteButton.current;
    return () => {
      modal?.close();
      // 删除成功或切换会话后入口可能已卸载，焦点回主编辑区而不是离开应用。
      if (opener?.isConnected && !opener.disabled) opener.focus();
      else document.querySelector<HTMLTextAreaElement>('[data-whikol-chat-input]')?.focus();
    };
  }, [confirming]);
  if (!message.persisted) return null;
  const cancelEdit = () => { setEditing(false); };
  const close = () => { if (!pending.current) setConfirming(false); };
  const remove = async () => {
    if (pending.current || disabled) return;
    pending.current = true;
    setDeleting(true);
    const deleted = await onDelete();
    pending.current = false;
    if (!mounted.current) return;
    setDeleting(false);
    if (deleted) setConfirming(false);
  };
  return <>
    <div className="mt-2 flex flex-wrap gap-2 text-xs">
      {editable && <button ref={editButton} type="button" disabled={disabled || editing} onClick={() => { setText(original); setEditing(true); }}
        className="rounded px-1 py-1 underline-offset-2 hover:underline disabled:opacity-40">{t('editMessage')}</button>}
      <button ref={deleteButton} type="button" disabled={disabled || editing} onClick={() => setConfirming(true)}
        className="rounded px-1 py-1 underline-offset-2 hover:underline disabled:opacity-40">{t('deleteMessage')}</button>
    </div>
    {editing && <div className="mt-2 space-y-2">
      <label className="block text-xs">{t('editMessage')}
        <textarea ref={editor} aria-label={t('editedMessage')} rows={4} value={text} disabled={disabled}
          onChange={event => setText(event.target.value)}
          onKeyDown={event => {
            // 输入法的 Escape/Enter 属于候选词操作，不能取消草稿或误建分支。
            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) { event.stopPropagation(); return; }
            if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (!disabled) cancelEdit(); }
          }}
          className="mt-1 block w-full min-w-0 resize-y rounded border border-[var(--border)] bg-[var(--bg-primary)] p-2 text-sm text-[var(--text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--accent)]" />
      </label>
      <p className="text-xs">{t('editBranchHint')}</p>
      <div className="flex flex-wrap gap-2 text-xs">
        <button type="button" disabled={disabled || text === original || (!text.trim() && !message.content.some(part => part.type === 'image'))}
          // 请求失败后仍需重试相同草稿；成功切换分支时由会话 key 自然卸载编辑器。
          onClick={() => { if (!disabled) onEdit(text); }}
          className="rounded bg-[var(--bg-primary)] px-3 py-2 text-[var(--text-primary)] disabled:opacity-40">{t('saveBranch')}</button>
        <button type="button" disabled={disabled} onClick={cancelEdit} className="rounded px-3 py-2 hover:underline disabled:opacity-40">{t('cancelMessageAction')}</button>
      </div>
    </div>}
    {confirming && createPortal(<dialog ref={dialog} aria-labelledby={`delete-message-${message.id}`}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-5 text-[var(--text-primary)] backdrop:bg-black/70"
      onCancel={event => { event.preventDefault(); event.stopPropagation(); close(); }}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (!event.nativeEvent.isComposing) close(); }
        if (event.key === 'Tab') {
          const buttons = Array.from(dialog.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
          const next = event.shiftKey ? buttons.at(-1) : buttons[0];
          if (buttons.length === 0 || (event.shiftKey ? document.activeElement === buttons[0] : document.activeElement === buttons.at(-1))) { event.preventDefault(); next?.focus(); }
        }
      }}>
      <h2 id={`delete-message-${message.id}`} className="text-base font-semibold">{t('deleteMessageConfirm')}</h2>
      <p className="mt-2 text-sm text-[var(--text-secondary)]">{t('deleteMessageHint')}</p>
      {error && <p role="alert" className="mt-3 break-words text-sm text-red-500">{error}</p>}
      <div className="mt-5 flex justify-end gap-2 text-sm">
        <button type="button" autoFocus disabled={deleting} onClick={close} className="rounded border border-[var(--border)] px-3 py-2 disabled:opacity-40">{t('cancelMessageAction')}</button>
        <button type="button" disabled={disabled || deleting} onClick={() => void remove()} className="rounded bg-red-600 px-3 py-2 text-white disabled:opacity-40">{t(deleting ? 'deletingMessage' : 'deleteMessage')}</button>
      </div>
    </dialog>, document.body)}
  </>;
}
