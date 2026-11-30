import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getLanguagePreference, setLanguagePreference, type LanguagePreference } from '../../i18n.js';
import { useChatStore } from '../../stores/chat-store.js';
import { UpdateSettings } from './UpdateSettings.js';

export function SettingsModal() {
  const { t } = useTranslation();
  const { settingsOpen, setSettingsOpen, theme, setTheme, apiKeys, setApiKey } = useChatStore();

  if (!settingsOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="settings-title" className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--bg-secondary)] p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 id="settings-title" className="text-lg font-semibold text-[var(--text-primary)]">{t('settings.title')}</h2>
          <button
            type="button"
            onClick={() => setSettingsOpen(false)}
            className="rounded-lg p-1 text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)]"
            aria-label={t('settings.close')}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4">
          <UpdateSettings />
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
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              {t('settings.theme')}
            </label>
            <div className="flex gap-2">
              {(['dark', 'light'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setTheme(option)}
                  aria-pressed={theme === option}
                  className={`rounded-lg border px-3 py-1.5 text-sm ${
                    theme === option
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                      : 'border-[var(--border)] bg-[var(--bg-tertiary)] text-[var(--text-primary)]'
                  }`}
                >
                  {t('settings.' + option)}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label htmlFor="claude-key" className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              {t('settings.claude')}
            </label>
            <input
              id="claude-key" type="password"
              value={apiKeys['claude'] ?? ''}
              onChange={(e) => setApiKey('claude', e.target.value)}
              placeholder="sk-ant-..."
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-tertiary)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="openai-key" className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              {t('settings.openai')}
            </label>
            <input
              id="openai-key" type="password"
              value={apiKeys['openai'] ?? ''}
              onChange={(e) => setApiKey('openai', e.target.value)}
              placeholder="sk-..."
              className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg-tertiary)] px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
