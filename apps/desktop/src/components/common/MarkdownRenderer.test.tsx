import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { MarkdownRenderer } from './MarkdownRenderer.js';

it('按pre语义识别无语言和完整语言代码块，普通行内代码保持内联且不执行HTML', () => {
  const html = renderToStaticMarkup(<MarkdownRenderer theme="dark" content={'行内 `const x = 1`。\n\n```\n<img src=x onerror=alert(1)>\n```\n\n```c++\nstd::cout << 1;\n```\n\n```c#\nConsole.WriteLine(1);\n```'} />);
  expect(html.match(/data-code-language=/g)).toHaveLength(3);
  for (const language of ['text', 'c++', 'c#']) expect(html).toContain(`data-code-language="${language}"`);
  expect(html).toContain('>const x = 1</code>');
  expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  expect(html).not.toContain('<img src="x"');
});
