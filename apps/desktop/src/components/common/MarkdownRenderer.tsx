import { useMemo, type ReactNode } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import { useTranslation } from 'react-i18next';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { CodeBlock } from './CodeBlock.js';
import { MermaidDiagram } from './MermaidDiagram.js';
import { ImagePreview } from './ImagePreview.js';

interface MarkdownRendererProps {
  content: string;
  theme: 'dark' | 'light';
}

// 保持组件身份稳定，流式正文更新时不能卸载已打开的图片查看层。
function MarkdownImage({ src, alt }: { src?: string; alt?: string }) {
  return src ? <ImagePreview src={src} alt={alt ?? ''} className="my-1 max-h-56 max-w-full rounded object-contain" /> : null;
}

function MarkdownTable({ children }: { children?: ReactNode }) {
  const { t } = useTranslation('media');
  // 表格保留原生语义，仅在外层滚动，长列不会撑开消息气泡；键盘用户也能进入滚动区域。
  return <div className="whikol-markdown-table" role="region" aria-label={t('table')} tabIndex={0}><table>{children}</table></div>;
}

export function MarkdownRenderer({ content, theme }: MarkdownRendererProps) {
  // 流式正文变更不应替换渲染组件身份，否则代码复制状态与正在查看的媒体会被无故卸载。
  const components = useMemo<Components>(() => ({
    img: MarkdownImage,
    table: MarkdownTable,
    pre({ node, children }) {
      const codeNode = node?.children.find(child => child.type === 'element' && child.tagName === 'code');
      if (codeNode?.type !== 'element') return <pre>{children}</pre>;
      const classes = codeNode.properties.className;
      // fenced code 可以没有语言；c++、c# 等合法名字不能按 \w 截断成另一种语言。
      const language = /(?:^|\s)language-([^\s]+)/.exec(Array.isArray(classes) ? classes.join(' ') : String(classes ?? ''))?.[1] ?? 'text';
      const text = codeNode.children.map(child => child.type === 'text' ? child.value : '').join('').replace(/\n$/, '');
      return language === 'mermaid' ? <MermaidDiagram code={text} theme={theme} /> : <CodeBlock language={language} code={text} theme={theme} />;
    },
    code({ children }) {
      return <code className="rounded bg-[var(--bg-tertiary)] px-1.5 py-0.5 font-mono text-[0.85em]">{children}</code>;
    },
    a({ href, children }) {
      return <a href={href} target="_blank" rel="noreferrer" className="text-[var(--accent)] underline hover:text-[var(--accent-hover)]">{children}</a>;
    },
  }), [theme]);
  return (
    <div className="whikol-markdown min-w-0 max-w-none break-words leading-relaxed">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { trust: false, maxExpand: 300, maxSize: 10 }]]}
        components={components}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
