import i18n from 'i18next';
import { queuePreference } from './lib/preferences.js';
import { initReactI18next } from 'react-i18next';
import { desktopChatEn, desktopChatZh } from './lib/chat-locales.js';
import { mediaEn, mediaZh } from './lib/media-locales.js';
import { shellEn, shellZh } from './lib/shell-locales.js';
import { workflowEn, workflowZh } from './lib/workflow-locales.js';
import { memoryEn, memoryZh } from './lib/memory-locales.js';
import { pluginEn, pluginZh } from './lib/plugin-locales.js';
import { settingsSectionsEn, settingsSectionsZh } from './lib/settings-locales.js';

export const resources = {
  zh: { translation: shellZh, desktopChat: desktopChatZh, media: mediaZh, workflow: workflowZh, memory: memoryZh, plugins: pluginZh, settingsSections: settingsSectionsZh },
  en: { translation: shellEn, desktopChat: desktopChatEn, media: mediaEn, workflow: workflowEn, memory: memoryEn, plugins: pluginEn, settingsSections: settingsSectionsEn },
};

export type LanguagePreference = 'system' | 'zh' | 'en';
const preferenceKey = 'whikol-language';

export function getLanguagePreference(): LanguagePreference {
  const saved = typeof window === 'undefined' ? null : window.localStorage.getItem(preferenceKey);
  return saved === 'en' || saved === 'zh' ? saved : 'system';
}

export function resolveLanguage(preference: LanguagePreference, languages: readonly string[]) {
  if (preference !== 'system') return preference;
  // 保留系统的优先级，任意中文地区变体均使用内置中文资源。
  for (const language of languages) {
    const base = language.toLowerCase().split('-')[0];
    if (base === 'zh' || base === 'en') return base;
  }
  return 'en';
}

function preferredLanguage() {
  return resolveLanguage(getLanguagePreference(), typeof window === 'undefined' ? ['zh'] : window.navigator.languages);
}

void i18n.use(initReactI18next).init({
  resources, lng: preferredLanguage(), fallbackLng: 'en', defaultNS: 'translation',
  supportedLngs: ['zh', 'en'], interpolation: { escapeValue: false },
  react: { useSuspense: false },
});

export function setLanguagePreference(preference: LanguagePreference, sync = true) {
  window.localStorage.setItem(preferenceKey, preference);
  void i18n.changeLanguage(preferredLanguage());
  if (sync) queuePreference({ language: preference });
}

export function watchLanguage() {
  const setDocumentLanguage = (language: string) => { document.documentElement.lang = language; };
  const refresh = () => { void i18n.changeLanguage(preferredLanguage()); };
  setDocumentLanguage(i18n.language);
  i18n.on('languageChanged', setDocumentLanguage);
  window.addEventListener('languagechange', refresh);
  window.addEventListener('storage', refresh);
  return () => {
    i18n.off('languageChanged', setDocumentLanguage);
    window.removeEventListener('languagechange', refresh);
    window.removeEventListener('storage', refresh);
  };
}

export default i18n;
