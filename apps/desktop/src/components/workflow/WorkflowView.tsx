import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { engineClient } from '../../lib/engine-client.js';
import { preset, type Orchestration, type RunResult } from '../../lib/workflows.js';
import { useChatStore } from '../../stores/chat-store.js';
import { WorkflowCanvas } from './WorkflowCanvas.js';

export function WorkflowView({ back }: { back: () => void }) {
  const { t } = useTranslation('workflow');
  const { agents } = useChatStore();
  const [mode, setMode] = useState<Orchestration['mode']>('workflow');
  const [goal, setGoal] = useState(() => t('sampleGoal'));
  const [participants, setParticipants] = useState<string[]>([]);
  const [judgeId, setJudge] = useState('');
  const [rounds, setRounds] = useState(1);
  const [flow, setFlow] = useState(() => preset('echo'));
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<RunResult>();
  const [error, setError] = useState('');
  const field = 'rounded border border-[var(--border)] bg-[var(--bg-primary)] px-2 py-1';
  const ready = goal.trim() && (mode === 'workflow' || (mode === 'basic' ? participants.length > 0 : participants.length >= 2 && judgeId && Number.isInteger(rounds) && rounds > 0));
  async function run() {
    if (!ready || running) return;
    const request = mode === 'workflow' ? {mode, goal, workflow: flow} : mode === 'debate' ? {mode, goal, agentIds: participants, judgeId, rounds} : {mode, goal, agentIds: participants};
    if (mode === 'workflow' && flow.nodes.some((node) => {
      if (node.type !== 'agent' && node.type !== 'tool') return false;
      const role = agents.find((agent) => agent.id === node.agentId);
      return !role || (node.type === 'tool' && !role.allowedTools.includes(node.toolName ?? ''));
    })) { setError(t('missing')); return; }
    setRunning(true); setError(''); setResult(undefined);
    try { setResult(await engineClient.runOrchestration(request)); }
    catch (cause) { setError(String(cause)); }
    finally { setRunning(false); }
  }
  return <main className="min-w-0 flex-1 overflow-auto p-5 text-[var(--text-primary)]">
    <header className="mb-4 flex items-center justify-between"><h1 className="text-lg font-semibold">{t('heading')}</h1><button className={field} onClick={back}>{t('back')}</button></header>
    <form onSubmit={(event) => { event.preventDefault(); void run(); }} className="space-y-4 text-sm">
      <fieldset disabled={running} className="space-y-4">
        <div className="flex gap-1">{(['workflow', 'basic', 'debate'] as const).map((value) => <button type="button" key={value} aria-pressed={mode === value}
          className={field + (mode === value ? ' font-semibold text-[var(--accent)]' : '')} onClick={() => {setMode(value);setError('');setResult(undefined);}}>{t(value)}</button>)}</div>
        <label className="block">{t('goal')}<textarea className={field + ' mt-1 block w-full'} value={goal} rows={2} onChange={(event) => setGoal(event.target.value)} /></label>
        {mode === 'workflow' ? <WorkflowCanvas flow={flow} change={setFlow} agents={agents} onError={setError} /> : <>
          <fieldset><legend>{t('agents')}</legend>{!agents.length && <p>{t('emptyRoles')}</p>}
            {agents.map((a) => <label key={a.id} className="mr-3 inline-flex gap-1"><input type="checkbox" checked={participants.includes(a.id)} onChange={(event) => {
              setParticipants(event.target.checked ? [...participants, a.id] : participants.filter((id) => id !== a.id));
            }} />{a.name}</label>)}</fieldset>
          {mode === 'debate' && <div className="flex gap-3">
            <label>{t('judge')} <select className={field} value={judgeId} onChange={(event) => setJudge(event.target.value)}><option value="">{t('choose')}</option>
              {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
            <label>{t('rounds')} <input className={field + ' w-20'} type="number" min={1} value={Number.isNaN(rounds) ? '' : rounds} onChange={(event) => setRounds(event.target.valueAsNumber)} /></label>
          </div>}
        </>}
      </fieldset>
      <button type="submit" className="rounded bg-[var(--accent-fill)] px-4 py-2 text-white disabled:opacity-40" disabled={!ready || running}>{t(running ? 'running' : 'run')}</button>
    </form>
    {error && <p role="alert" className="my-3 text-red-500">{error}</p>}
    {result && <section aria-live="polite" className="mt-4 rounded border border-[var(--border)] p-3"><h2 className="font-semibold">{t('result')}</h2>
      <p className="my-2 whitespace-pre-wrap">{result.output}</p><details><summary>{t('steps')} ({result.steps.length})</summary><pre className="overflow-auto whitespace-pre-wrap">{JSON.stringify(result.steps, null, 2)}</pre></details>
    </section>}
  </main>;
}
