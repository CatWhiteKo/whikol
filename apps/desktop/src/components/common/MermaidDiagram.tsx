import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

export function MermaidDiagram({ code, theme }: { code: string; theme: 'dark' | 'light' }) {
  const { t } = useTranslation('media');
  const [rendered, setRendered] = useState<{ code: string; theme: string; src?: string }>();
  useEffect(() => {
    let active = true;
    // 流式回答可能不断追加图表语句，短暂停顿后才交给布局引擎。
    const timer = setTimeout(() => {
      async function render() {
        if (code.length > 16000 || /^\s*---|%%\s*\{/m.test(code)) throw new Error('unsupported diagram config');
        const { default: mermaid } = await import('mermaid');
        if (!active) return;
        mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', htmlLabels: false,
          flowchart: { htmlLabels: false }, maxEdges: 200, suppressErrorRendering: true,
          theme: theme === 'dark' ? 'dark' : 'default' });
        const { svg } = await mermaid.render(`diagram-${crypto.randomUUID()}`, code);
        // 图片上下文不执行 SVG 脚本或事件，也不会把 Mermaid 的标记插入应用 DOM。
        if (active) setRendered({ code, theme, src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` });
      }
      void render().catch(() => { if (active) setRendered({ code, theme }); });
    }, 150);
    return () => { active = false; clearTimeout(timer); };
  }, [code, theme]);
  if (rendered?.code === code && rendered.theme === theme && rendered.src) {
    return <img className="my-3 max-w-full" alt={t('diagram')} src={rendered.src}/>;
  }
  return <div>{rendered?.code === code && !rendered.src && <p role="status">{t('diagramError')}</p>}
    <pre className="overflow-x-auto whitespace-pre p-2"><code>{code}</code></pre></div>;
}
