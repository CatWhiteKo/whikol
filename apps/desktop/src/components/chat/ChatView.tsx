import { Columns2, Moon, PanelLeft, Send, Square, Sun, Wrench } from 'lucide-react';
import { lazy, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useChatStore } from '../../stores/chat-store.js';
import { DeferredContent, ModuleStatus } from '../common/DeferredContent.js';
import { routeLabels, type ContentPart, type RouteStrategy } from '../../lib/engine-client.js';
import { ToolCallCard } from './ToolCallCard.js';
import { ToolPanel } from './ToolPanel.js';
import { AttachmentPicker, type DraftAttachment } from './AttachmentPicker.js';
import { AgentManager } from './AgentManager.js';
import { ImagePreview } from '../common/ImagePreview.js';
import { MessageActions } from './MessageActions.js';

// 比较视图也引用 Markdown，必须同时切断该静态入口；lazy 类型保持稳定以保留流式组件状态。
const CompareView = lazy(() => import('./CompareView.js').then(module => ({ default: module.CompareView })));
const MarkdownRenderer = lazy(() => import('../common/MarkdownRenderer.js').then(module => ({ default: module.MarkdownRenderer })));

function PendingMarkdown({ content, failed = false }: { content: string; failed?: boolean }) {
  return <><ModuleStatus failed={failed} /><div className="whitespace-pre-wrap">{content}</div></>;
}

