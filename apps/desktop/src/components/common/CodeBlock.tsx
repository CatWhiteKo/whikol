import { Check, Copy } from 'lucide-react';
import { useEffect, useState } from 'react';
import { codeToHtml } from 'shiki';
import { useTranslation } from 'react-i18next';
import { runExpression } from '../../lib/expression.js';

interface CodeBlockProps {
  language: string;
  code: string;
  theme: 'dark' | 'light';
}

export function CodeBlock({ language, code, theme }: CodeBlockProps) {
  const { t } = useTranslation('media');
  const [run, setRun] = useState<{ code: string; value?: string }>();
  const [html, setHtml] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    codeToHtml(code, {
      lang: language || 'text',
      theme: theme === 'dark' ? 'github-dark' : 'github-light',
    })
      .then((rendered) => {
        if (active) setHtml(rendered);
      })
      .catch(() => {
        if (active) setHtml('');
      });
    return () => {
      active = false;
    };
  }, [code, language, theme]);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="my-3 overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)]">
      <div className="flex items-center justify-between border-b border-[var(--border)] px-3 py-1.5 text-xs text-[var(--text-secondary)]">
        <span className="font-mono uppercase">{language || 'text'}</span>
        <div className="flex gap-2">
        {['js', 'javascript'].includes(language) && <button type="button" title={t('expression')}
          onClick={() => {
            try { setRun({ code, value: runExpression(code) }); }
            catch { setRun({ code }); }
          }}>{t('run')}</button>}
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
          aria-label={t('copy')}
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{t(copied ? 'copied' : 'copy')}</span>
        </button></div>
      </div>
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
        <pre>{run.value ?? t('rejected')}</pre>
        {run.value === undefined && <p className="text-xs">{t('expression')}</p>}
      </div>}
    </div>
  );
}
