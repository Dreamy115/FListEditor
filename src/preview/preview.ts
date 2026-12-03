import { switchMode } from '../editor/mode';
import { active } from '../app/active';
import { updateMode } from '../characters/characters';
import { markdownToBB } from '../formatting/markdown';
import {
  carrionDiagnosticSource,
  carrionOutput,
  carrionWarnings,
  sanitizeCarrionHtml,
} from '../formatting/carrion';
import { renderCarrion } from './carrion';
import { setTheme } from './appearance';
import { persist } from '../app/notifications';
import { errorMessage } from '../app/validation';
import { source, $ } from '../app/dom';
import { state } from '../app/state';
import { syncHighlightScroll, updateActiveSyntax, updateLineNumbers } from '../editor/view';
import { getCarrionOutput, getCompiled } from '../editor/editing';
import { locatedWarnings } from '../formatting/warnings';

export function jumpToWarning(problem: FolioDiagnostic) {
  source.focus();
  source.setSelectionRange(problem.start, problem.end);
  const line = $('sourceLineNumbers').children[problem.line - 1];
  if (line)
    source.scrollTop = Math.max(0, (line as HTMLElement).offsetTop - source.clientHeight / 2);
  syncHighlightScroll();
  updateActiveSyntax();
  $('warningDetails').open = false;
}

/** Legacy callers may provide messages; navigable diagnostics also carry ranges. */
export function updateWarnings(problems: (FolioDiagnostic | string)[]) {
  const count = $('warningCount'),
    details = $('warningDetails'),
    list = $('warningList');
  count.textContent = problems.length
    ? '\u26a0 ' + problems.length + ' potential issue' + (problems.length === 1 ? '' : 's')
    : 'No obvious issues';
  count.title = problems.length ? 'Show compiler warnings' : '';
  details.classList.toggle('has-issues', problems.length > 0);
  details.dataset.severity = problems.some(
    (problem) => typeof problem !== 'string' && problem.severity === 'error',
  )
    ? 'error'
    : 'warning';
  list.replaceChildren(
    ...problems.map((problem) => {
      const item = document.createElement('li');
      item.dataset.severity =
        typeof problem === 'string' ? 'warning' : problem.severity || 'warning';
      if (typeof problem === 'string') {
        item.textContent = problem;
        return item;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Line ' + problem.line + ': ' + problem.message;
      button.addEventListener('click', () => jumpToWarning(problem));
      item.appendChild(button);
      return item;
    }),
  );
}

export function refresh() {
  state.diagnosticHover?.hide();
  const carrion = state.data.outputTarget === 'carrion';
  $('outputTarget').value = carrion ? 'carrion' : 'flist';
  const flistWarnings = ($('showFlistWarnings').checked = state.data.showFlistWarnings ?? !carrion);
  const showCarrion = ($('showCarrionWarnings').checked =
    state.data.showCarrionWarnings ?? carrion);
  $('copyCode').textContent = carrion ? 'Copy Carrion HTML' : '▤  Copy BBCode';
  $('downloadCode').textContent = carrion ? '↓ Export Carrion HTML' : '↓ Export .bbcode';
  const html = active().html;
  const bb = getCompiled();
  const problems = html
    ? []
    : locatedWarnings(source.value, state.data.mixed, bb).filter(
        (issue) => flistWarnings || issue.severity !== 'warning',
      );
  if (carrion && state.data.mixed && !html) {
    const normalized = carrionDiagnosticSource(source.value);
    if (normalized !== source.value) {
      const shared = locatedWarnings(normalized, true, markdownToBB(normalized)).filter(
        (issue) => issue.severity !== 'warning',
      );
      const compatibility = problems.filter((issue) => issue.severity === 'warning');
      problems.splice(0, problems.length, ...shared, ...compatibility);
    }
  }
  if (showCarrion) problems.push(...carrionWarnings(source.value, state.data.mixed, html));
  FolioSyntax.highlight($('sourceHighlight'), source.value, state.data.mixed, problems, {
    preferLiterals: state.data.preferLiterals !== false,
    html,
  });
  updateLineNumbers();
  syncHighlightScroll();
  $('previewTitle').textContent = $('profileName').value.trim() || 'Untitled character';
  const preview = $('preview');
  const carrionPreview = carrion || state.data.theme === 'carrion';
  $('previewPage').classList.toggle(
    'carrion-export-preview',
    carrion && state.data.theme !== 'carrion',
  );
  try {
    FolioPreview.update(
      preview,
      preview.closest('.frame')!,
      carrion
        ? getCarrionOutput()
        : state.data.theme === 'carrion'
          ? html
            ? sanitizeCarrionHtml(source.value)
            : carrionOutput(source.value, state.data.mixed)
          : bb,
      carrionPreview ? (code) => renderCarrion(code, state.data.theme === 'carrion') : renderBB,
      (carrionPreview
        ? 'carrion:' + state.data.theme + ':' + state.data.previewFontSize + ':'
        : '') +
        (state.templateSession
          ? state.templateSession.historyId
          : 'character:' + state.data.active),
      globalThis.FolioLocalImages?.revision,
    );
  } catch (e) {
    preview.textContent = 'Preview error: ' + errorMessage(e);
  }
  const text = source.value;
  $('stats').textContent =
    (text.trim() ? text.trim().split(/\s+/).length : 0) +
    ' words · ' +
    text.length.toLocaleString() +
    ' characters';
  updateWarnings(problems);
}

export function bindPreviewEvents() {
  $('outputTarget').addEventListener('change', () => {
    const target = $('outputTarget').value === 'carrion' ? 'carrion' : 'flist';
    if (target === 'flist' && state.data.outputTarget === 'carrion' && active().html)
      switchMode(true);
    state.data.outputTarget = target;
    state.data.theme = state.data.outputTarget === 'carrion' ? 'carrion' : 'flist-blue';
    updateMode();
    setTheme();
  });
  for (const key of ['showFlistWarnings', 'showCarrionWarnings'] as const)
    $(key).addEventListener('change', () => {
      state.data[key] = $(key).checked;
      refresh();
      persist();
    });
  document.addEventListener('folio-images-changed', () => refresh());
}

export function renderBB(input: string) {
  return FolioHorizon.render(input);
}
