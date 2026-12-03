import type { TestControl, TestHandler } from './helpers/types';
import { createContext } from './helpers/typescript';
import * as units from './helpers/typescript.ts';
import assert from './helpers/assert';

function setup({ content = 'Original', mixed = true, template = false } = {}) {
  const handlers: Record<string, TestHandler> = {},
    elements = new Map<string, TestControl>(),
    messages: string[] = [],
    saved: import('../src/app/types').ProfileRecord[] = [];
  const record: import('../src/app/types').ProfileRecord = {
    id: 'one',
    name: 'Original name',
    content,
  };
  const source = { value: content },
    data = { active: 'one', mixed };
  let confirmation!: () => void;
  const $ = (id: string) => {
    if (!elements.has(id))
      elements.set(id, {
        addEventListener: (type: string, fn: TestHandler) => (handlers[id + ':' + type] = fn),
      });
    return elements.get(id)!;
  };
  const context = createContext({
    $,
    source,
    data,
    templateSession: template ? record : null,
    active: () => record,
    rememberSelection() {},
    uniqueCharacterName: (name: string) => name,
    renderDrafts() {},
    updateMode() {
      record.mixed = data.mixed;
      saved.push({ ...record });
    },
    syncFromEditor() {
      record.content = source.value;
    },
    commitEdit() {},
    toast: (message: string) => messages.push(message),
    requestConfirmation: (_message: string, fn: () => void) => {
      confirmation = fn;
    },
  });
  units.load(context, 'app/backups', {
    effects: ["$('importBtn')", "$('fileImport')", 'async function importFile'],
  });
  return {
    record,
    source,
    data,
    messages,
    saved,
    confirm: () => confirmation(),
    import: async (name: string, text: string) => {
      const target = { files: [{ name, size: 100, text: async () => text }], value: name };
      await handlers['fileImport:change']({ target });
      assert.equal(target.value, '');
    },
  };
}
(async () => {
  for (const template of [false, true]) {
    const test = setup({ template });
    await test.import(
      'restored.folio.json',
      JSON.stringify({ name: 'Restored', content: 'Imported', mixed: false }),
    );
    assert.equal(test.source.value, 'Original');
    assert.equal(test.record.name, 'Original name');
    assert.equal(test.data.mixed, true);
    assert.equal(test.saved.length, 0);
    // Dismissing confirmation leaves this untouched state intact.
    test.confirm();
    assert.equal(test.record.name, 'Restored');
    assert.equal(test.source.value, 'Imported');
    assert.equal(test.record.content, 'Imported');
    assert.equal(test.record.mixed, false);
    assert.equal(test.saved.at(-1)!.content, 'Imported');
  }
  for (const [filename, initial, expected] of [
    ['source.MD', false, true],
    ['source.BBCODE', true, false],
    ['source.txt', false, false],
    ['source.txt', true, true],
  ] as const) {
    const test = setup({ content: '', mixed: initial });
    await test.import(filename, 'New source');
    assert.equal(test.source.value, 'New source');
    assert.equal(test.record.content, 'New source');
    assert.equal(test.data.mixed, expected);
    assert.equal(test.record.mixed, expected);
  }
  const invalid = setup();
  await invalid.import('invalid.json', 'null');
  assert.equal(invalid.source.value, 'Original');
  assert.equal(invalid.saved.length, 0);
  assert.equal(invalid.messages.at(-1), 'Not a valid Folio backup');
  console.log('Profile import replacement, confirmation, template and source mode checks passed');
})().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
