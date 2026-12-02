import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { engineClient, type AgentInput, type ProviderInfo, type Agent, type ToolInfo } from '../../lib/engine-client.js';

const blank = (): AgentInput => ({ name: '', systemPrompt: '', allowedTools: [] });
const field = 'w-full rounded border border-[var(--border)] bg-[var(--bg-primary)] px-2 py-1.5';

// 只复制允许导入的字段，导出文件中的数据库 ID 不能覆盖已有角色。
export function readAgent(value: unknown): AgentInput | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Partial<AgentInput>;
  if (typeof item.name !== 'string' || typeof item.systemPrompt !== 'string' ||
      !Array.isArray(item.allowedTools) || !item.allowedTools.every((tool) => typeof tool === 'string') ||
      (item.providerId !== undefined && typeof item.providerId !== 'string') ||
      (item.modelId !== undefined && typeof item.modelId !== 'string') ||
      Boolean(item.modelId) !== Boolean(item.providerId)) return null;
  return { name: item.name, systemPrompt: item.systemPrompt, providerId: item.providerId, modelId: item.modelId, allowedTools: [...item.allowedTools] };
}

export function AgentManager({ agents, providers, refresh, close }: {
  agents: Agent[]; providers: ProviderInfo[]; refresh: () => Promise<void>; close: () => void;
}) {
  const { t } = useTranslation('desktopChat');
  const [editing, setEditing] = useState('');
  const [draft, setDraft] = useState<AgentInput>(blank);
  const [templates, setTemplates] = useState<AgentInput[]>([]);
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [error, setError] = useState('');
  const [working, setWorking] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    const controller = new AbortController();
    void Promise.all([engineClient.agentTemplates(), engineClient.listTools(controller.signal)]).then(([presets, available]) => {
      if (!controller.signal.aborted) { setTemplates(presets); setTools(available); }
    }).catch((cause: unknown) => { if (!controller.signal.aborted) setError(String(cause)); });
    return () => { controller.abort(); node?.close(); };
  }, []);
  function useDraft(input: AgentInput, id = '') {
    setDraft(readAgent(input) ?? blank());
    setEditing(id);
    setError('');
  }
  async function perform(operation: () => Promise<void>) {
    setWorking(true);
    setError('');
    try { await operation(); } catch (cause) { setError(String(cause)); } finally { setWorking(false); }
  }
  function exportDraft() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(draft, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = (draft.name || 'agent') + '.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const models = providers.flatMap((provider) => provider.models.map((modelId) => ({ providerId: provider.id, modelId })));
  // 断开的提供商和工具仍应可见，避免编辑名称时无意丢失已保存配置。
  if (draft.modelId && draft.providerId && !models.some((m) => m.modelId === draft.modelId && m.providerId === draft.providerId))
    models.push({ modelId: draft.modelId, providerId: draft.providerId });
  const availableTools = [...new Set([...tools.map((tool) => tool.name), ...draft.allowedTools])];
  const presetKeys: Record<string, [string, string]> = {
    编程助手: ['codingPreset', 'codingPrompt'], 写作助手: ['writingPreset', 'writingPrompt'], 数据分析师: ['dataPreset', 'dataPrompt'],
  };
  const localizedTemplates = templates.map((preset) => {
    const keys = presetKeys[preset.name];
    return keys ? { ...preset, name: t(keys[0]), systemPrompt: t(keys[1]) } : preset;
  });
  return <dialog ref={dialog} aria-label={t('roles')} onCancel={close} className="m-auto max-h-[85vh] w-[min(32rem,95vw)] rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-5 text-[var(--text-primary)] backdrop:bg-black/50">
    <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">{t('roles')}</h2><button onClick={close} aria-label={t('close')}>×</button></div>
    <fieldset disabled={working} className="grid gap-3 text-sm">
      <label>{t('editChoice')}<select className={field} value={editing} onChange={(e) => {
        const old = agents.find((agent) => agent.id === e.target.value);
        useDraft(old ?? blank(), old?.id);
      }}><option value="">{t('newRole')}</option>{agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select></label>
      <select aria-label={t('template')} className={field} value="" onChange={(e) => useDraft(localizedTemplates[Number(e.target.value)])}>
        <option disabled value="">{t('template')}</option>{localizedTemplates.map((agent, i) => <option key={i} value={i}>{agent.name}</option>)}
      </select>
      <label>{t('name')}<input className={field} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
      <label>{t('instructions')}<textarea className={field} rows={4} value={draft.systemPrompt} onChange={(e) => setDraft({ ...draft, systemPrompt: e.target.value })} /></label>
      <label>{t('modelDefault')}<select className={field} value={models.findIndex((m) => m.providerId === draft.providerId && m.modelId === draft.modelId)} onChange={(e) => {
        const model = models[Number(e.target.value)];
        setDraft({ ...draft, modelId: model?.modelId, providerId: model?.providerId });
      }}><option value={-1}>{t('follow')}</option>{models.map((m, i) => <option key={i} value={i}>{m.providerId} / {m.modelId}</option>)}</select></label>
      <fieldset><legend>{t('allowTools')}</legend>{availableTools.map((name) => <label key={name} className="mr-3 inline-flex items-center gap-1">
        <input type="checkbox" checked={draft.allowedTools.includes(name)} onChange={(e) => setDraft({ ...draft, allowedTools: e.target.checked ? [...draft.allowedTools, name] : draft.allowedTools.filter((tool) => tool !== name) })} />{name}
      </label>)}</fieldset>
      <div className="flex flex-wrap gap-3">
        <button onClick={() => picker.current?.click()}>{t('importRole')}</button>
        <input hidden ref={picker} type="file" accept=".json,application/json" onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void perform(async () => {
            const item = readAgent(await file.text().then((raw) => JSON.parse(raw) as unknown).catch(() => null));
            if (!item) throw new Error(t('invalidRole'));
            useDraft(item);
          });
        }} />
        <button onClick={exportDraft} disabled={!draft.name.trim()}>{t('exportRole')}</button>
        {editing && <button onClick={() => {
          if (window.confirm(t('confirmDelete'))) void perform(async () => {
            await engineClient.deleteAgent(editing); await refresh(); useDraft(blank());
          });
        }}>{t('deleteRole')}</button>}
        <button disabled={!draft.name.trim() || !draft.systemPrompt.trim()} className="ml-auto rounded bg-[var(--accent-fill)] px-3 py-1 text-white disabled:opacity-40" onClick={() => void perform(async () => {
          const saved = await engineClient.saveAgent(draft, editing || undefined);
          await refresh();
          useDraft(saved, saved.id);
        })}>{t('save')}</button>
      </div>
      {error && <p role="alert" className="text-red-500">{error}</p>}
    </fieldset>
  </dialog>;
}
