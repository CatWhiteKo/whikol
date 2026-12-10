import { Check, Copy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

interface CodeBlockProps {
  language: string;
  code: string;
  theme: 'dark' | 'light';
}

export function CodeBlock({ language, code, theme }: CodeBlockProps) {
  const { t } = useTranslation('media');
  const [run, setRun] = useState<{ code: string; value?: string; pending?: boolean; loadFailed?: boolean }>();
  const runRequest = useRef(0);
  const [highlight, setHighlight] = useState<{ code: string; language: string; theme: string; html: string; failed?: boolean }>();
  // 稳定的 Markdown 组件在流中保留实例，旧高亮尚未更新时必须先显示本轮新源码。
  const html = highlight?.code === code && highlight.language === language && highlight.theme === theme ? highlight.html : '';
  const [copyState, setCopyState] = useState<{ code: string; status: 'pending' | 'copied' | 'failed' }>();
  const copyRequest = useRef(0);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const copyStatus = copyState?.code === code ? copyState.status : undefined;
  useEffect(() => {
    // 代码可能随流式输出变化，旧复制回执和计时器不能给新代码标记“已复制”。
    return () => {
      copyRequest.current++;
      runRequest.current++;
      if (copyTimer.current !== undefined) clearTimeout(copyTimer.current);
    };
  }, [code]);

  useEffect(() => {
    let active = true;
    // 只有实际代码块才加载高亮器；模块等待期间源码与复制始终可用，过期请求不再开始高亮。
    void import('shiki').then(module => active ? module.codeToHtml(code, {
      lang: language || 'text', theme: theme === 'dark' ? 'github-dark' : 'github-light',
    }) : undefined)
      .then((rendered) => {
        if (active && rendered !== undefined) setHighlight({ code, language, theme, html: rendered });
      })
      .catch(() => {
        if (active) setHighlight({ code, language, theme, html: '', failed: true });
      });
    return () => {
      active = false;
    };
  }, [code, language, theme]);

  const handleCopy = () => {
    const request = ++copyRequest.current;
    if (copyTimer.current !== undefined) clearTimeout(copyTimer.current);
    setCopyState({ code, status: 'pending' });
    // 权限拒绝和缺少 Clipboard API 都必须反馈，不能形成未处理的 Promise 拒绝。
    void Promise.resolve().then(() => navigator.clipboard.writeText(code)).then(() => {
      if (copyRequest.current !== request) return;
      setCopyState({ code, status: 'copied' });
      copyTimer.current = setTimeout(() => {
        if (copyRequest.current === request) setCopyState(undefined);
        copyTimer.current = undefined;
      }, 1500);
    }, () => {
      if (copyRequest.current === request) setCopyState({ code, status: 'failed' });
    });
  };

  return (
    <div data-code-language={language || 'text'} className="my-3 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)]">
      <div className="flex items-center justify-between border-b border-[var(--border)] px-3 py-1.5 text-xs text-[var(--text-secondary)]">
        <span className="font-mono uppercase">{language || 'text'}</span>
        <div className="flex gap-2">
        {['js', 'javascript'].includes(language) && <button type="button" title={t('expression')}
          disabled={run?.code === code && run.pending}
          onClick={() => {
            const request = ++runRequest.current;
            setRun({ code, pending: true });
            // 解释器和 Acorn 只在显式运行时加载；用户切换源码或卸载后不能写回旧执行回执。
            void import('../../lib/expression.js').then(module => {
              if (runRequest.current !== request) return;
              let value: string | undefined;
              try { value = module.runExpression(code); } catch { /* 不支持的语法按既有有限解释器拒绝，不能退回 eval。 */ }
              if (runRequest.current === request) setRun({ code, value });
            }, () => {
              if (runRequest.current === request) setRun({ code, loadFailed: true });
            });
          }}>{t('run')}</button>}
        <button
          type="button"
          onClick={handleCopy}
          disabled={copyStatus === 'pending'}
          className="flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          aria-label={t('copy')}
        >
          {copyStatus === 'copied' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{t(copyStatus === 'copied' ? 'copied' : 'copy')}</span>
        </button></div>
      </div>
      {copyStatus === 'failed' && <p role="alert" className="px-3 py-2 text-xs text-red-500">{t('copyFailed')}</p>}
      {highlight?.code === code && highlight.language === language && highlight.theme === theme && highlight.failed && <p role="status" className="px-3 py-2 text-xs text-[var(--text-secondary)]">{t('highlightFailed')}</p>}
      {html ? (
        <div
          className="max-h-[500px] overflow-auto p-3 text-sm [&_pre]:!bg-transparent [&_pre]:!m-0"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      ) : (
        <pre className="max-h-[500px] overflow-auto p-3 text-sm font-mono">
          <code>{code}</code>
        </pre>
      )}
      {run?.code === code && <div aria-live="polite" className="border-t border-[var(--border)] p-3">
        <span className="text-xs text-[var(--text-secondary)]">{t('result')}</span>
        <pre role={run.loadFailed ? 'alert' : undefined}>{run.pending ? t('moduleLoading') : run.loadFailed ? t('moduleFailed') : run.value ?? t('rejected')}</pre>
        {!run.pending && !run.loadFailed && run.value === undefined && <p className="text-xs">{t('expression')}</p>}
      </div>}
    </div>
  );
}
