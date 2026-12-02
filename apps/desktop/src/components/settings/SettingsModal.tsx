import { CredentialSettings } from './CredentialSettings.js';
import { LogSettings } from './LogSettings.js';
import { CrashSettings } from './CrashSettings.js';
import { X } from 'lucide-react';
import { lazy, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Button } from '../ui/button.js';
import { Dialog, DialogContent, DialogTitle } from '../ui/dialog.js';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../ui/tabs.js';
import { getLanguagePreference, setLanguagePreference, type LanguagePreference } from '../../i18n.js';
import { useChatStore } from '../../stores/chat-store.js';
import { UpdateSettings } from './UpdateSettings.js';
import { WindowSettings } from './WindowSettings.js';
import { EngineSettings } from './EngineSettings.js';
import { DeferredContent } from '../common/DeferredContent.js';
import { AgentManager } from '../chat/AgentManager.js';
import appPackage from '../../../package.json';

const sections = ['general', 'provider', 'plugins', 'agent', 'appearance', 'shortcuts', 'about'] as const;
// 保持模态外壳同步可用；仅实际访问插件分类时再加载管理页面，避免反向预载懒路由。
const PluginsView = lazy(() => import('../plugins/PluginsView.js').then(module => ({ default: module.PluginsView })));
type Section = typeof sections[number];
const shortcuts = [
  ['newConversation', 'Mod + N'], ['toggleSidebar', 'Mod + B'], ['search', 'Mod + K'],
  ['openSettings', 'Mod + ,'], ['focusInput', 'Escape'], ['send', 'Enter'], ['newline', 'Shift + Enter'],
  ['stop', 'Escape'], ['regenerate', 'Mod + Shift + R'], ['theme', 'Mod + Shift + T'],
  ['undoDelete', 'Mod + Z'],
] as const;

