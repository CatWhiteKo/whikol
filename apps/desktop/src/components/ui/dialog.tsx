// 改编自 shadcn/ui new-york-v4/ui/dialog.tsx；MIT 授权全文见同目录 SHADCN-LICENSE.txt。
// https://github.com/shadcn-ui/ui/blob/main/apps/v4/registry/new-york-v4/ui/dialog.tsx
import type { ComponentProps } from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { Button } from './button.js';
import { cn } from './utils.js';

const Dialog = DialogPrimitive.Root;
const DialogTrigger = DialogPrimitive.Trigger;
const DialogClose = DialogPrimitive.Close;

function DialogOverlay({ className, ...props }: ComponentProps<typeof DialogPrimitive.Overlay>) {
  return <DialogPrimitive.Overlay data-slot="dialog-overlay" className={cn('fixed inset-0 z-50 bg-black/60', className)} {...props} />;
}

function DialogContent({ className, children, showCloseButton = true, closeLabel, ...props }:
  ComponentProps<typeof DialogPrimitive.Content> & ({ showCloseButton: false; closeLabel?: never } | { showCloseButton?: true; closeLabel: string })) {
  // 保留 Radix 的模态焦点/辅助技术隔离；不引入动画依赖，减少动态偏好下也没有缩放或淡入。
  return <DialogPrimitive.Portal>
    <DialogOverlay />
    <DialogPrimitive.Content data-slot="dialog-content" className={cn(
      'fixed left-1/2 top-1/2 z-50 w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-6 text-[var(--text-primary)] shadow-xl outline-none', className,
    )} {...props}>
      {children}
      {showCloseButton && <DialogPrimitive.Close asChild>
        <Button variant="ghost" size="icon" className="absolute right-3 top-3" aria-label={closeLabel}><X className="h-4 w-4" /></Button>
      </DialogPrimitive.Close>}
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>;
}

function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title data-slot="dialog-title" className={cn('text-lg font-semibold', className)} {...props} />;
}
function DialogDescription({ className, ...props }: ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description data-slot="dialog-description" className={cn('text-sm text-[var(--text-secondary)]', className)} {...props} />;
}

export { Dialog, DialogTrigger, DialogClose, DialogContent, DialogOverlay, DialogTitle, DialogDescription };