export function ChatView() {
  const { t, i18n } = useTranslation('desktopChat');
  const [copyFeedback, setCopyFeedback] = useState<{ id: string; failed: boolean } | null>(null);
  const copyRequest = useRef(0);
  useEffect(() => () => { copyRequest.current++; }, []);
  const {
    theme,
    engineHealthy, loadingHistory,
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
    editMessage, deleteMessage, messageMutationPending, selectConversation,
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
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const field = inputRef.current;
    if (!field) return;
    // 先释放旧高度，删除正文与发送清空时才能缩回一行；最大高度由 CSS 限制并保留内部滚动。
    const resize = () => { field.style.height = 'auto'; field.style.height = `${field.scrollHeight}px`; };
    resize();
    let width = field.clientWidth;
    const observer = new ResizeObserver(() => {
      // 只响应宽度变化，避免高度同步反复触发自身，同时覆盖侧栏展开导致的重新折行。
      if (field.clientWidth !== width) { width = field.clientWidth; resize(); }
    });
    observer.observe(field);
    return () => observer.disconnect();
  }, [input, comparing]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [messages]);

  // 模型可以同时请求多个工具，必须按调用 ID 配对，不能依赖返回顺序。
  const results = new Map<string, Extract<ContentPart, { type: 'tool_result' }>>();
  for (const message of messages) {
    for (const part of message.content) {
      if (part.type === 'tool_result') results.set(part.toolUseId, part);
    }
  }

  const modelOptions = providers.flatMap((p) => p.models.map((m) => ({ providerId: p.id, providerName: p.name, modelId: m })));
  const messageActionsDisabled = !engineHealthy || loadingHistory || isStreaming || binding || messageMutationPending;
  const canSend = engineHealthy && modelOptions.length > 0 && !loadingHistory && !attachmentBusy && !binding && !messageMutationPending && Boolean(input.trim() || attachments.length);
  // 分支请求不在原会话追加流式消息；只标记本会话末尾尚未持久化的助手，避免历史记录误闪烁。
  const streamingMessage = isStreaming && messages.at(-1)?.role === 'assistant' && !messages.at(-1)?.persisted ? messages.at(-1)?.id : undefined;

  const handleSubmit = async () => {
    if (!canSend || isStreaming) return;
    const text = input;
    await sendMessage(text, attachments.map((attachment) => attachment.part));
    if (!useChatStore.getState().error) {
      setInput((current) => current === text ? '' : current);
      setAttachments((current) => current === attachments ? [] : current);
    }
  };

  if (comparing) return <DeferredContent><CompareView models={providers.flatMap((p) => p.models.map((modelId) => ({ providerId: p.id, providerName: p.name, modelId })))}
    theme={theme} agentId={agentId} initialText={input} initialAttachments={attachments} onBack={() => setComparing(false)}
    onContinue={async (column) => {
      await openResult(column.conversationId);
      setModel(column.model.providerId, column.model.modelId);
      setComparing(false);
      setInput('');
      setAttachments([]);
    }} /></DeferredContent>;

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col bg-[var(--bg-primary)]">
      {managingAgents && <AgentManager agents={agents} providers={providers} refresh={refreshAgents} close={() => setManagingAgents(false)} />}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--border)] px-4">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <button
            data-whikol-sidebar-trigger
            type="button"
            onClick={toggleSidebar}
            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)]"
            aria-label={t('sidebar')}
          >
            <PanelLeft className="h-4 w-4" />
          </button>

          <select
            aria-label={t('model')}
            disabled={messageMutationPending}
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
            className="min-w-0 max-w-[48vw] rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-2.5 py-1 text-sm text-[var(--text-primary)] focus:outline-none"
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
        {messages.length === 0 ? (!loadingHistory && error ? null : (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <h2 className="text-xl font-semibold text-[var(--text-primary)]">Whikol Agent</h2>
            <p className="mt-2 text-sm text-[var(--text-secondary)]">
              {t(loadingHistory ? 'loading' : selectedProviderId === 'demo' ? 'demoWelcome' : 'welcome')}
            </p>
          </div>
        )) : (
          <div className="mx-auto flex max-w-3xl flex-col gap-4">
            {messages.map((msg) => {
              const visible = msg.content.filter((part) => part.type === 'text' || part.type === 'tool_use' || part.type === 'image');
              if (!visible.length && msg.content.length && !msg.persisted) return null;
              const isUser = msg.role === 'user';
              const isSystem = msg.role === 'system';
              const timestamp = msg.createdAt && Number.isFinite(Date.parse(msg.createdAt)) ? new Date(msg.createdAt) : undefined;
              const tokens = msg.metadata?.tokens;
              const validTokens = tokens && Number.isFinite(tokens.inputTokens) && Number.isFinite(tokens.outputTokens) && tokens.inputTokens >= 0 && tokens.outputTokens >= 0 ? tokens : undefined;
              return (
                <div
                  key={msg.id}
                  className={`flex ${isSystem ? 'justify-center' : isUser ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    data-whikol-user-bubble={isUser ? '' : undefined}
                    role={isSystem ? 'note' : undefined}
                    aria-label={isSystem ? t('systemMessage') : undefined}
                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm ${
                      isUser
                        ? 'bg-[var(--accent-fill)] text-white'
                        : isSystem ? 'border border-[var(--border)] bg-[var(--bg-tertiary)] text-[var(--text-secondary)]'
                        : 'border border-[var(--border)] bg-[var(--bg-secondary)] text-[var(--text-primary)]'
                    }`}
                  >
                    {isSystem && <span className="mb-1 block text-xs font-medium">{t('systemMessage')}</span>}
                    {visible.length === 0 && (msg.persisted ? t('hiddenMessage') : '…')}
                    {visible.map((part, index) => {
                      if (part.type === 'image') {
                        const src = part.source.type === 'base64' ? `data:${part.source.mediaType};base64,${part.source.data}` : part.source.url;
                        return <ImagePreview key={index} src={src} alt={t('image')} className="my-1 max-h-56 max-w-full rounded object-contain" />;
                      }
                      if (part.type === 'tool_use') {
                        const result = results.get(part.id);
                        return <ToolCallCard key={part.id} name={part.name} input={part.input} result={result?.content} isError={result?.isError} />;
                      }
                      return isUser
                        ? <div key={index} className="whitespace-pre-wrap">{part.text}</div>
                        : <DeferredContent key={index} fallback={<PendingMarkdown content={part.text} />} errorFallback={<PendingMarkdown content={part.text} failed />}>
                          <MarkdownRenderer content={part.text} theme={theme} />
                        </DeferredContent>;
                    })}
                    {streamingMessage === msg.id && <span aria-hidden="true" data-whikol-stream-cursor className="whikol-stream-cursor" />}
                    <footer className={`mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs ${isUser ? 'text-white' : 'text-[var(--text-secondary)]'}`}>
                      {timestamp && <time dateTime={msg.createdAt} title={timestamp.toLocaleString(i18n.language)}>{timestamp.toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' })}</time>}
                      {msg.metadata?.modelId && <span className="break-all">{msg.metadata.strategy ? `${t(msg.metadata.strategy)} · ${msg.metadata.providerId} / ` : ''}{msg.metadata.modelId}</span>}
                      {validTokens && <span tabIndex={0} title={t('tokenDetails', { input: validTokens.inputTokens, output: validTokens.outputTokens })}
                        aria-label={t('tokenDetails', { input: validTokens.inputTokens, output: validTokens.outputTokens })}>{(validTokens.inputTokens + validTokens.outputTokens).toLocaleString(i18n.language)} token</span>}
                      <button type="button" disabled={!visible.some(part => part.type === 'text' || part.type === 'image') || (isStreaming && !msg.persisted && !isUser)} className="rounded px-1 py-1 underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-current disabled:opacity-40"
                        onClick={() => {
                          const request = ++copyRequest.current;
                          setCopyFeedback(null);
                          // 只复制可见正文；图片采用占位说明，不把附件编码或工具参数写入剪贴板。
                          const text = msg.content.flatMap(part => part.type === 'text' ? [part.text.replace(/data:image\/[^\s)"'>]+/gi, `[${t('image')}]`)] : part.type === 'image' ? [`[${t('image')}]`] : []).join('\n');
                          void Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(
                            () => { if (copyRequest.current === request) setCopyFeedback({ id: msg.id, failed: false }); },
                            () => { if (copyRequest.current === request) setCopyFeedback({ id: msg.id, failed: true }); },
                          );
                        }}>{t('copyMessage')}</button>
                      {copyFeedback?.id === msg.id && <span role={copyFeedback.failed ? 'alert' : 'status'}>{t(copyFeedback.failed ? 'copyFailed' : 'copiedMessage')}</span>}
                    </footer>
                    {msg.role === 'assistant' && msg.persisted && (
                      <select data-whikol-regenerate={msg.id} aria-label={t('regenerate')} value="" disabled={messageActionsDisabled} className="mt-2 max-w-full rounded bg-[var(--bg-primary)] px-2 py-1 text-xs"
                        onChange={(event) => {
                          const model = modelOptions.find((item) => item.providerId + ':' + item.modelId === event.target.value);
                          if (model) regenerate(msg.id, model.providerId, model.modelId);
                        }}>
                        <option disabled value="">{t('regenerate')}</option>
                        {modelOptions.filter((item) => item.modelId !== msg.metadata?.modelId || item.providerId !== msg.metadata?.providerId)
                          .map((item) => <option key={item.providerId + ':' + item.modelId} value={item.providerId + ':' + item.modelId}>{item.providerName} · {item.modelId}</option>)}
                      </select>
                    )}
                    <MessageActions key={`${activeConversationId}:${msg.id}`} message={msg} disabled={messageActionsDisabled} error={error}
                      onEdit={text => editMessage(msg.id, text)}
                      onDelete={() => deleteMessage(msg.id)} />
                  </div>
                </div>
              );
            })}
            <div ref={endRef} />
          </div>
        )}
        {error && <div role="alert" className="mx-auto mt-3 max-w-3xl rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2 text-sm text-red-400">
          {error}
          {activeConversationId && <button type="button" disabled={isStreaming || messageMutationPending || loadingHistory}
            onClick={() => void selectConversation(activeConversationId)}
            className="ml-2 rounded px-2 py-1 underline underline-offset-2 disabled:opacity-40">{t('reloadHistory')}</button>}
        </div>}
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
            ref={inputRef}
            rows={1}
            data-whikol-chat-input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) {
                e.preventDefault();
                void handleSubmit();
              }
            }}
            placeholder={t('prompt')}
            className="max-h-40 min-w-0 flex-1 resize-none overflow-y-auto bg-transparent px-2 py-1.5 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-secondary)] focus:outline-none"
          />
          {isStreaming ? (
            <button
              type="button"
              data-whikol-stop-generation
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
              disabled={!canSend}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-fill)] text-white transition hover:bg-[var(--accent-fill-hover)] disabled:opacity-40"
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
