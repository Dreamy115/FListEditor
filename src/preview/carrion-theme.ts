import { flistColors } from '../formatting/carrion';

const scope = '.fcp';
const sheets = ['folioBaseStyles', 'folioHorizonStyles', 'folioFlistStyles', 'folioPreviewCss'];
// Keep Folio's standalone artwork offline and use the original CDN for Carrion.
const flistArtwork = {
  toplight: 'toplight.png',
  'chevron-closed': 'icons/chevron-expand.png',
  'chevron-open': 'icons/chevron.png',
  'link-sprite': 'common_icons2.png',
};

const cssColor = document.createElement('span').style;
const palette = new Map(
  Object.entries(flistColors).map(([name, value]) => {
    cssColor.color = value;
    return [cssColor.color, name];
  }),
);

function splitCssList(css: string, separator: ',' | ';') {
  const parts: string[] = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let i = 0; i < css.length; i++) {
    const char = css[i];
    if (char === '\\') {
      i++;
    } else if (quote) {
      if (char === quote) quote = '';
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '(' || char === '[' || char === '{') {
      depth++;
    } else if (char === ')' || char === ']' || char === '}') {
      depth--;
    } else if (char === separator && !depth) {
      parts.push(css.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(css.slice(start).trim());
  return parts;
}

type ExportRule = { selector: string; declarations: string };

function canMatch(profile: DocumentFragment, selector: string) {
  // Probe markup without requiring an active pointer, focus or disclosure state.
  // Leave unsupported selectors alone so the export browser can evaluate them.
  const probe = selector
    .replace(
      /:not\(\[open\]\)|\[open\]|:(?:hover|focus(?:-visible|-within)?|active|visited|target)\b/g,
      ':is(*)',
    )
    .replace(/::?before\b|::?after\b|::marker\b/g, '');
  try {
    return !!profile.querySelector(probe);
  } catch {
    return true;
  }
}

function scopeRules(
  rules: CSSRuleList,
  theme: string,
  custom: boolean,
  profile: DocumentFragment,
): string {
  let css = '';
  let previous: ExportRule | undefined;
  const flush = () => {
    if (previous) css += previous.selector + '{' + previous.declarations.replace(/;$/, '') + '}';
    previous = undefined;
  };
  const emit = (selector: string, declarations: string) => {
    if (!selector || !declarations) return;
    if (previous?.selector === selector) {
      // CSSOM serializes declarations with a trailing semicolon.
      previous.declarations += declarations;
    } else if (previous?.declarations === declarations) {
      previous.selector += ',' + selector;
    } else {
      flush();
      previous = { selector, declarations };
    }
  };

  for (const rule of rules) {
    if (rule.type === CSSRule.MEDIA_RULE || rule.type === CSSRule.SUPPORTS_RULE) {
      const group = rule as CSSConditionRule;
      const body = scopeRules(group.cssRules, theme, custom, profile);
      if (body) {
        flush();
        const kind = rule.type === CSSRule.MEDIA_RULE ? 'media' : 'supports';
        css += '@' + kind + ' ' + group.conditionText + '{' + body + '}';
      }
      continue;
    }
    if (rule.type !== CSSRule.STYLE_RULE) continue;
    const style = rule as CSSStyleRule;
    const selector = style.selectorText;
    if (selector === ':root' || selector === ':root[data-flist-scheme="' + theme + '"]') {
      const colors = Array.from(style.style)
        .filter((name) => name.startsWith('--flist-') && !name.startsWith('--flist-art-'))
        .map((name) => name + ':' + style.style.getPropertyValue(name) + ';')
        .join('');
      emit(scope, colors);
      continue;
    }
    if (!custom && style.style.cssText.includes('data:image/svg+xml')) {
      // Native disclosures supply their own markers.
      continue;
    }
    const native = selector
      .replace(/:not\(\.collapsed\)/g, '[open]')
      .replace(/\.collapsed\b/g, ':not([open])')
      .replace(/\.bbcode-collapse-header-down\b/g, '.bbcode-collapse-header')
      .replace(/\.bbcode-collapse-header-up\b/g, '.bbcode-collapse-header');
    const scoped = splitCssList(native, ',')
      .filter((part) => custom || /\.(?:previewpage|description|bbcode)\b/.test(part))
      .map((part) => scope + ' ' + part)
      .filter((part) => (theme === 'custom-css' && custom) || canMatch(profile, part))
      .join(',');
    const declarations =
      theme === 'folio-classified' && custom
        ? style.style.cssText.replace(
            /background-image:\s*url\("data:image\/svg\+xml,[^"]*"\);\s*/gi,
            '',
          )
        : style.style.cssText;
    const compact = splitCssList(declarations, ';')
      .filter(Boolean)
      .map((declaration) => declaration.replace(/^([\w-]+): +(?=\S)/, '$1:') + ';')
      .join('');
    emit(scoped, compact);
  }
  flush();
  return css;
}

// Alignment-only divs change text alignment without interrupting a paragraph run.
function markAlignedParagraphGaps(container: ParentNode) {
  let previous: Element | undefined;
  function visit(parent: ParentNode) {
    for (const node of parent.childNodes) {
      if (node.nodeType !== Node.ELEMENT_NODE) {
        if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) previous = undefined;
        continue;
      }
      const element = node as HTMLElement;
      if (
        element.tagName === 'DIV' &&
        /^\s*text-align:\s*(left|right|center|justify);?\s*$/i.test(
          element.getAttribute('style') ?? '',
        )
      ) {
        visit(element);
      } else if (element.tagName === 'P') {
        if (previous && previous.parentNode !== element.parentNode)
          element.classList.add('folio-aligned-paragraph-gap');
        previous = element;
      } else {
        previous = undefined;
        if (element.childElementCount) markAlignedParagraphGaps(element);
      }
    }
  }
  visit(container);
}

// Use the same scoped fragment in the preview, clipboard and profile download.
export function themeCarrionProfile(html: string, theme: string, size: string) {
  if (theme === 'carrion') return html.trim();
  const content = document.createElement('template');
  content.innerHTML = html.trim();
  markAlignedParagraphGaps(content.content);
  const quotes = content.content.querySelectorAll<HTMLQuoteElement>('blockquote');
  const flist = theme.startsWith('flist-');
  if (quotes.length) {
    for (const quote of quotes) {
      // Carry the outer spacing on the quote itself so it survives surrounding
      // site styles and works beside any kind of profile block.
      if (
        !quote.style.marginTop &&
        !quote.style.marginBlockStart &&
        (flist || theme.startsWith('horizon-'))
      )
        quote.style.marginTop = '1.5em';
      if (flist && !quote.style.marginBottom && !quote.style.marginBlockEnd)
        quote.style.marginBottom = '1.5em';
      if (quote.firstElementChild?.classList.contains('quoteHeader')) continue;
      const title = document.createElement('div');
      title.className = 'quoteHeader';
      title.textContent = 'Quote:';
      quote.prepend(title);
    }
  }
  for (const details of content.content.querySelectorAll('details')) {
    details.classList.add('bbcode-collapse');
    const summary = details.querySelector(':scope > summary');
    if (summary) {
      summary.classList.add('bbcode-collapse-header');
      if (!flist && !summary.querySelector(':scope > .fas')) {
        const marker = document.createElement('span');
        marker.className = 'fas';
        marker.setAttribute('aria-hidden', 'true');
        summary.prepend(marker);
      }
    }
    const body = document.createElement('div');
    body.className = 'bbcode-collapse-body';
    const card = document.createElement('div');
    card.className = 'card-body';
    for (const child of [...details.childNodes]) if (child !== summary) card.append(child);
    body.append(card);
    details.append(body);
  }
  for (const el of content.content.querySelectorAll<HTMLElement>('[style]')) {
    const color = palette.get(el.style.color);
    if (color) {
      el.classList.add(color + 'Text');
      el.style.removeProperty('color');
      if (!el.style.length) el.removeAttribute('style');
    }
    if (['left', 'center', 'right', 'justify'].includes(el.style.textAlign))
      el.classList.add(el.style.textAlign + 'Text');
    if (el.style.marginLeft === '2em') el.classList.add('indentText');
  }
  for (const img of content.content.querySelectorAll('img')) {
    const src = img.getAttribute('src') ?? '';
    if (src.startsWith('https://static.f-list.net/images/eicon/'))
      img.classList.add('character-avatar', 'eicon');
    else if (src.startsWith('https://static.f-list.net/images/avatar/'))
      img.classList.add('character-avatar', 'icon');
    else img.classList.add('inline-image');
  }

  const themeClass = theme === 'default' ? '' : ' ' + theme.replace(/[^a-z0-9-]/gi, '');
  const profile = document.createElement('template');
  profile.innerHTML =
    '<div class="fcp"><div class="previewpage' +
    themeClass +
    '"><div class="description"><div class="bbcode"></div></div></div></div>';
  profile.content.querySelector('.bbcode')!.append(content.content);

  const fontSize = size === 'site' ? (theme.startsWith('flist-') ? '12' : '16') : size;
  const css = sheets
    .map((id) => {
      if (id === 'folioFlistStyles' && !theme.startsWith('flist-')) return '';
      const owner = document.getElementById(id) as HTMLStyleElement | HTMLLinkElement | null;
      return owner?.sheet
        ? scopeRules(owner.sheet.cssRules, theme, id === 'folioPreviewCss', profile.content)
        : '';
    })
    .join('');
  const artwork = Object.entries(flistArtwork)
    .map(
      ([name, path]) =>
        '--flist-art-' + name + ':url("https://static.f-list.net/images/' + path + '");',
    )
    .join('');
  const stamp =
    theme === 'folio-classified'
      ? scope +
        ' .previewpage.folio-classified{position:relative}' +
        scope +
        ' .previewpage.folio-classified::before{content:"CLASSIFIED";position:absolute;top:17px;left:26px;padding:3px 12px;border:2px solid #88372f;border-radius:4px;color:#88372f;font:bold 20px/1.35 Courier New,monospace;letter-spacing:.12em;transform:rotate(-3deg)}'
      : '';
  // The BBCode renderer puts quoted text directly inside the panel. Markdown
  // wraps it in paragraphs, whose outside margins otherwise inflate the inset.
  const quoteSpacing = quotes.length
    ? scope +
      ' :where(.previewpage) blockquote{font-family:inherit}' +
      scope +
      ' blockquote>.quoteHeader+p{margin-top:0}' +
      scope +
      ' blockquote>p:last-child{margin-bottom:0}'
    : '';
  const defaults =
    scope +
    '{' +
    artwork +
    '}' +
    stamp +
    scope +
    '{box-sizing:border-box;line-height:1.5;overflow-wrap:anywhere;}' +
    scope +
    ' .previewpage{box-sizing:border-box;min-height:0;--horizon-rem:' +
    fontSize +
    'px;}' +
    scope +
    ' .description{font-size:' +
    fontSize +
    'px;min-height:0;white-space:normal;}' +
    scope +
    ' .description .bbcode{white-space:normal;}' +
    scope +
    ' .previewpage .description details.bbcode-collapse{display:block;white-space:normal;}' +
    scope +
    ' img{max-width:100%;}';
  // The host site adds a bottom border to h1. Let selected theme rules and
  // authored inline styles override this baseline when they specify a border.
  // The host gives native disclosure elements their own borders and padding.
  // Clear that baseline before applying the selected theme’s panel and header.
  const disclosureReset = profile.content.querySelector('details')
    ? scope +
      ' .previewpage :where(details.bbcode-collapse,summary.bbcode-collapse-header){' +
      'margin:0;padding:0;border:0;background:none;box-shadow:none}' +
      scope +
      ' .previewpage :where(summary.bbcode-collapse-header){display:block;cursor:pointer;list-style:none;font-weight:inherit}' +
      scope +
      ' summary.bbcode-collapse-header:where(:not([hidden]))>.fas{display:inline-block}' +
      (!flist && !theme.startsWith('folio-')
        ? scope +
          ' .bbcode-collapse-header>.fas{box-sizing:border-box;width:.6em;height:.6em;' +
          'margin:0 .65em .18em .1em;border:solid currentColor;border-width:0 2px 2px 0;transform:rotate(45deg)}' +
          scope +
          ' details[open]>.bbcode-collapse-header>.fas{transform:rotate(225deg)}'
        : '')
    : '';
  // The source has a single blank line between paragraphs. Use one line
  // of separation instead of browser paragraph margins around every block.
  const paragraphSpacing = profile.content.querySelector('p')
    ? scope +
      ' .bbcode :where(p){margin-block:0}' +
      scope +
      ' .bbcode :where(p+p,p.folio-aligned-paragraph-gap){margin-block-start:1lh}'
    : '';
  // The host can set its own item margins and typography. Keep the list
  // geometry of the themed preview while letting custom theme rules override it.
  const listScope = scope + ' .previewpage .description .bbcode ';
  const listSpacing = profile.content.querySelector('ul,ol')
    ? listScope +
      ':where(ul,ol){margin:0;padding:0;padding-inline-start:40px;list-style-position:outside}' +
      listScope +
      ':where(li){display:list-item;margin:0;padding:0;font-size:inherit;line-height:inherit}' +
      listScope +
      ':where(ol){list-style-type:decimal}' +
      listScope +
      ':where(ul){list-style-type:disc}' +
      listScope +
      ':where(ul ul){list-style-type:circle}' +
      listScope +
      ':where(ul ul ul){list-style-type:square}'
    : '';
  const headingReset = profile.content.querySelector('h1')
    ? scope + ' .previewpage h1{border-bottom:0}'
    : '';
  return (
    '<style>' +
    (
      headingReset +
      disclosureReset +
      paragraphSpacing +
      listSpacing +
      css +
      defaults +
      quoteSpacing
    ).replace(/<\/style/gi, '\\3c /style') +
    '</style>\n' +
    profile.innerHTML
  );
}
