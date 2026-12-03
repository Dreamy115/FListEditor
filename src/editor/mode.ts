import { carrionOutput } from '../formatting/carrion';
import { importCarrionSource } from '../formatting/carrion-import';
import { source, $ } from '../app/dom';
import { state } from '../app/state';
import { rememberSelection, commitEdit } from './history';
import { convertEntityPreference } from '../formatting/entity-preference';

import { bbcodeToMarkdown } from '../formatting/bbcode';
import { normalizeColorTags } from '../formatting/colors';
import { markdownToBB } from '../formatting/markdown';
import { active } from '../app/active';
import { updateMode } from '../characters/characters';
import { scheduleSave, toast } from '../app/notifications';

export function convertSourceMode(text: string, toMixed: boolean) {
  return toMixed
    ? convertEntityPreference(bbcodeToMarkdown(text, true), state.data.preferLiterals !== false)
    : normalizeColorTags(markdownToBB(text));
}

export function switchMode(toMixed: boolean) {
  const carrion = state.data.outputTarget === 'carrion';
  const record = active();
  const toHtml = carrion && !toMixed;
  if (state.data.mixed === (toMixed || toHtml) && !!record.html === toHtml) return;
  rememberSelection();
  const oldLength = source.value.length;
  const oldStart = source.selectionStart,
    oldEnd = source.selectionEnd;
  const oldScroll = source.scrollTop;
  const converted = record.html
    ? importCarrionSource(source.value, 'html')
    : toHtml
      ? carrionOutput(source.value, state.data.mixed)
      : convertSourceMode(source.value, toMixed);
  record.html = toHtml || undefined;
  state.data.mixed = toMixed || toHtml;
  source.value = converted;
  // Preserve the editing position approximately after a full-source transformation.
  const start = oldLength ? Math.round((oldStart / oldLength) * converted.length) : 0;
  const end = oldLength ? Math.round((oldEnd / oldLength) * converted.length) : 0;
  source.setSelectionRange(start, end);
  source.scrollTop = oldScroll;
  active().content = converted;
  updateMode();
  source.focus();
  commitEdit('action');
  scheduleSave();
  toast(
    toHtml
      ? 'Compiled Markdown+ to HTML'
      : toMixed
        ? 'Converted source to Markdown+'
        : 'Compiled Markdown+ to BBCode',
  );
}

export function bindModeControls() {
  $('mixedMode').addEventListener('click', () => switchMode(true));

  $('bbMode').addEventListener('click', () => switchMode(false));
}
