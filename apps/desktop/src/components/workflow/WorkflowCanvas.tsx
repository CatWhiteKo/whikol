import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DndContext, KeyboardSensor, PointerSensor, useDraggable, useSensor, useSensors } from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { type Agent } from '../../lib/engine-client.js';
import { nodeTypes, parseFlow, preset, type Edge, type Flow, type FlowNode, type NodeType } from '../../lib/workflows.js';

import { readSaved, storageKey } from '../../lib/workflow-templates.js';
const field = 'rounded border border-[var(--border)] bg-[var(--bg-primary)] px-2 py-1';

function CanvasNode({ item, selected, choose, label, dragRole }: {
  item: FlowNode; selected: boolean; choose: () => void; label: string; dragRole: string;
}) {
  const { attributes, listeners, setNodeRef, transform } = useDraggable({ id: item.id });
  // 预览与提交共用非负坐标边界，不能让键盘或指针把节点移到不可访问的画布外。
  const bounded = transform && { ...transform, x: Math.max(-item.x, transform.x), y: Math.max(-item.y, transform.y) };
  return <button type="button" ref={setNodeRef} {...attributes} {...listeners} aria-roledescription={dragRole}
    aria-pressed={selected} data-workflow-node={item.id}
    className="absolute touch-none select-none overflow-hidden rounded-lg border bg-[var(--bg-primary)] px-2 py-1 text-left"
    style={{ left: item.x, top: item.y, width: 118, height: 46, transform: CSS.Translate.toString(bounded),
      borderColor: selected ? 'var(--accent)' : 'var(--border)' }} onClick={choose}>
    <strong className="block truncate text-xs">{label}</strong><span className="block truncate text-[11px] text-[var(--text-secondary)]">{item.id}</span>
  </button>;
}

