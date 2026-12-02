export type Preferences = { theme?: 'light' | 'dark' | 'system'; language?: 'en' | 'zh' | 'system' };
const pendingKey = 'whikol.pendingPreferences';
const changed = 'whikol-preference-change';

function clean(value: Preferences | undefined): Preferences {
  const result: Preferences = {};
  if (value?.theme === 'light' || value?.theme === 'dark' || value?.theme === 'system') result.theme = value.theme;
  if (value?.language === 'zh' || value?.language === 'en' || value?.language === 'system') result.language = value.language;
  return result;
}

function pending(): Preferences {
  try { return clean(JSON.parse(localStorage.getItem(pendingKey) ?? '{}')); }
  catch { return {}; }
}

export function queuePreference(edit: Preferences) {
  localStorage.setItem(pendingKey, JSON.stringify({ ...pending(), ...edit }));
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(changed));
}

export function watchPreferences(apply: (values: Preferences) => void) {
  let active = true;
  let running = false;
  let requested = false;
  const stop = new AbortController();
  async function refresh() {
    requested = true;
    if (running) return;
    running = true;
    try {
      while (active && requested) {
        requested = false;
        const sent = pending();
        const writing = Object.keys(sent).length > 0;
        const response = await fetch('http://127.0.0.1:19831/preferences', {
          method: writing ? 'PATCH' : 'GET',
          ...(writing && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sent) }),
          signal: stop.signal,
        });
        if (!response.ok) return;
        const { preferences } = await response.json() as { preferences: Preferences };
        if (!active) return;
        const outstanding = pending();
        const remote = clean(preferences);
        // 旧版本只把偏好写在本机，首次联动时补齐引擎还没有保存的字段。
        if (!writing) {
          const local = clean({ theme: localStorage.getItem('whikol.theme'), language: localStorage.getItem('whikol-language') } as Preferences);
          if (!remote.theme && !outstanding.theme && local.theme) { outstanding.theme = local.theme; requested = true; }
          if (!remote.language && !outstanding.language && local.language) { outstanding.language = local.language; requested = true; }
        }
        // 请求进行时可能再次编辑同一字段，仅确认本次实际写入且仍相同的值。
        for (const key of ['theme', 'language'] as const) {
          if (writing && sent[key] === outstanding[key] && remote[key] === sent[key]) delete outstanding[key];
          if (outstanding[key]) delete remote[key];
        }
        localStorage.setItem(pendingKey, JSON.stringify(outstanding));
        apply(remote);
      }
    } catch {
      // 离线编辑已持久化。恢复网络、回到窗口或重新启动都会再次尝试。
    } finally {
      running = false;
    }
  }
  void refresh();
  const retry = window.setInterval(() => { if (Object.keys(pending()).length) void refresh(); }, 10_000);
  const events = [changed, 'focus', 'online', 'whikol-engine-ready'];
  for (const event of events) window.addEventListener(event, refresh);
  return () => {
    active = false;
    stop.abort();
    window.clearInterval(retry);
    for (const event of events) window.removeEventListener(event, refresh);
  };
}
