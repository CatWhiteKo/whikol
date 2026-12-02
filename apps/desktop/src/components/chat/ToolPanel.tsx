import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { engineClient, type ToolInfo } from '../../lib/engine-client.js';
import { ToolCallCard } from './ToolCallCard.js';

interface Invocation {
  name: string;
  input: Record<string, unknown>;
  result?: string;
  isError?: boolean;
}

export function ToolPanel({ conversationId }: { conversationId?: string }) {
  const { t } = useTranslation();
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState('');
  const [draft, setDraft] = useState('{}');
  const [error, setError] = useState('');
  const [validation, setValidation] = useState('');
  const [call, setCall] = useState<Invocation | null>(null);
  const tool = tools.find((item) => item.name === selected);
  const running = call !== null && call.result === undefined;

  useEffect(() => {
    // 面板关闭时取消清单请求，避免较晚到达的旧清单覆盖新状态。
    const controller = new AbortController();
    void engineClient.listTools(controller.signal, conversationId).then((items) => {
      setTools(items);
      setSelected(items[0]?.name ?? '');
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(String(cause));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [conversationId]);

  async function run() {
    if (!tool || running) return;
    setError('');
    setValidation('');
    let input: unknown;
    try {
      input = JSON.parse(draft);
    } catch {
      setValidation('tools.invalidJson');
      return;
    }
    if (input === null || typeof input !== 'object' || Array.isArray(input)) {
      setValidation('tools.objectRequired');
      return;
    }
    // 快照保留实际发给引擎的参数，后续编辑不应改变调用记录。
    const record = { name: tool.name, input: input as Record<string, unknown> };
    setCall(record);
    try {
      const result = await engineClient.callTool(record.name, record.input, conversationId);
      setCall({ ...record, result: typeof result === 'string' ? result : JSON.stringify(result, null, 2) ?? '' });
    } catch (cause) {
      setCall({ ...record, result: cause instanceof Error ? cause.message : String(cause), isError: true });
    }
  }

  return (
    <section id="tool-panel" aria-label={t('tools.run')} className="mx-auto mb-2 max-h-[45vh] max-w-3xl space-y-2 overflow-auto rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-3 text-sm">
      {loading && <p role="status">{t('tools.loading')}</p>}
      {!loading && !error && tools.length === 0 && <p>{t('tools.empty')}</p>}
      {tool && <>
        <label className="flex items-center gap-2">{t('tools.tool')}
          <select className="min-w-0 rounded border border-[var(--border)] bg-[var(--bg-primary)] p-1" disabled={running} value={selected} onChange={(event) => {
            setSelected(event.target.value);
            setDraft('{}');
            setError('');
            setValidation('');
          }}>
            {tools.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
          </select>
        </label>
        {tool.description && <p className="text-[var(--text-secondary)]">{tool.description}</p>}
        <details className="text-xs">
          <summary className="cursor-pointer">{t('tools.schema')}</summary>
          <pre className="mt-1 max-h-32 overflow-auto">{JSON.stringify(tool.inputSchema, null, 2)}</pre>
        </details>
        <label className="block">{t('tools.argsJson')}
          <textarea className="mt-1 block w-full rounded border border-[var(--border)] bg-[var(--bg-primary)] p-2 font-mono" rows={2} value={draft} onChange={(event) => setDraft(event.target.value)} />
        </label>
        <button type="button" onClick={() => void run()} disabled={running} className="rounded bg-[var(--accent-fill)] px-3 py-1.5 text-white disabled:opacity-50">{t(running ? 'tools.running' : 'tools.run')}</button>
      </>}
      {(error || validation) && <p role="alert" className="text-red-500">{validation ? t(validation) : error}</p>}
      <div aria-live="polite">{call && <ToolCallCard {...call} />}</div>
    </section>
  );
}
