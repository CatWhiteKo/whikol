import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MarkdownRenderer } from '../components/common/MarkdownRenderer.js';
import { readAttachment } from './attachments.js';
import { runExpression } from './expression.js';

describe('附件与富文本', () => {
  it('保留多模态图片字节和 UTF-8 文本，并拒绝伪装成文本的二进制', async () => {
    const image = await readAttachment(new File([Uint8Array.of(137, 80, 78, 71)], 'test.png', { type: 'image/png' }));
    expect(image.part).toEqual({ type: 'image', source: { type: 'base64', mediaType: 'image/png', data: 'iVBORw==' } });
    const document = await readAttachment(new File(['你好，Whikol'], 'note.md'));
    expect(document.part).toEqual({ type: 'text', text: 'note.md\n\n你好，Whikol' });
    await expect(readAttachment(new File([Uint8Array.of(255)], 'binary.txt'))).rejects.toMatchObject({ reason: 'invalidText' });
  });

  it('只解释白名单中的数值语法', () => {
    expect(runExpression('const edge = 3; console.log(Math.sqrt(edge ** 2 + 16));')).toBe('5');
    expect(() => runExpression('window.location')).toThrow();
    expect(() => runExpression('while (true) {}')).toThrow();
  });

  it('将行内与块级数学公式排版为 KaTeX', () => {
    const html = renderToStaticMarkup(<MarkdownRenderer theme="light" content={'值为 $x^2$。\n\n$$\nx+y\n$$'}/>);
    expect(html).toContain('class="katex"');
    expect(html).toContain('class="katex-display"');
  });

  it('升级数学排版依赖后仍拒绝公式中的外部资源与 HTML 扩展', () => {
    // 模型输出不可信；公式不能绕过 Markdown 的链接和资源控制。
    const html = renderToStaticMarkup(<MarkdownRenderer theme="light" content={String.raw`$$\href{https://untrusted.invalid}{link}\includegraphics{https://untrusted.invalid/image}\htmlClass{injected}{x}$$`}/>);
    expect(html).not.toContain('href="https://untrusted.invalid');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('class="injected"');
  });
});
