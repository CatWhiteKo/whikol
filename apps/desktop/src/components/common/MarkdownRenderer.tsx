import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { CodeBlock } from './CodeBlock.js';
import { MermaidDiagram } from './MermaidDiagram.js';

interface MarkdownRendererProps {
  content: string;
  theme: 'dark' | 'light';
}

export function MarkdownRenderer({ content, theme }: MarkdownRendererProps) {
  return (
    <div className="prose prose-sm max-w-none break-words leading-relaxed">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { trust: false, maxExpand: 300, maxSize: 10 }]]}
        components={{
          pre({ children }) { return <div className="whitespace-pre-wrap">{children}</div>; },
          code({ className, children }) {
            const match = /language-(\w+)/.exec(className ?? '');
            const text = String(children).replace(/\n$/, '');
            if (match) {
              if (match[1] === 'mermaid') return <MermaidDiagram code={text} theme={theme}/>;
              return <CodeBlock language={match[1]} code={text} theme={theme} />;
            }
            return (
              <code
                className="rounded bg-[var(--bg-tertiary)] px-1.5 py-0.5 font-mono text-[0.85em]"
              >
                {children}
              </code>
            );
          },
          a({ href, children }) {
            return (
              <a
                href={href}
                target="_blank"
                rel="noreferrer"
                className="text-[var(--accent)] underline hover:text-[var(--accent-hover)]"
              >
                {children}
              </a>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
