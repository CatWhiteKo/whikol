import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Archive, ArchiveRestore, Edit2, Pin, PinOff, Trash2 } from 'lucide-react';
import type { Conversation } from '../../lib/engine-client.js';

export interface ConversationMenuTarget {
  conversation: Conversation;
  x: number;
  y: number;
  origin: HTMLElement;
}

export function ConversationMenu({ target, disabled, close, rename, remove, update }: {
  target: ConversationMenuTarget;
  disabled: boolean;
  close: () => void;
  rename: () => void;
  remove: () => void;
  update: (patch: { pinned?: boolean; archived?: boolean }) => void;
}) {
  const { t } = useTranslation();
  const menu = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ x: target.x, y: target.y });
  const dismiss = useCallback((restoreFocus = true) => {
    close();
    if (restoreFocus && target.origin.isConnected) target.origin.focus();
  }, [close, target]);
  useLayoutEffect(() => {
    const node = menu.current!;
    const rect = node.getBoundingClientRect();
    // 菜单脱离滚动容器，并按实际尺寸校正，右键靠近窗口边缘时也不会被裁切。
    setPosition({ x: Math.max(8, Math.min(target.x, innerWidth - rect.width - 8)), y: Math.max(8, Math.min(target.y, innerHeight - rect.height - 8)) });
    node.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
    const outside = (event: PointerEvent) => { if (!node.contains(event.target as Node)) dismiss(false); };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229) return;
      // Escape 只关闭当前菜单，不能停止菜单下方仍在生成的回复。
      event.preventDefault(); event.stopPropagation(); dismiss();
    };
    const reposition = () => dismiss(false);
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', escape, true);
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
    };
  }, [target, dismiss]);
  const actions = [
    { key: 'rename', icon: Edit2, action: rename },
    { key: target.conversation.pinned ? 'unpin' : 'pin', icon: target.conversation.pinned ? PinOff : Pin, action: () => update({ pinned: !target.conversation.pinned }) },
    { key: target.conversation.archived ? 'restoreArchive' : 'archive', icon: target.conversation.archived ? ArchiveRestore : Archive, action: () => update({ archived: !target.conversation.archived }) },
    { key: 'remove', icon: Trash2, action: remove },
  ];
  return createPortal(<div ref={menu} id="conversation-menu" role="menu" aria-label={t('sidebar.actions')}
    style={{ left: position.x, top: position.y }}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing) return;
      const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
        : event.key === 'ArrowDown' ? (index + 1) % items.length
          : event.key === 'ArrowUp' ? (index + items.length - 1) % items.length : undefined;
      if (next !== undefined) { event.preventDefault(); items[next]?.focus(); }
      else if (event.key === 'Tab') { event.preventDefault(); dismiss(); }
    }}
    className="fixed z-[60] w-52 max-w-[calc(100vw-1rem)] rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-1 shadow-lg">
    {actions.map(({ key, icon: Icon, action }) => <button key={key} type="button" role="menuitem" tabIndex={-1} disabled={disabled}
      onClick={() => { dismiss(); action(); }}
      className={`flex w-full items-center gap-2 rounded px-3 py-2 text-left text-sm hover:bg-[var(--bg-tertiary)] focus:bg-[var(--bg-tertiary)] focus:outline-2 focus:outline-[var(--accent)] disabled:opacity-50 ${key === 'remove' ? 'text-red-700 dark:text-red-400' : 'text-[var(--text-primary)]'}`}>
      <Icon aria-hidden="true" className="h-4 w-4" />{t('sidebar.' + key)}
    </button>)}
  </div>, document.body);
}
