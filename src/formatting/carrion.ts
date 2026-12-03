import MarkdownIt from 'markdown-it';
import DOMPurify from 'dompurify';
import { parseBBCode, allowedTags } from './bbcode';
import { inlineMarkdown } from './inline';
import { markdownToBBSource } from './markdown';
import { compileCollapseTitle } from './fonts';
import { macroBlockNames } from './tags';
import { decodeCharacterReference } from './entities';
import { safeUrl } from './urls';
import { warningSource } from './warnings';
import type { Diagnostic } from '../app/types';

// Carrion profile editor allowlists. Its public syntax reference is at carrion.chat/reference/.
const tags =
  'a abbr article aside big blockquote br code dd del details div dl dt em figcaption figure footer h1 h2 h3 h4 h5 h6 header hgroup hr img li link mark marquee nav ol p pre s section small span strong style sub summary sup table tbody td th thead tr u ul'.split(
    ' ',
  );
const attributes =
  'align alt behavior class colspan crossorigin direction height href id loading loop name open referrerpolicy rel reversed rowspan scrollamount scrolldelay src start style target title type valign value width'.split(
    ' ',
  );
const md = new MarkdownIt({ html: true, breaks: true });
// Carrion can display physical newlines in pasted HTML. A rendered break
// already represents the source newline, so emit just the tag.
md.renderer.rules.softbreak = md.renderer.rules.hardbreak = () => '<br>';
for (const type of ['paragraph_open', 'paragraph_close']) {
  md.renderer.rules[type] = (tokens, index, options, _env, renderer) => {
    const content = tokens[index].meta?.alignmentContent;
    return typeof content === 'string' ? content : renderer.renderToken(tokens, index, options);
  };
}
const escape = md.utils.escapeHtml;
const alignments = new Set(['left', 'right', 'center', 'justify']);
const simple: Record<string, string> = {
  b: 'strong',
  i: 'em',
  quote: 'blockquote',
  heading: 'h2',
  noparse: 'code',
  s: 's',
  u: 'u',
  big: 'big',
  small: 'small',
  sup: 'sup',
  sub: 'sub',
};

// F-List Default Blue palette. See docs/preview-themes.md.
export const flistColors: Record<string, string> = {
  red: '#f44',
  blue: '#1e90ff',
  white: '#fff',
  black: '#000',
  yellow: '#ff0',
  green: '#4f4',
  pink: '#ffcbdb',
  gray: '#d3d3d3',
  orange: '#ffa500',
  purple: '#e2afff',
  brown: '#aa840c',
  cyan: '#0ff',
};