export function SettingsModal() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { settingsOpen, setSettingsOpen, themePreference, setTheme, agents, providers, refreshAgents } = useChatStore();
  const [section, setSection] = useState<Section>('general');
  const [visited, setVisited] = useState<Section[]>(['general']);
  const [vertical, setVertical] = useState(() => globalThis.matchMedia?.('(min-width: 640px)').matches ?? false);
  const [managingAgents, setManagingAgents] = useState(false);
  const [agentLoading, setAgentLoading] = useState(false);
  const [agentFailed, setAgentFailed] = useState(false);
  const origin = useRef<HTMLElement | null>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const panelScroll = useRef<HTMLDivElement>(null);
  const manageButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const media = window.matchMedia('(min-width: 640px)');
    const update = () => setVertical(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (!settingsOpen) {
      setManagingAgents(false);
      setSection('general');
      setVisited(['general']);
    }
  }, [settingsOpen]);
  useEffect(() => {
    if (!settingsOpen || section !== 'agent') return;
    let current = true;
    setAgentLoading(true);
    setAgentFailed(false);
    void refreshAgents().catch(() => { if (current) setAgentFailed(true); })
      .finally(() => { if (current) setAgentLoading(false); });
    return () => { current = false; };
  }, [settingsOpen, section, refreshAgents]);
  useEffect(() => {
    if (!managingAgents) return;
    const closeInner = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || event.keyCode === 229 ||
        event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      // 保存时 fieldset 暂时禁用会让浏览器焦点落在 body；捕获阶段仍须优先关闭最上层角色弹层。
      event.preventDefault();
      event.stopPropagation();
      setManagingAgents(false);
      requestAnimationFrame(() => manageButton.current?.focus());
    };
    window.addEventListener('keydown', closeInner, true);
    return () => window.removeEventListener('keydown', closeInner, true);
  }, [managingAgents]);

  function select(next: Section) {
    setSection(next);
    setVisited(current => current.includes(next) ? current : [...current, next]);
    if (panelScroll.current) panelScroll.current.scrollTop = 0;
  }

  if (!settingsOpen) return null;

  return (
    <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
    <DialogContent showCloseButton={false} aria-labelledby="settings-title" aria-describedby={undefined}
      onOpenAutoFocus={event => {
        // 设置由全局按钮或快捷键打开，不能依赖不存在的 Radix Trigger 恢复焦点。
        origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        event.preventDefault(); closeButton.current?.focus();
      }}
      onCloseAutoFocus={event => {
        event.preventDefault();
        if (origin.current?.isConnected) origin.current.focus();
      }}
      onPointerDownOutside={event => {
        // 保留原有显式关闭语义，外层误点不能丢失密码或插件配置草稿。
        event.preventDefault();
      }}
      onEscapeKeyDown={event => {
        // 修改键及输入法 Escape 不等于关闭请求；内层原生角色弹窗由捕获监听优先消费。
        if (event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) event.preventDefault();
      }}
      onKeyDown={event => {
        if (event.key === 'Escape') event.stopPropagation();
      }}
      className="h-[min(44rem,90dvh)] w-[min(56rem,calc(100vw-2rem))] max-w-none overflow-hidden p-0">
      <div className="flex h-full min-h-0 flex-col">
        <header className="flex shrink-0 items-center justify-between border-b border-[var(--border)] px-4 py-3 sm:px-6">
          <DialogTitle id="settings-title" className="text-[var(--text-primary)]">{t('settings.title')}</DialogTitle>
          <Button ref={closeButton} variant="ghost" size="icon"
            type="button"
            onClick={() => setSettingsOpen(false)}
            aria-label={t('settings.close')}
          >
            <X className="h-4 w-4" />
          </Button>
        </header>
        <Tabs value={section} onValueChange={next => select(next as Section)} orientation={vertical ? 'vertical' : 'horizontal'} className="min-h-0 flex-1 sm:flex-row">
          <TabsList aria-label={t('settingsSections:categories')}
            className="flex shrink-0 gap-1 overflow-x-auto border-b border-[var(--border)] p-2 sm:w-44 sm:flex-col sm:overflow-x-visible sm:overflow-y-auto sm:border-r sm:border-b-0 sm:p-3">
            {sections.map(id => <TabsTrigger key={id} value={id} id={`settings-tab-${id}`} aria-controls={`settings-panel-${id}`}>
              {t('settingsSections:' + id)}
            </TabsTrigger>)}
          </TabsList>
          <div ref={panelScroll} className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain">
          {/* 已访问的面板只隐藏不卸载，切换分类不会清空密码、插件配置等未保存草稿。 */}
          {visited.map(id => <TabsContent key={id} value={id} forceMount id={`settings-panel-${id}`} aria-labelledby={`settings-tab-${id}`}
            hidden={section !== id} tabIndex={0} className={id === 'plugins' ? 'min-w-0' : 'min-w-0 space-y-5 p-4 sm:p-6'}>
            {id !== 'plugins' && <h3 className="text-base font-semibold">{t('settingsSections:' + id)}</h3>}
            {id === 'general' && <>
          <UpdateSettings />
          <LogSettings />
          <CrashSettings />
          <WindowSettings />
          <EngineSettings />
            </>}
            {id === 'provider' && <CredentialSettings />}
            {id === 'plugins' && <DeferredContent><PluginsView back={() => { setSettingsOpen(false); navigate('/'); }} /></DeferredContent>}
            {id === 'agent' && <div className="space-y-4">
              <Button ref={manageButton} variant="outline" disabled={agentLoading}
                onClick={() => setManagingAgents(true)}>{t('settingsSections:manageAgents')}</Button>
              {agentLoading && <p role="status" className="text-sm text-[var(--text-secondary)]">{t('settingsSections:agentLoading')}</p>}
              {agentFailed && <p role="alert" className="text-sm text-red-500">{t('settingsSections:agentError')}</p>}
              {!agentLoading && !agentFailed && (agents.length ? <ul className="divide-y divide-[var(--border)]">{agents.map(agent => <li key={agent.id} className="py-3">
                <p className="break-words text-sm font-medium">{agent.name}</p><p className="mt-1 line-clamp-2 break-words text-sm text-[var(--text-secondary)]">{agent.systemPrompt}</p>
              </li>)}</ul> : <p className="text-sm text-[var(--text-secondary)]">{t('settingsSections:agentEmpty')}</p>)}
            </div>}
            {id === 'appearance' && <>
          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            {t('settings.language')}
            <select value={getLanguagePreference()} onChange={(event) => setLanguagePreference(event.target.value as LanguagePreference)}
              className="mt-1 block w-full rounded-lg border border-[var(--border)] bg-[var(--bg-tertiary)] px-3 py-2 text-sm text-[var(--text-primary)]">
              <option value="system">{t('settings.system')}</option>
              <option value="zh" lang="zh">中文</option>
              <option value="en" lang="en">English</option>
            </select>
          </label>
          <div>
            <span id="appearance-label" className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              {t('settings.theme')}
            </span>
            <div role="group" aria-labelledby="appearance-label" className="flex gap-2">
              {(['dark', 'light', 'system'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setTheme(option)}
                  aria-pressed={themePreference === option}
                  className={`rounded-lg border px-3 py-1.5 text-sm ${
                    themePreference === option
                      ? 'border-[var(--accent)] bg-[var(--accent-fill)] text-white'
                      : 'border-[var(--border)] bg-[var(--bg-tertiary)] text-[var(--text-primary)]'
                  }`}
                >
                  {t('settings.' + option)}
                </button>
              ))}
            </div>
          </div>
            </>}
            {id === 'shortcuts' && <table className="w-full text-left text-sm">
              <thead><tr className="border-b border-[var(--border)]"><th className="pb-2 pr-4 font-medium">{t('settingsSections:action')}</th><th className="pb-2 font-medium">{t('settingsSections:keys')}</th></tr></thead>
              <tbody>{shortcuts.map(([action, keys]) => <tr key={action} className="border-b border-[var(--border)] last:border-0">
                <td className="py-3 pr-4">{t('settingsSections:' + action)}</td><td className="py-3"><kbd className="text-xs">{keys.replace('Mod', /Mac|iPhone|iPad/.test(navigator.platform) ? 'Cmd' : 'Ctrl')}</kbd></td>
              </tr>)}</tbody>
            </table>}
            {id === 'about' && <div className="space-y-4 text-sm">
              <p className="text-lg font-semibold">Whikol Agent</p>
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-3">
                <dt className="text-[var(--text-secondary)]">{t('settingsSections:version')}</dt><dd>{appPackage.version}</dd>
                <dt className="text-[var(--text-secondary)]">{t('settingsSections:license')}</dt><dd>{appPackage.license}</dd>
              </dl>
              <a href="https://github.com/CatWhiteKo/whikol-agent" target="_blank" rel="noreferrer" className="inline-block text-[var(--accent)] underline underline-offset-4">{t('settingsSections:repository')}</a>
            </div>}
          </TabsContent>)}
          </div>
        </Tabs>
        {managingAgents && <AgentManager agents={agents} providers={providers} refresh={refreshAgents} close={() => {
          setManagingAgents(false); manageButton.current?.focus();
        }} />}
      </div>
    </DialogContent>
    </Dialog>
  );
}