export function WorkflowCanvas({ flow, change, agents, onError }: { flow: Flow; change: (flow: Flow) => void; agents: Agent[]; onError: (error: string) => void }) {
  const { t } = useTranslation('workflow');
  const [selected, setSelected] = useState('');
  const [newType, setNewType] = useState<NodeType>('agent');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [when, setWhen] = useState<Edge['when']>();
  const [name, setName] = useState('');
  const [saved, setSaved] = useState<[string, Flow][]>(readSaved);
  const [notice, setNotice] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState<{ id: string; x: number; y: number } | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor));
  const node = flow.nodes.find((item) => item.id === selected);
  const source = flow.nodes.find((item) => item.id === from);
  const edgeExists = flow.edges.some((edge) => edge.from === from && edge.to === to);
  const preview = (item: FlowNode) => dragging?.id === item.id
    ? { ...item, x: Math.max(0, item.x + dragging.x), y: Math.max(0, item.y + dragging.y) } : item;

  function update(id: string, patch: Partial<FlowNode>) {
    change({ ...flow, nodes: flow.nodes.map((item) => item.id === id ? { ...item, ...patch } : item) });
  }
  function load(next: Flow, label = '') {
    change(next); setSelected(''); setFrom(''); setTo(''); setName(label); setNotice(''); onError('');
  }
  function save() {
    const label = name.trim();
    if (!label || (saved.some(([existing]) => existing === label) && !window.confirm(t('overwrite')))) return;
    const next: [string, Flow][] = [...saved.filter(([existing]) => existing !== label), [label, flow]];
    try { localStorage.setItem(storageKey, JSON.stringify(next)); setSaved(next); setNotice(t('saved')); }
    catch (cause) { onError(String(cause)); }
  }
  function exportFlow() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(flow, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url; link.download = (name.trim() || 'workflow') + '.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return <div className="space-y-3">
    <div className="flex flex-wrap gap-2">
      <select aria-label={t('templates')} className={field} value="" onChange={(e) => {
        if (e.target.value === 'echo' || e.target.value === 'map' || e.target.value === 'review') load(preset(e.target.value));
        else { const [label, template] = saved[Number(e.target.value)]; load(template, label); }
      }}><option value="" disabled>{t('templates')}</option><option value="echo">{t('echo')}</option><option value="map">Map–Reduce</option><option value="review">Review Chain</option>
        {saved.map(([label], i) => <option key={label} value={i}>{label}</option>)}</select>
      <input className={field} aria-label={t('templateName')} placeholder={t('templateName')} value={name} onChange={(e) => setName(e.target.value)} />
      <button type="button" className={field} disabled={!name.trim()} onClick={save}>{t('save')}</button>
      <button type="button" className={field} onClick={() => picker.current?.click()}>{t('import')}</button>
      <input hidden ref={picker} type="file" accept=".json,application/json" onChange={(e) => {
        const file = e.target.files?.[0]; e.target.value = '';
        if (file) void file.text().then((raw) => {
          const imported = parseFlow(JSON.parse(raw));
          if (!imported) throw new Error(t('invalid'));
          load(imported, file.name.replace(/\.json$/i, ''));
        }).catch(() => onError(t('invalid')));
      }} />
      <button type="button" className={field} onClick={exportFlow}>{t('export')}</button>{notice && <span role="status">{notice}</span>}
    </div>
    <div className="flex flex-wrap gap-2">
      <select className={field} aria-label={t('newNode')} value={newType} onChange={(e) => setNewType(e.target.value as NodeType)}>{nodeTypes.map((type) => <option key={type} value={type}>{t(type)}</option>)}</select>
      <button type="button" className={field} onClick={() => {
        const id = newType + '-' + crypto.randomUUID().slice(0, 8);
        change({ ...flow, nodes: [...flow.nodes, { id, type: newType, x: 25 + flow.nodes.length % 5 * 145, y: 260 + Math.floor(flow.nodes.length / 5) * 60 }] });
        setSelected(id);
      }}>{t('newNode')}</button>
    </div>
    <DndContext sensors={sensors} accessibility={{
      screenReaderInstructions: { draggable: t('dragInstructions') },
      announcements: {
        onDragStart: ({ active }) => t('dragStarted', { id: active.id }),
        onDragMove: ({ active }) => dragging ? t('dragMoved', { id: active.id, x: Math.round(dragging.x), y: Math.round(dragging.y) }) : undefined,
        onDragOver: () => undefined,
        onDragEnd: ({ active }) => t('dragEnded', { id: active.id }),
        onDragCancel: ({ active }) => t('dragCancelled', { id: active.id }),
      },
    }} onDragStart={({ active }) => { setSelected(String(active.id)); setDragging({ id: String(active.id), x: 0, y: 0 }); }}
      onDragMove={({ active, delta }) => setDragging({ id: String(active.id), x: delta.x, y: delta.y })}
      onDragCancel={() => setDragging(null)} onDragEnd={({ active, delta }) => {
        const item = flow.nodes.find(candidate => candidate.id === active.id);
        // 仅落下时保存坐标；取消保持原图，拖动预览不会把半成品写入模板。
        if (item) update(item.id, { x: Math.max(0, Math.round(item.x + delta.x)), y: Math.max(0, Math.round(item.y + delta.y)) });
        setDragging(null);
      }}>
    <div className="max-h-96 overflow-auto rounded-lg border border-[var(--border)]">
      <div className="relative min-h-56 min-w-full bg-[var(--bg-secondary)]" style={{
        width: Math.max(600, ...flow.nodes.map((item) => item.x + 145)), height: Math.max(220, ...flow.nodes.map((item) => item.y + 65)),
        backgroundImage: 'radial-gradient(var(--border) 1px, transparent 1px)', backgroundSize: '16px 16px',
      }}>
        <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full">
          <defs><marker id="flow-tip" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0 L10 5 L0 10" fill="var(--text-secondary)" /></marker></defs>
          {flow.edges.map((edge, index) => {
            const sourceNode = flow.nodes.find((item) => item.id === edge.from), targetNode = flow.nodes.find((item) => item.id === edge.to);
            const a = sourceNode && preview(sourceNode), b = targetNode && preview(targetNode);
            if (!a || !b) return null;
            return <line key={index} x1={a.x + 118} y1={a.y + 23} x2={b.x} y2={b.y + 23} stroke="var(--text-secondary)" strokeWidth="2" markerEnd="url(#flow-tip)" />;
          })}
        </svg>
        {flow.nodes.map(item => <CanvasNode key={item.id} item={item} selected={selected === item.id}
          choose={() => setSelected(item.id)} label={t(item.type)} dragRole={t('dragRole')} />)}
      </div>
    </div>
    </DndContext>
    {node && <div className="flex flex-wrap items-center gap-2 rounded border border-[var(--border)] p-2">
      <strong>{t('node')} · {node.id}</strong>
      {(node.type === 'agent' || node.type === 'tool') && <select className={field} aria-label={t('agent')} value={node.agentId ?? ''} onChange={(e) => update(node.id, { agentId: e.target.value, toolName: undefined })}>
        <option value="">{t('agent')}</option>{agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select>}
      {node.type === 'agent' && <input className={field} aria-label={t('prompt')} placeholder={t('prompt')} value={node.prompt ?? ''} onChange={(e) => update(node.id, {prompt: e.target.value})} />}
      {node.type === 'condition' && <input className={field} aria-label={t('contains')} placeholder={t('contains')} value={node.contains ?? ''} onChange={(e) => update(node.id, {contains: e.target.value})} />}
      {node.type === 'tool' && <>
        <select className={field} aria-label={t('toolName')} value={node.toolName ?? ''} onChange={(e) => update(node.id, {toolName: e.target.value})}>
          <option value="">{t('toolName')}</option>{agents.find((a) => a.id === node.agentId)?.allowedTools.map((tool) => <option key={tool}>{tool}</option>)}
        </select>
        <textarea key={node.id + JSON.stringify(node.arguments)} className={field} aria-label={t('args')} placeholder={t('args')} defaultValue={JSON.stringify(node.arguments ?? {})} onBlur={(e) => {
          try {
            const args = JSON.parse(e.target.value);
            if (args === null || typeof args !== 'object' || Array.isArray(args)) throw new Error();
            update(node.id, { arguments: args }); onError('');
          } catch { e.target.setCustomValidity(t('badArgs')); e.target.reportValidity(); onError(t('badArgs')); }
        }} onInput={(e) => e.currentTarget.setCustomValidity('')} />
      </>}
      <button type="button" className={field} onClick={() => {
        change({ nodes: flow.nodes.filter((item) => item.id !== node.id), edges: flow.edges.filter((edge) => edge.from !== node.id && edge.to !== node.id) });
        setSelected('');
      }}>{t('remove')}</button>
    </div>}
    <div className="flex flex-wrap items-center gap-2">
      <select className={field} aria-label={t('from')} value={from} onChange={(e) => {setFrom(e.target.value);setWhen(undefined);}}><option value="">{t('from')}</option>{flow.nodes.map((n) => <option key={n.id}>{n.id}</option>)}</select>
      <span>→</span><select className={field} aria-label={t('to')} value={to} onChange={(e) => setTo(e.target.value)}><option value="">{t('to')}</option>{flow.nodes.filter((n) => n.id !== from).map((n) => <option key={n.id}>{n.id}</option>)}</select>
      {source?.type === 'condition' && <select className={field} aria-label={t('when')} value={when ?? ''} onChange={(e) => setWhen(e.target.value as Edge['when'])}>
        <option value="">{t('always')}</option><option value="true">{t('true')}</option><option value="false">{t('false')}</option></select>}
      <button type="button" className={field} disabled={!source || !flow.nodes.some((n) => n.id === to) || from === to || edgeExists} onClick={() => change({ ...flow, edges: [...flow.edges, { from, to, ...(when ? { when } : {}) }] })}>{t('link')}</button>
    </div>
    <details><summary>{t('edges')} ({flow.edges.length})</summary>
      {flow.edges.map((edge, index) => <div className="flex items-center gap-3" key={index}>{edge.from} → {edge.to} {edge.when && t(edge.when)}
        <button type="button" className="underline" onClick={() => change({ ...flow, edges: flow.edges.filter((_, i) => i !== index) })}>{t('unlink')}</button></div>)}
    </details>
  </div>;
}
