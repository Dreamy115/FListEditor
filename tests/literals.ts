import { createContext } from './helpers/typescript';
import * as units from './helpers/typescript.ts';
import assert from './helpers/assert';

const context = createContext({ URL });
units.formatting(context);
const compile = (text: string) => context.markdownToBB(text),
  decode = (text: string) => context.bbcodeToMarkdown(text);
for (const [markdown, bbcode] of [
  ['and he was [there]', 'and he was [there]'],
  ['[b]text[/b]', '[b]text[/b]'],
  ['[1] [two words] []', '[1] [two words] []'],
  ['**[there]**', '[b][there][/b]'],
  ['{color:purple|[there]}', '[color=purple][there][/color]'],
  ['`[b]text[/b]`', '[noparse][b]text[/b][/noparse]'],
  ['[Label](https://example.com)', '[url=https://example.com]Label[/url]'],
  ['\\[b]', '[noparse][b][/noparse]'],
] as const) {
  assert.equal(compile(markdown), bbcode, markdown);
  assert.equal(compile(decode(bbcode)), bbcode, 'Round trip: ' + markdown);
}
assert.equal(decode('and he was [there]'), 'and he was [there]');
assert.equal(decode('and he was [noparse][there][/noparse]'), 'and he was `[there]`');
assert.equal(decode('[noparse][b]text[/b][/noparse]'), '`[b]text[/b]`');
for (const text of [
  '[url=https://example.com]Label[/url]',
  '[color=purple]Text[/color]',
  '[img=123]Caption[/img]',
  '[noparse]**bold**[/noparse]',
]) {
  const bb = compile(text);
  assert.equal(compile(decode(bb)), bb, text);
}
assert.equal(compile('{b|Text}'), '[b]Text[/b]');
assert.equal(compile(':::right\nText\n:::'), '[right]Text[/right]');
console.log('Markdown-only formatting, literal brackets and round-trip checks passed');
