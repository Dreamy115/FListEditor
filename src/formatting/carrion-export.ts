import { minify, minifyBlock } from 'csso';

export function minifyCarrionCss(html: string) {
  const profile = document.createElement('template');
  profile.innerHTML = html;
  for (const style of profile.content.querySelectorAll('style')) {
    const css = minify(style.textContent ?? '').css;
    if (css) style.textContent = css.replace(/<\/style/gi, '\\3c /style');
    else style.remove();
  }
  for (const element of profile.content.querySelectorAll('[style]')) {
    const css = minifyBlock(element.getAttribute('style') ?? '').css;
    if (css) element.setAttribute('style', css);
    else element.removeAttribute('style');
  }
  return profile.innerHTML.trim();
}