function wrapper(tag: string, arg = '', nativeColor = false): [string, string] {
  if (Object.hasOwn(simple, tag)) return ['<' + simple[tag] + '>', '</' + simple[tag] + '>'];
  if (alignments.has(tag)) return ['<div style="text-align: ' + tag + '">', '</div>'];
  if (tag === 'indent') return ['<div style="margin-left: 2em">', '</div>'];
  if (tag === 'collapse')
    return [
      '<details><summary>' + escape(compileCollapseTitle(arg || 'Details')) + '</summary>',
      '</details>',
    ];
  if (tag === 'color' && /^(?:[a-z]+|#[a-f0-9]{3,8})$/i.test(arg))
    return [
      '<span style="color: ' +
        (!nativeColor && Object.hasOwn(flistColors, arg.toLowerCase())
          ? flistColors[arg.toLowerCase()]
          : arg) +
        '">',
      '</span>',
    ];
  return ['', ''];
}

function mappedImageUrl(id: string) {
  const mapping = globalThis.FolioLocalImages?.get(id);
  if (mapping?.kind !== 'url') return null;
  const url = safeUrl(mapping.url);
  return url?.startsWith('https://') ? url : null;
}

function bbHtml(input: string) {
  type Node = ReturnType<typeof parseBBCode>['children'][number];
  function render(node: Node): string {
    if (node.text !== undefined) return escape(node.text).replace(/\n/g, '<br>');
    const body = node.children.map(render).join('');
    const tag = node.tag || '',
      arg = node.param || '';
    if (node.unclosed) return escape(node.open || '') + body;
    if (tag === 'hr') return '<hr>';
    const plain = node.children.map((n) => n.text ?? '').join('');
    if (tag === 'url') {
      const url = safeUrl(arg || plain);
      return url ? '<a href="' + escape(url) + '">' + body + '</a>' : body;
    }
    if (tag === 'user' && /^[a-z0-9_ -]+$/i.test(plain.trim()))
      return (
        '<a href="https://www.f-list.net/c/' +
        encodeURIComponent(plain.trim().toLowerCase()) +
        '/">' +
        body +
        '</a>'
      );
    if ((tag === 'eicon' || tag === 'icon') && /^[a-z0-9_ -]+$/i.test(plain.trim())) {
      const label = plain.trim();
      const name = encodeURIComponent(label.toLowerCase());
      const avatar = tag === 'icon';
      const asset = avatar ? 'avatar/' + name + '.png' : 'eicon/' + name + '.gif';
      const image =
        '<img src="https://static.f-list.net/images/' +
        asset +
        '" width="50" height="50" alt="' +
        escape(label) +
        '">';
      return avatar ? '<a href="https://www.f-list.net/c/' + name + '/">' + image + '</a>' : image;
    }
    if (tag === 'img') {
      const url = /^\d+$/.test(arg) ? mappedImageUrl(arg) : safeUrl(arg || plain);
      return url ? '<img src="' + escape(url) + '" alt="' + escape(arg ? plain : '') + '">' : body;
    }
    const [open, close] = wrapper(tag, arg);
    return open + body + close;
  }
  return render(parseBBCode(input));
}

// Inline rules run after Markdown has identified code spans and escaped delimiters.
md.inline.ruler.before('text', 'folio_macro', (state, silent) => {
  const rest = state.src.slice(state.pos, state.posMax);
  let length = 0,
    html = '';
  const color = rest.match(/^\{color:([a-z]+)\}/i);
  if (color) {
    length = color[0].length;
    html = wrapper('color', color[1], true)[0];
  } else if (rest.startsWith('{/color}')) {
    length = 8;
    html = '</span>';
  } else if (state.env.carrionImport) {
    return false;
  } else if (rest.startsWith('++')) {
    const end = rest.indexOf('++', 2);
    if (end <= 2) return false;
    length = end + 2;
    html = '<u>' + md.renderInline(rest.slice(2, end)) + '</u>';
  } else {
    if (!/^\{[a-z]+[:|}]/i.test(rest)) return false;
    let depth = 0;
    for (let i = 0; i < rest.length && rest[i] !== '\n'; i++) {
      if (rest[i] === '\\') {
        i++;
        continue;
      }
      if (rest[i] === '{') depth++;
      if (rest[i] === '}' && --depth === 0) {
        length = i + 1;
        break;
      }
    }
    if (!length) return false;
    const macro = rest.slice(0, length);
    const compiled = inlineMarkdown(macro);
    if (compiled === macro) return false;
    const customColor = macro.match(/^\{color:([a-z]+|#[\da-f]{3,8})\|([\s\S]*)\}$/i);
    html = customColor
      ? wrapper('color', customColor[1])[0] + md.renderInline(customColor[2]) + '</span>'
      : bbHtml(compiled);
  }
  if (!silent) state.push('html_inline', '', 0).content = html;
  state.pos += length;
  return true;
});

// Parse delimiters as block tokens so nested lists, tables and fences keep Markdown semantics.
md.block.ruler.before(
  'fence',
  'carrion_section',
  (state, start, end, silent) => {
    const line = (i: number) => state.src.slice(state.bMarks[i] + state.tShift[i], state.eMarks[i]);
    const match = line(start).match(/^:::(.+?)\s*$/);
    if (!match) return false;
    if (silent) return true;
    const title = match[1].trim(),
      [name, ...args] = title.split(/\s+/);
    const known = !state.env.carrionImport && macroBlockNames.has(name);
    const [open, close] = known ? wrapper(name, args.join(' ')) : wrapper('collapse', title);
    let stop = start + 1,
      depth = 1,
      fence = '';
    for (; stop < end; stop++) {
      const text = line(stop).trim();
      if (fence) {
        if (
          text[0] === fence[0] &&
          text.length >= fence.length &&
          [...text].every((c) => c === fence[0])
        )
          fence = '';
        continue;
      }
      const marker = text.match(/^(`{3,}|~{3,})/);
      if (marker) {
        fence = marker[1];
        continue;
      }
      if (/^:::.+/.test(text)) depth++;
      if (text === ':::' && --depth === 0) break;
    }
    if (known && name === 'font')
      state.push('html_block', '', 0).content = bbHtml(
        markdownToBBSource(
          state.src.slice(state.bMarks[start], state.eMarks[Math.min(end - 1, stop)]),
        ),
      );
    else {
      const opening = state.push('html_block', '', 1);
      opening.content = open;
      opening.map = [start, start + 1];
      const bodyStart = state.tokens.length;
      state.md.block.tokenize(state, start + 1, stop);
      if (known && alignments.has(name)) {
        for (let i = bodyStart; i < state.tokens.length; i++) {
          const token = state.tokens[i];
          if (token.level !== opening.level + 1) continue;
          if (token.type === 'paragraph_open') {
            const previous = state.tokens[i - 1];
            token.meta = {
              alignmentContent: previous.type === 'paragraph_close' ? '<br><br>' : '',
            };
          }
          if (token.type === 'paragraph_close') token.meta = { alignmentContent: '' };
        }
      }
      const closing = state.push('html_block', '', -1);
      closing.content = close;
      if (close && stop < end) closing.map = [stop, stop + 1];
    }
    state.line = Math.min(stop + 1, end);
    return true;
  },
  { alt: ['paragraph', 'blockquote'] },
);

// Markdown collapses blank runs between blocks. Keep the third and later
// newlines without reintroducing literal newlines after emitted break tags.
md.core.ruler.after('inline', 'folio_extra_lines', (state) => {
  if (state.env.carrionImport) return;
  const lines = state.src.split('\n');
  const handled = new Set<number>();
  const output: typeof state.tokens = [];
  for (const token of state.tokens) {
    const start = token.map?.[0];
    if (start !== undefined && !handled.has(start) && token.type !== 'inline') {
      handled.add(start);
      let previous = start - 1;
      while (previous >= 0 && /^[ \t]*(?:>[ \t]*)*$/.test(lines[previous])) previous--;
      const extra = start - Math.max(previous, 0) - 2;
      if (extra > 0) {
        const gap = new state.Token('html_block', '', 0);
        if (token.type === 'paragraph_open') {
          output.push(token);
          gap.content = '<br>'.repeat(extra);
          output.push(gap);
          continue;
        }
        // List items must remain direct children of their list.
        if (token.type !== 'list_item_open') {
          gap.content = '<div style="height:' + extra + 'lh"></div>';
          output.push(gap);
        }
      }
    }
    output.push(token);
  }
  // A paragraph at the end can have intentionally entered trailing lines.
  const tail = state.src.match(/(?:\n[ \t]*)+$/)?.[0];
  const trailing = (tail?.split('\n').length ?? 1) - 3;
  if (trailing > 0 && output.at(-1)?.type === 'paragraph_close') {
    const gap = new state.Token('html_block', '', 0);
    gap.content = '<div style="height:' + trailing + 'lh"></div>';
    output.push(gap);
  }
  state.tokens = output;
});

export function carrionOutput(source: string, mixed: boolean): string {
  return sanitizeCarrionHtml(mixed ? md.render(source) : bbHtml(source));
}

export function carrionMarkdownToHtml(source: string) {
  return sanitizeCarrionHtml(md.render(source, { carrionImport: true }));
}

export function sanitizeCarrionHtml(html: string) {
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: tags,
    ALLOWED_ATTR: attributes,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    FORCE_BODY: true,
  });
}

// Exclude Carrion-native syntax from the Markdown+ error pass while preserving source offsets.
export function carrionDiagnosticSource(source: string) {
  const blank = (value: string) => value.replace(/[^\n]/g, ' ');
  return source
    .replace(/<(style|pre|code)\b[^>]*>[\s\S]*?<\/\1>/gi, blank)
    .replace(/\{(?:color:[a-z]+|\/color)\}/gi, blank)
    .replace(/^([ \t]*:::)([^\n]+)$/gm, (line, lead: string, body: string) => {
      // A native titled section has the same nesting rules as a Folio formatting block.
      if (macroBlockNames.has(body.trim().split(/\s+/)[0])) return line;
      return lead + 'b' + ' '.repeat(body.length - 1);
    });
}

// Hosting services listed at https://carrion.chat/reference/#whitelisted-image-hosts.
const imageHosts = [
  'imgur.com',
  'catbox.moe',
  'postimg.cc',
  'postimg.org',
  'postimages.org',
  'imgbb.com',
  'ibb.co',
  'gyazo.com',
  'imgchest.com',
  'reddit.com',
  'redd.it',
  'redditmedia.com',
  'f-list.net',
  'filegarden.com',
  'toyhou.se',
  'lensdump.com',
  'ldstatic.com',
  'discord.com',
  'discordapp.com',
  'discordapp.net',
  'bsky.app',
  'bsky.social',
  'twitter.com',
  'x.com',
  'twimg.com',
  'tumblr.com',
  'e621.net',
  'rule34.xxx',
];

export function carrionWarnings(source: string, mixed: boolean, html = false): Diagnostic[] {
  const issues: Diagnostic[] = [];
  const markdown = mixed && !html;
  const blank = (value: string) => value.replace(/[^\n]/g, ' ');
  const withoutExamples = markdown
    ? source.replace(/^ {0,3}(~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1~*[ \t]*$|(?![\s\S]))/gm, (value) =>
        value.replace(/[^\n]/g, ' '),
      )
    : source;
  const text = (html ? withoutExamples : warningSource(withoutExamples, mixed)).replace(
    /<!--[\s\S]*?(?:-->|$)|(<(style|script|pre|code)\b[^>]*>)([\s\S]*?)(<\/\2>)/gi,
    (
      match,
      start: string | undefined,
      _tag: string | undefined,
      body: string | undefined,
      end: string | undefined,
    ) => (start ? start + blank(body ?? '') + end : blank(match)),
  );
  const add = (start: number, token: string, message: string) =>
    issues.push({
      start,
      end: start + token.length,
      line: source.slice(0, start).split('\n').length,
      severity: 'warning',
      message: 'Carrion: ' + message,
    });
  const checkHost = (url: string, start: number, token: string) => {
    const absolute = safeUrl(url.trim().startsWith('//') ? 'https:' + url.trim() : url.trim());
    if (!absolute) return;
    const host = new URL(absolute).hostname.toLowerCase().replace(/\.$/, '');
    if (!imageHosts.some((domain) => host === domain || host.endsWith('.' + domain)))
      add(start, token, 'Image host ' + host + ' is not on Carrion’s supported image-host list.');
  };
  if (markdown && text.includes('![')) {
    const env = {};
    md.parse(text, env);
    for (const m of text.matchAll(/(?:^|[^\\])(?:\\\\)*(!\[)/g)) {
      const start = m.index + m[0].length - 2;
      const line = text.slice(start).split('\n', 1)[0];
      const image = md.parseInline(line, env)[0]?.children?.[0];
      const url = image?.type === 'image' ? image.attrGet('src') : null;
      if (typeof url === 'string') checkHost(url, start, m[1]);
    }
  }
  if (markdown) {
    for (const m of text.matchAll(/\{(?:img|image):\s*(https?:\/\/[^|}\r\n]+)\}/gi))
      checkHost(m[1], m.index, m[0]);
  } else if (!html) {
    for (const m of text.matchAll(
      /\[img(?:=(https?:\/\/[^\]\r\n]+)\]|]\s*(https?:\/\/[^\s[]+)\s*\[\/img])/gi,
    ))
      checkHost(m[1] || m[2], m.index, m[0]);
  }
  if (mixed || html)
    for (const m of text.matchAll(/<([a-z][\w-]*)(?=[\s/>])((?:[^>"']|"[^"]*"|'[^']*')*)>/gi)) {
      if (!tags.includes(m[1].toLowerCase())) {
        add(m.index, m[0], '<' + m[1] + '> is removed on save.');
        continue;
      }
      for (const a of m[2].matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
        if (m[1].toLowerCase() === 'img' && a[1].toLowerCase() === 'src') {
          const url = (a[2] ?? a[3] ?? a[4] ?? '').replace(
            /&[#a-z0-9]+;/gi,
            (ref) => decodeCharacterReference(ref) ?? ref,
          );
          checkHost(url, m.index, m[0]);
        }
        if (!attributes.includes(a[1].toLowerCase()))
          add(
            m.index + 1 + m[1].length + a.index,
            a[1],
            a[1] + ' is removed from <' + m[1] + '> on save.',
          );
      }
    }
  if (markdown) {
    const lower = text.toLowerCase();
    // In Markdown+ a bracket label can be a link. Only flag explicit BBCode pairs here.
    for (const m of text.matchAll(/(?<!\\)\[([a-z][\w-]*)(?:=[^\]\n]+)?\](?!\()/gi)) {
      if (
        allowedTags.has(m[1].toLowerCase()) &&
        lower.includes('[/' + m[1].toLowerCase() + ']', m.index + m[0].length)
      )
        add(
          m.index,
          m[0],
          m[0] +
            ' is literal in Markdown+. Use Markdown or switch to BBCode source for conversion.',
        );
    }
  }
  if (html) return issues;
  const tokens = mixed
    ? /\{(img|image):\s*(\d+)\s*(?=[|}])/gi
    : /\[([a-z][\w-]*)(?:=([^\]\n]+))?\]/gi;
  for (const m of text.matchAll(tokens)) {
    const tag = m[1].toLowerCase();
    const id = m[2];
    if (['img', 'image'].includes(tag) && id && /^\d+$/.test(id)) {
      const url = mappedImageUrl(id);
      if (url) checkHost(url, m.index, m[0]);
      else {
        const local = globalThis.FolioLocalImages?.get(id)?.kind === 'file';
        add(
          m.index,
          m[0],
          'Image #' +
            id +
            (local ? ' is mapped to a local file.' : ' has no HTTPS image mapping.') +
            ' Map an HTTPS image URL to export it. Only its label is exported for now.',
        );
      }
    } else if (!mixed && !allowedTags.has(tag))
      add(m.index, m[0], m[0] + ' is exported as literal text.');
  }
  return issues;
}
