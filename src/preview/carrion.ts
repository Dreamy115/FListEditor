// A separate document contains profile CSS, IDs, and links within the preview surface.
export function renderCarrion(html: string) {
  const frame = document.createElement('iframe');
  frame.title = 'Carrion profile preview';
  frame.className = 'carrion-profile';
  frame.setAttribute('sandbox', 'allow-same-origin');
  frame.referrerPolicy = 'no-referrer';
  const size = document.getElementById('preview')?.style.fontSize || '16px';
  frame.srcdoc =
    `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https:; style-src 'unsafe-inline' https:; font-src https:; base-uri 'none'; form-action 'none'"><style>
    html { color-scheme: dark; background: #1a1a1a; }
    body { display: flow-root; margin: 0; color: #ddd; font: ${size}/1.6 system-ui,sans-serif; overflow-wrap: anywhere; }
    body > :first-child { margin-top: 0; }
    body > :last-child { margin-bottom: 0; }
    a, summary { color: #60a5fa; }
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
    </style><body>` + html;
  let observer: ResizeObserver | undefined;
  frame.onload = () => {
    observer?.disconnect();
    const body = frame.contentDocument?.body;
    if (!body) return;
    const resize = () => {
      frame.style.height = Math.ceil(body.getBoundingClientRect().height) + 2 + 'px';
    };
    observer = new ResizeObserver(resize);
    observer.observe(body);
    resize();
  };
  frame.cleanup = () => observer?.disconnect();
  return frame;
}
