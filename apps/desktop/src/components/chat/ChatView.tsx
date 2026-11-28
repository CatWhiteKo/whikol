import { Columns2, Moon, PanelLeft, Send, Square, Sun, Wrench } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useChatStore } from '../../stores/chat-store.js';
import { MarkdownRenderer } from '../common/MarkdownRenderer.js';
import { routeLabels, type ContentPart, type RouteStrategy } from '../../lib/engine-client.js';
import { ToolCallCard } from './ToolCallCard.js';
import { ToolPanel } from './ToolPanel.js';
import { AttachmentPicker, type DraftAttachment } from './AttachmentPicker.js';
import { CompareView } from './CompareView.js';
import { AgentManager } from './AgentManager.js';

export function ChatView() {
  const { t } = useTranslation('desktopChat');
  const {
    theme,
    engineHealthy,
    providers,
    selectedProviderId,
    selectedModelId,
    routeStrategy,
    messages,
    isStreaming,
    error,
    toggleSidebar,
    toggleTheme,
    setModel,
    sendMessage,
    stopStreaming,
    regenerate,
    openResult,
    agents, refreshAgents, bindAgent, conversations, activeConversationId, draftAgentId,
  } = useChatStore();

  const [input, setInput] = useState('');
  const [managingAgents, setManagingAgents] = useState(false);
  const [binding, setBinding] = useState(false);
  const [agentError, setAgentError] = useState('');
  const agentId = activeConversationId ? conversations.find((item) => item.id === activeConversationId)?.agentId : draftAgentId;
  const [comparing, setComparing] = useState(false);
  const [attachments, setAttachments] = useState<DraftAttachment[]>([]);
  const [attachmentBusy, setAttachmentBusy] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // 模型可以同时请求多个工具，必须按调用 ID 配对，不能依赖返回顺序。
  const results = new Map<string, Extract<ContentPart, { type: 'tool_result' }>>();
  for (const message of messages) {
    for (const part of message.content) {
      if (part.type === 'tool_result') results.set(part.toolUseId, part);
    }
  }

  const modelOptions =
    providers.length > 0
      ? providers.flatMap((p) => p.models.map((m) => ({ providerId: p.id, providerName: p.name, modelId: m })))
      : [
          { providerId: 'claude', providerName: 'Anthropic Claude', modelId: 'claude-sonnet-4-20250514' },
          { providerId: 'openai', providerName: 'OpenAI', modelId: 'gpt-4o' },
        ];

  const handleSubmit = async () => {
    if ((!input.trim() && !attachments.length) || isStreaming || attachmentBusy || binding) return;
    const text = input;
    setInput('');
    setAttachments([]);
    await sendMessage(text, attachments.map((attachment) => attachment.part));
  };

  if (comparing) return <CompareView models={providers.flatMap((p) => p.models.map((modelId) => ({ providerId: p.id, providerName: p.name, modelId })))}
    theme={theme} agentId={agentId} initialText={input} initialAttachments={attachments} onBack={() => setComparing(false)}
    onContinue={async (column) => {
      await openResult(column.conversationId);
      setModel(column.model.providerId, column.model.modelId);
      setComparing(false);
      setInput('');
      setAttachments([]);
    }} />;

  return (
    <div className="flex h-full flex-1 flex-col bg-[var(--bg-primary)]">
      {managingAgents && <AgentManager agents={agents} providers={providers} refresh={refreshAgents} close={() => setManagingAgents(false)} />}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--border)] px-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={toggleSidebar}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
            aria-label={t('sidebar')}
          >
            <PanelLeft className="h-4 w-4" />
          </button>

          <select
            aria-label={t('model')}
            value={selectedProviderId === 'auto' ? `auto:${routeStrategy ?? ''}` : `${selectedProviderId}:${selectedModelId}`}
            onChange={(e) => {
              const [providerId, ...rest] = e.target.value.split(':');
              const choice = rest.join(':');
              if (providerId === 'auto') {
                setModel('auto', '', choice in routeLabels ? choice as RouteStrategy : undefined);
              } else {
                setModel(providerId, choice);
              }
            }}
            className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-2.5 py-1 text-sm text-[var(--text-primary)] focus:outline-none"
          >
            <optgroup label={t('automatic')}>
              <option value="auto:">{t('auto')} · {t('follow')}</option>
              {Object.keys(routeLabels).map((strategy) => (
                <option key={strategy} value={`auto:${strategy}`}>{t('auto')} · {t(strategy)}</option>
              ))}
            </optgroup>
            <optgroup label={t('manual')}>
              {modelOptions.map((opt) => (
                <option key={`${opt.providerId}:${opt.modelId}`} value={`${opt.providerId}:${opt.modelId}`}>
                  {opt.providerName} — {opt.modelId}
                </option>
              ))}
            </optgroup>
          </select>
        </div>

        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
            <span
              className={`h-2 w-2 rounded-full ${engineHealthy ? 'bg-green-500' : 'bg-amber-500'}`}
            />
            {t(engineHealthy ? 'online' : 'offline')}
          </span>

          <button
            type="button"
            onClick={toggleTheme}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
            aria-label={t('theme')}
          >
            {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
      </header>
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] px-4 py-1.5 text-xs">
        <label>{t('role')} <select aria-label={t('role')} disabled={isStreaming || binding} value={agentId ?? ''} className="max-w-44 rounded bg-[var(--bg-secondary)] p-1"
          onChange={(e) => {
            setBinding(true);
            setAgentError('');
            void bindAgent(e.target.value || undefined).catch((cause: unknown) => setAgentError(String(cause))).finally(() => setBinding(false));
          }}>
          <option value="">{t('noRole')}</option>{agents.map((agent) => <option key={agent.id} value={agent.id}>{agent.name}</option>)}
        </select></label>
        <button type="button" className="rounded px-2 py-1 hover:bg-[var(--bg-tertiary)]" onClick={() => setManagingAgents(true)}>{t('roles')}</button>
        {agentError && <span role="alert" className="text-red-500">{agentError}</span>}
      </div>

      <div role="log" aria-live="polite" className="flex-1 overflow-y-auto px-6 py-6">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <h2 className="text-xl font-semibold text-[var(--text-primary)]">Whikol Agent</h2>
            <p className="mt-2 text-sm text-[var(--text-secondary)]">
              {t('welcome')}
            </p>
          </div>
        ) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-4">
            {messages.map((msg) => {
              const visible = msg.content.filter((part) => part.type === 'text' || part.type === 'tool_use' || part.type === 'image');
              if (!visible.length && msg.content.length) return null;
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${
                      isUser
                        ? 'bg-[var(--accent)] text-white'
                        : 'border border-[var(--border)] bg-[var(--bg-secondary)] text-[var(--text-primary)]'
                    }`}
                  >
                    {msg.role === 'assistant' && msg.metadata?.modelId && (
                      <p className="mb-2 break-all text-xs text-[var(--text-secondary)]">
                        {msg.metadata.strategy ? `${t(msg.metadata.strategy)} · ${msg.metadata.providerId} / ` : ''}
                        {msg.metadata.modelId}
                      </p>
                    )}
                    {visible.length === 0 && '…'}
                    {visible.map((part, index) => {
                      if (part.type === 'image') {
                        const src = part.source.type === 'base64' ? `data:${part.source.mediaType};base64,${part.source.data}` : part.source.url;
                        return <img key={index} src={src} alt={t('image')} className="my-1 max-h-56 max-w-full rounded object-contain" />;
                      }
                      if (part.type === 'tool_use') {
                        const result = results.get(part.id);
                        return <ToolCallCard key={part.id} name={part.name} input={part.input} result={result?.content} isError={result?.isError} />;
                      }
                      return isUser
                        ? <div key={index} className="whitespace-pre-wrap">{part.text}</div>
                        : <MarkdownRenderer key={index} content={part.text} theme={theme} />;
                    })}
                    {msg.role === 'assistant' && msg.persisted && (
                      <select aria-label={t('regenerate')} value="" disabled={isStreaming} className="mt-2 max-w-full rounded bg-[var(--bg-primary)] px-2 py-1 text-xs"
                        onChange={(event) => {
                          const model = modelOptions.find((item) => item.providerId + ':' + item.modelId === event.target.value);
                          if (model) regenerate(msg.id, model.providerId, model.modelId);
                        }}>
                        <option disabled value="">{t('regenerate')}</option>
                        {modelOptions.filter((item) => item.modelId !== msg.metadata?.modelId || item.providerId !== msg.metadata?.providerId)
                          .map((item) => <option key={item.providerId + ':' + item.modelId} value={item.providerId + ':' + item.modelId}>{item.providerName} · {item.modelId}</option>)}
                      </select>
                    )}
                  </div>
                </div>
              );
            })}
            {error && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2 text-sm text-red-400">
                {error}
              </div>
            )}
            <div ref={endRef} />
          </div>
        )}
      </div>

      <div className="border-t border-[var(--border)] p-4">
        {toolsOpen && !binding && (!agentId || activeConversationId) && <ToolPanel key={`${activeConversationId}:${agentId}:${agents.find((a) => a.id === agentId)?.allowedTools.join(',')}`} conversationId={activeConversationId ?? undefined} />}
        <div className="mx-auto mb-1 max-w-3xl"><AttachmentPicker items={attachments} onChange={setAttachments} disabled={isStreaming} onBusyChange={setAttachmentBusy} /></div>
        <div className="mx-auto flex max-w-3xl items-end gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-2">
          <button type="button" aria-label={t('compare')} title={t('compare')} disabled={isStreaming || attachmentBusy || binding}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg hover:bg-[var(--bg-tertiary)]" onClick={() => setComparing(true)}><Columns2 className="h-4 w-4" /></button>
          <button type="button" disabled={binding || Boolean(agentId && !activeConversationId)} aria-label={t('tools')} aria-expanded={toolsOpen} aria-controls="tool-panel" title={t('tools')}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]"
            onClick={() => setToolsOpen(!toolsOpen)}>
            <Wrench className="h-4 w-4" />
          </button>
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            placeholder={t('prompt')}
            className="max-h-40 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none"
          />
          {isStreaming ? (
            <button
              type="button"
              onClick={stopStreaming}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-red-500 text-white hover:bg-red-600"
              aria-label={t('stop')}
            >
              <Square className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={(!input.trim() && !attachments.length) || attachmentBusy || binding}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-40"
              aria-label={t('send')}
            >
              <Send className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
