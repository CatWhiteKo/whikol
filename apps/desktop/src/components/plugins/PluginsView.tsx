import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { engineClient, type PluginInfo } from '../../lib/engine-client.js';
import { ToolPermissions } from './ToolPermissions.js';

const control = 'rounded border border-[var(--border)] bg-[var(--bg-primary)] px-3 py-1.5';

function draftConfig(plugin: PluginInfo) {
  return Object.fromEntries(Object.entries(plugin.configSchema.properties).map(([name, schema]) => {
    const value = plugin.config[name] ?? schema.default;
    return [name, Array.isArray(value) ? value.join('\n') : value ?? ''];
  })) as Record<string, string>;
}

export function PluginCard({ plugin, update }: { plugin: PluginInfo; update: (plugin: PluginInfo) => void }) {
  const { t } = useTranslation('plugins');
  const [draft, setDraft] = useState(() => draftConfig(plugin));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const properties = Object.entries(plugin.configSchema.properties);

  async function apply(operation: 'install' | 'reload' | 'uninstall' | 'enable' | 'disable') {
    if (busy) return;
    setBusy(true);
    setError('');
    const config: PluginInfo['config'] = {};
    for (const [name, schema] of properties) {
      const value = draft[name].trim();
      // 可选空字段省略，数组始终按行发送以保持字符串中的逗号。
      if (value) config[name] = schema.type === 'array' ? value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean) : value;
    }
    try {
      const result = await engineClient.changePlugin(plugin.id, operation, operation === 'install' || operation === 'reload' ? config : undefined);
      update(result);
      setDraft(draftConfig(result));
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  }
  return <article className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-4">
    <header className="mb-2 flex items-center justify-between"><h2 className="font-semibold">{plugin.name}</h2><span className="text-xs">{t(!plugin.installed ? 'available' : plugin.enabled ? 'installed' : 'disabled')}</span></header>
    <form onSubmit={(event) => { event.preventDefault(); void apply(plugin.installed ? 'reload' : 'install'); }}>
      <fieldset disabled={busy} className="space-y-2 text-sm">
        {properties.length > 0 && <legend className="text-[var(--text-secondary)]">{t('config')}</legend>}
        {properties.map(([name, schema]) => {
          const props = {
            name, required: plugin.configSchema.required?.includes(name), value: draft[name],
            className: control + ' mt-1 block w-full', onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setDraft({ ...draft, [name]: event.target.value }),
          };
          return <label key={name} className="block">{schema.title ?? name}
            {schema.enum ? <select {...props}><option value="" />{schema.enum.map((item) => <option key={item}>{item}</option>)}</select>
              : schema.type === 'array' ? <textarea {...props} rows={3} /> : <input {...props} />}
          </label>;
        })}
        <div className="flex gap-2"><button type="submit" className={control}>{t(plugin.installed ? 'reload' : 'install')}</button>
          {plugin.installed && <button type="button" className={control} onClick={() => void apply(plugin.enabled ? 'disable' : 'enable')}>{t(plugin.enabled ? 'disable' : 'enable')}</button>}
          {plugin.installed && <button type="button" className={control} onClick={() => void apply('uninstall')}>{t('uninstall')}</button>}</div>
      </fieldset>
    </form>
    {error && <p role="alert" className="mt-2 text-red-500">{error}</p>}
  </article>;
}

export function PluginsView({ back }: { back: () => void }) {
  const { t } = useTranslation('plugins');
  const [plugins, setPlugins] = useState<PluginInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    void engineClient.listPlugins(controller.signal).then((items) => {
      if (!controller.signal.aborted) setPlugins(items);
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(String(cause));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [revision]);
  return <main className="min-w-0 flex-1 overflow-auto p-5"><div className="mx-auto max-w-3xl space-y-3">
    <header className="flex items-center justify-between"><h1 className="text-lg font-semibold">{t('title')}</h1><button className={control} onClick={back}>{t('back')}</button></header>
    <ToolPermissions key={revision}/>
    {loading && <p role="status">{t('loading')}</p>}
    {error && <div role="alert"><p>{error}</p><button className={control} onClick={() => setRevision(revision + 1)}>{t('retry')}</button></div>}
    {!loading && !error && !plugins.length && <p>{t('empty')}</p>}
    {plugins.map((plugin) => <PluginCard key={plugin.id} plugin={plugin} update={(next) => setPlugins((current) => current.map((item) => item.id === next.id ? next : item))} />)}
  </div></main>;
}
