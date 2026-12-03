// Include ancestry and occurrence so repeated titles retain independent states.
function disclosureStates(body: ParentNode) {
  const paths = new Map<Element, string>();
  const counts = new Map<string, number>();
  return Array.from(body.querySelectorAll('details'), (element) => {
    const parent = element.parentElement?.closest('details');
    const title = element.querySelector(':scope > summary')?.textContent?.trim() ?? '';
    const group = JSON.stringify([parent ? paths.get(parent) : '', title]);
    const occurrence = counts.get(group) ?? 0;
    counts.set(group, occurrence + 1);
    const key = JSON.stringify([group, occurrence]);
    paths.set(element, key);
    return { element, key };
  });
}

function replaceProfile(body: HTMLElement, html: string) {
  const previous = disclosureStates(body);
  const oldStates = new Map(previous.map(({ element, key }) => [key, element.open]));
  const content = body.ownerDocument.createElement('div');
  content.innerHTML = html;

  // Keep loaded images alive across edits. Recreating them temporarily shrinks
  // a long profile and can clamp the preview scroll before they decode again.
  const images = new Map<string, HTMLImageElement[]>();
  for (const image of body.querySelectorAll('img')) {
    if (!image.complete || !image.naturalWidth) continue;
    const matches = images.get(image.outerHTML) ?? [];
    matches.push(image);
    images.set(image.outerHTML, matches);
  }
  for (const image of content.querySelectorAll('img')) {
    const existing = images.get(image.outerHTML)?.shift();
    if (existing) image.replaceWith(existing);
  }

  const next = disclosureStates(content);
  const keys = new Set(next.map(({ key }) => key));
  for (const [index, { element, key }] of next.entries()) {
    const old = previous[index];
    const renamed = old && next.length === previous.length && !keys.has(old.key);
    const open = oldStates.get(key) ?? (renamed ? old.element.open : undefined);
    if (open !== undefined) element.open = open;
  }
  body.replaceChildren(...content.childNodes);
}

// A separate document contains profile CSS, IDs, and links within the preview surface.
export function renderCarrion(html: string) {
  const frame = document.createElement('iframe');
  frame.title = 'Carrion profile preview';
  frame.className = 'carrion-profile';
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.referrerPolicy = 'no-referrer';
  const size = document.getElementById('preview')?.style.fontSize || '16px';
  const carrionStyles = `
    html { color-scheme: dark; background: #1a1a1a; }
    body { color: #ddd; font: ${size}/1.6 system-ui,sans-serif; }
    body > :first-child { margin-top: 0; }
    body > :last-child { margin-bottom: 0; }
    a, summary { color: #60a5fa; }
    h1 { border-bottom: 1px solid #444; }
    img { max-width: 100%; }
    table { border-collapse: collapse; }
    th, td { border: 1px solid #444; padding: .3em .65em; }
    details { background: #252525; border-radius: 4px; margin: .5em 0; padding: .5em; }
    summary { display: list-item; cursor: pointer; font-weight: 600; padding: .125em 0; }
    blockquote, pre { background: #252525; padding: .5em 1em; }
    pre { overflow: auto; }
    blockquote { margin: 1em 0; border-left: 3px solid #60a5fa; font-family: Georgia,serif; font-style: italic; }
    blockquote > :first-child { margin-top: 0; }
    blockquote > :last-child { margin-bottom: 0; }
    hr { margin: 1em 0; border: 0; border-top: 1px solid #444; }
    `;
  const documentShell = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; style-src 'unsafe-inline' https:; font-src https:; base-uri 'none'; form-action 'none'"><style>
    body { display: flow-root; margin: 0; overflow-wrap: anywhere; }
    ${carrionStyles}
    </style><body>`;
  frame.srcdoc = documentShell;
  let latestHtml = html;
  frame.previewDocument = () => documentShell + latestHtml;
  const resize = (body: HTMLElement) => {
    const card = body.querySelector('.fcp > .previewpage');
    const view = body.ownerDocument.defaultView;
    body.ownerDocument.documentElement.style.backgroundColor =
      card && view ? view.getComputedStyle(card).backgroundColor : '';
    frame.style.height = Math.ceil(body.getBoundingClientRect().height) + 'px';
  };
  frame.updatePreview = (nextHtml) => {
    const doc = frame.contentDocument;
    if (!doc || (doc.URL !== 'about:blank' && doc.URL !== 'about:srcdoc')) return false;
    if (nextHtml !== latestHtml) {
      latestHtml = nextHtml;
      if (doc.URL === 'about:srcdoc' && doc.body) {
        const viewport = frame.closest('.frame');
        const top = viewport?.scrollTop ?? 0;
        const left = viewport?.scrollLeft ?? 0;
        replaceProfile(doc.body, latestHtml);
        resize(doc.body);
        if (viewport) {
          viewport.scrollLeft = left;
          viewport.scrollTop = top;
        }
      }
    }
    return true;
  };
  let observer: ResizeObserver | undefined;
  frame.onload = () => {
    observer?.disconnect();
    const doc = frame.contentDocument;
    const body = doc?.URL === 'about:srcdoc' ? doc.body : null;
    if (!body) return;
    body.innerHTML = latestHtml;
    observer = new ResizeObserver(() => resize(body));
    observer.observe(body);
    resize(body);
  };
  frame.cleanup = () => observer?.disconnect();
  return frame;
}
