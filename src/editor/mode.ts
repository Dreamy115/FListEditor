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
  if ((!toMixed && state.data.outputTarget === 'carrion') || state.data.mixed === toMixed) return;
  rememberSelection();
  const oldLength = source.value.length;
  const oldStart = source.selectionStart,
    oldEnd = source.selectionEnd;
  const oldScroll = source.scrollTop;
  const converted = convertSourceMode(source.value, toMixed);
  state.data.mixed = toMixed;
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
  toast(toMixed ? 'Converted BBCode to Markdown+' : 'Compiled Markdown+ to BBCode');
}

export function bindModeControls() {
  $('mixedMode').addEventListener('click', () => switchMode(true));

  $('bbMode').addEventListener('click', () => switchMode(false));
}
