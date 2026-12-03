import TurndownService from 'turndown';
import { carrionMarkdownToHtml, flistColors, sanitizeCarrionHtml } from './carrion';
import { resolvedColor } from './colors';
import { decompileFonts } from './fonts';
import { safeUrl } from './urls';

function block(name: string, content: string, argument = '') {
  return '\n\n:::' + name + (argument ? ' ' + argument : '') + '\n' + content.trim() + '\n:::\n\n';
}

function hostedIcon(url: string | null, kind: 'avatar' | 'eicon') {
  if (!url) return;
  const { origin, pathname } = new URL(url);
  if (origin !== 'https://static.f-list.net') return;
  const path = pathname.match(/^\/images\/(avatar|eicon)\/([^/]+)\.(?:png|gif)$/i);
  if (!path || path[1].toLowerCase() !== kind) return;
  try {
    const name = decodeURIComponent(path[2]);
    if (/^[a-z0-9_ -]+$/i.test(name)) return name;
  } catch {
    // A malformed URL remains an ordinary image.
  }
}

function themeColor(element: HTMLElement) {
  return Object.keys(flistColors).find((name) => element.classList.contains(name + 'Text'));
}

function folioColor(element: HTMLElement) {
  const style = element.style;
  const value = style.color || element.getAttribute('color') || '';
  if (!value) return themeColor(element);
  const rgb = value.match(/^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/i);
  const hex = rgb
    ? '#' +
      rgb
        .slice(1)
        .map((part) => Number(part).toString(16).padStart(2, '0'))
        .join('')
    : value;
  const expand = (color: string) =>
    color.replace(/^#([a-f0-9])([a-f0-9])([a-f0-9])$/i, '#$1$1$2$2$3$3').toLowerCase();
  return (
    Object.keys(flistColors).find((name) => expand(flistColors[name]) === expand(hex)) ??
    resolvedColor(hex)
  );
}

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
  });
  const escape = converter.escape.bind(converter);
  converter.escape = (text) =>
    escape(text)
      .replace(/[{}+]/g, '\\$&')
      .replace(/^:::/gm, '\\:::')
      .replace(/[<>]/g, (char) => (char === '<' ? '&lt;' : '&gt;'))
      .split('\n')
      .map((line) => decompileFonts(line, false))
      .join('\n');

  converter.remove(
    (node) =>
      node.classList.contains('quoteHeader') &&
      node.parentElement?.tagName === 'BLOCKQUOTE' &&
      node.parentElement.firstElementChild === node &&
      node.textContent?.trim() === 'Quote:',
  );
  converter.remove(['style', 'link']);
  const inlineTags: Record<string, string> = {
    S: 's',
    DEL: 's',
    U: 'u',
    BIG: 'big',
    SMALL: 'small',
    SUP: 'sup',
    SUB: 'sub',
  };
  converter.addRule('folioInline', {
    filter: (node) => Object.hasOwn(inlineTags, node.nodeName),
    replacement: (content, node) =>
      content
        .trim()
        .split('\n')
        .map((line) =>
          line.trim() ? '{' + inlineTags[node.nodeName] + '|' + line.trim() + '}' : line,
        )
        .join('\n'),
  });
  converter.addRule('collapsible', {
    filter: 'details',
    replacement: (_content, node) => {
      const title = node.firstElementChild?.tagName === 'SUMMARY' ? node.firstElementChild : null;
      const label = (title?.textContent?.trim() || 'Details')
        .replace(/\s+/g, ' ')
        .replace(/[<>]/g, (char) => (char === '<' ? '&lt;' : '&gt;'))
        .replace(/\[/g, '(')
        .replace(/\]/g, ')');
      const body = node.cloneNode(true) as HTMLElement;
      if (title) body.firstElementChild?.remove();
      return block('collapse', converter.turndown(body.innerHTML), decompileFonts(label, false));
    },
  });
  converter.addRule('folioStyles', {
    filter: (node) =>
      !['IMG', 'A', 'DETAILS', 'TABLE', 'STYLE', 'LINK'].includes(node.nodeName) &&
      (node.hasAttribute('style') ||
        node.hasAttribute('align') ||
        themeColor(node as HTMLElement) !== undefined),
    replacement: (content, node) => {
      const element = node as HTMLElement;
      const tag = element.tagName.toLowerCase();
      const alignment = (
        element.style.textAlign ||
        element.getAttribute('align') ||
        ''
      ).toLowerCase();
      const color = folioColor(element);
      let result = content;
      if (color)
        result =
          /^(?:span|em|strong|b|i|u|s|small|big|sub|sup)$/.test(tag) && !content.includes('\n')
            ? '{color:' + color + '|' + content + '}'
            : block('color', content, color);
      if (['left', 'center', 'right', 'justify'].includes(alignment))
        result = block(alignment, result);
      if (element.style.marginLeft === '2em') result = block('indent', result);
      if (/^h[1-6]$/.test(tag))
        return result.includes('\n')
          ? block('heading', result)
          : '\n\n' + '#'.repeat(Number(tag[1])) + ' ' + result + '\n\n';
      if (tag === 'blockquote') return block('quote', result);
      const emphasis: Record<string, string> = {
        b: 'b',
        strong: 'b',
        i: 'i',
        em: 'i',
        ...Object.fromEntries(
          Object.entries(inlineTags).map(([name, value]) => [name.toLowerCase(), value]),
        ),
      };
      const macro = Object.hasOwn(emphasis, tag) ? emphasis[tag] : undefined;
      if (macro && !result.includes('\n')) return '{' + macro + '|' + result + '}';
      return /^(?:div|p|section|article|blockquote)$/.test(tag)
        ? '\n\n' + result.trim() + '\n\n'
        : result;
    },
  });
  converter.addRule('images', {
    filter: 'img',
    replacement: (_content, node) => {
      const alt = node.getAttribute('alt') || '';
      const url = safeUrl(node.getAttribute('src') || '');
      if (!url) return converter.escape(alt);
      const eicon = hostedIcon(url, 'eicon');
      if (eicon) return '{eicon:' + eicon + '}';
      const avatar = hostedIcon(url, 'avatar');
      if (avatar) return '{icon:' + avatar + '}';
      const id = globalThis.FolioLocalImages?.findHttpsId?.(url);
      const label = converter.escape(alt.replace(/\s+/g, ' '));
      return id
        ? '{img:' + id + (label ? '|' + label : '') + '}'
        : '![' + label + '](' + url.replace(/\(/g, '%28').replace(/\)/g, '%29') + ')';
    },
  });
  converter.addRule('characterLink', {
    filter: (node) =>
      node.nodeName === 'A' &&
      !node.childElementCount &&
      /^[a-z0-9_ -]+$/i.test(node.textContent?.trim() || ''),
    replacement: (content, node) => {
      const label = node.textContent!.trim();
      const url = safeUrl(node.getAttribute('href') || '');
      const profile = 'https://www.f-list.net/c/' + encodeURIComponent(label.toLowerCase());
      if (url === profile || url === profile + '/') return '{user:' + label + '}';
      return url
        ? '[' + content + '](' + url.replace(/\(/g, '%28').replace(/\)/g, '%29') + ')'
        : content;
    },
  });
  converter.addRule('linkedAvatar', {
    filter: (node) =>
      node.nodeName === 'A' &&
      node.childElementCount === 1 &&
      node.firstElementChild?.tagName === 'IMG' &&
      !node.textContent?.trim(),
    replacement: (content, node) => {
      const name = hostedIcon(safeUrl(node.firstElementChild?.getAttribute('src') || ''), 'avatar');
      const url = safeUrl(node.getAttribute('href') || '');
      const profile = name && 'https://www.f-list.net/c/' + encodeURIComponent(name.toLowerCase());
      if (profile && (url === profile || url === profile + '/')) return content;
      return url
        ? '[' + content + '](' + url.replace(/\(/g, '%28').replace(/\)/g, '%29') + ')'
        : content;
    },
  });
  converter.addRule('tables', {
    filter: 'table',
    replacement: (_content, node) => {
      const rows = [...(node as HTMLTableElement).rows].map((row) =>
        [...row.cells].map((cell) =>
          converter
            .turndown(cell.innerHTML)
            .replace(/\s*\n\s*/g, ' ')
            .replace(/(?<!\\)\|/g, '\\|'),
        ),
      );
      const header = rows.shift();
      if (!header?.length) return '';
      const line = (cells: string[]) => '| ' + cells.join(' | ') + ' |';
      return (
        '\n\n' +
        [line(header), line(header.map(() => '---')), ...rows.map(line)].join('\n') +
        '\n\n'
      );
    },
  });
  return converter.turndown(html);
}
