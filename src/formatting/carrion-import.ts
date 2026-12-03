import TurndownService from 'turndown';
import { carrionMarkdownToHtml, sanitizeCarrionHtml } from './carrion';

export function importCarrionSource(source: string, extension: string) {
  const html =
    extension === 'html' ||
    (extension === 'txt' && /^\s*<(?:!doctype\b|[a-z][\w-]*(?=[\s/>]))/i.test(source))
      ? sanitizeCarrionHtml(source)
      : carrionMarkdownToHtml(source);
  const converter = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
    defaultReplacement: (_content, node) =>
      (node as HTMLElement & { isBlock: boolean }).isBlock
        ? '\n\n' + node.outerHTML + '\n\n'
        : node.outerHTML,
  });
  const escape = converter.escape.bind(converter);
  converter.escape = (text) => escape(text).replace(/[{}+]/g, '\\$&').replace(/^:::/gm, '\\:::');
  converter.addRule('strikethrough', {
    filter: ['s', 'del'],
    replacement: (content) => '~~' + content + '~~',
  });
  converter.addRule('collapsible', {
    filter: (node) => node.nodeName === 'DETAILS' && node.firstElementChild?.tagName === 'SUMMARY',
    replacement: (_content, node) => {
      const element = node as HTMLElement;
      const title = element.firstElementChild!;
      const label = title.textContent?.trim();
      if (title.attributes.length || title.children.length || !label || /[\[\]\r\n]/.test(label))
        return '\n\n' + element.outerHTML + '\n\n';
      const body = element.cloneNode(true) as HTMLElement;
      body.firstElementChild!.remove();
      return '\n\n:::collapse ' + label + '\n' + converter.turndown(body.innerHTML) + '\n:::\n\n';
    },
  });
  // Keep attributes and HTML-specific structures that Markdown cannot represent losslessly.
  converter.addRule('preserveProfileHtml', {
    filter: (node) => {
      const element = node as HTMLElement;
      const tag = element.tagName;
      if (['TABLE', 'STYLE', 'LINK'].includes(tag)) return true;
      const represented =
        tag === 'A'
          ? ['href', 'title']
          : tag === 'IMG'
            ? ['src', 'alt', 'title']
            : tag === 'OL'
              ? ['start']
              : [];
      return (
        [...element.attributes].some((attribute) => !represented.includes(attribute.name)) &&
        !(
          tag === 'CODE' &&
          element.parentElement?.tagName === 'PRE' &&
          /^language-/.test(element.className)
        )
      );
    },
    replacement: (_content, node) =>
      (node as HTMLElement & { isBlock: boolean }).isBlock ||
      ['STYLE', 'LINK'].includes(node.nodeName)
        ? '\n\n' + node.outerHTML + '\n\n'
        : node.outerHTML,
  });
  return converter.turndown(html);
}
