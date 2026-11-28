import { useTranslation } from 'react-i18next';

interface Props {
  name: string;
  input: Record<string, unknown>;
  result?: string;
  isError?: boolean;
}

export function ToolCallCard({ name, input, result, isError }: Props) {
  const { t } = useTranslation();
  const state = result === undefined ? t('tools.pending') : isError ? t('tools.failed') : t('tools.done');
  const outputStyle = 'max-h-52 overflow-auto whitespace-pre-wrap break-all rounded bg-[var(--bg-tertiary)] p-2 text-xs';
  return (
    <details className="my-1 rounded-lg border border-[var(--border)] px-3 py-2">
      <summary className="cursor-pointer break-all text-sm">
        <code>{name}</code>
        <span className={isError ? 'ml-2 text-red-500' : 'ml-2 text-[var(--text-secondary)]'}>{state}</span>
      </summary>
      <div className="mt-2 space-y-1 text-xs">
        <div>{t('tools.args')}</div>
        <pre className={outputStyle}>{JSON.stringify(input, null, 2)}</pre>
        {result !== undefined && <>
          <div>{isError ? t('tools.error') : t('tools.result')}</div>
          <pre className={outputStyle}>{result || t('tools.emptyResult')}</pre>
        </>}
      </div>
    </details>
  );
}
