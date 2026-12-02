import { Component, Suspense, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

class LoadBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() {
    // 模块加载异常可能带本机URL；只输出固定事件，界面仍明确显示失败和可用原文。
    console.error('UI module loading failed');
  }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

export function ModuleStatus({ failed = false, reload = false }: { failed?: boolean; reload?: boolean }) {
  const { t } = useTranslation('media');
  return <div role={failed ? 'alert' : 'status'} className="p-4 text-sm text-[var(--text-secondary)]">
    <p>{t(failed ? 'moduleFailed' : 'moduleLoading')}</p>
    {failed && reload && <button type="button" onClick={() => window.location.reload()}
      className="mt-2 rounded border border-[var(--border)] px-3 py-1 focus-visible:outline-2 focus-visible:outline-[var(--accent)]">{t('reload')}</button>}
  </div>;
}

export function DeferredContent({ children, fallback, errorFallback }: { children: ReactNode; fallback?: ReactNode; errorFallback?: ReactNode }) {
  return <LoadBoundary fallback={errorFallback ?? <ModuleStatus failed reload />}>
    <Suspense fallback={fallback ?? <ModuleStatus />}>{children}</Suspense>
  </LoadBoundary>;
}
