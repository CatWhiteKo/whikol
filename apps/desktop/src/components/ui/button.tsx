// 改编自 shadcn/ui new-york-v4/ui/button.tsx；MIT 授权全文见同目录 SHADCN-LICENSE.txt。
// https://github.com/shadcn-ui/ui/blob/main/apps/v4/registry/new-york-v4/ui/button.tsx
import type { ComponentProps } from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from './utils.js';

const buttonVariants = cva(
  'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 motion-reduce:transition-none',
  { variants: {
    variant: {
      default: 'bg-[var(--accent-fill)] text-white hover:opacity-90',
      outline: 'border border-[var(--border)] text-[var(--text-primary)] hover:bg-[var(--bg-tertiary)]',
      ghost: 'text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]',
    },
    size: { default: 'h-9 px-3 py-2', icon: 'h-9 w-9', sm: 'h-8 px-3 py-1.5' },
  }, defaultVariants: { variant: 'default', size: 'default' } },
);

function Button({ className, variant, size, asChild = false, type = 'button', ...props }:
  ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot : 'button';
  // 复用官方 Slot 语义，避免嵌套 button；默认非提交按钮防止设置表单被意外提交。
  return <Comp data-slot="button" type={type} className={cn(buttonVariants({ variant, size, className }))} {...props} />;
}

export { Button, buttonVariants };
