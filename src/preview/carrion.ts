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
    html{color-scheme:dark}body{display:flow-root;margin:0;color:#e5e5e8;background:#202126;font:${size}/1.55 system-ui,sans-serif;overflow-wrap:anywhere}body>:first-child{margin-top:0}a{color:#a3bdf9}img{max-width:100%}table{border-collapse:collapse}th,td{border:1px solid #52545d;padding:.3em .65em}summary{cursor:pointer}details,blockquote,pre{background:#292a31;padding:.6em 1em}pre{overflow:auto}blockquote{margin-inline:0;border-left:3px solid #818597}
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
