/**
 * Source-file symbol extraction.
 *
 * The extractor is the whole of CodePort's "understanding" of a source file: it
 * takes the identifier under the cursor and hands it to the same resolver a
 * Markdown mention uses. These tests pin the two decisions it makes — which
 * identifier the cursor means, and what shape it reports (`called`, qualified
 * name, kind hint).
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { symbolAtSource } from '../src/source/SourceSymbol.ts';

function at(text: string, line: number, character: number, languageId = 'c') {
  return symbolAtSource(text, { line, character }, languageId);
}

test('takes the identifier the cursor is inside', () => {
  const ref = at('static int ub_setup_ent(struct ub_entity *uent)\n', 0, 15);
  assert.ok(ref);
  assert.equal(ref.name, 'ub_setup_ent');
  assert.equal(ref.raw, 'ub_setup_ent');
  assert.deepEqual(ref.range, {
    start: { line: 0, character: 11 },
    end: { line: 0, character: 23 },
  });
});

test('takes the identifier the cursor just left', () => {
  // Cursor on the `)` of a call, the way a click on the call site often lands.
  const ref = at('    nx_start();\n', 0, 13);
  assert.ok(ref);
  assert.equal(ref.name, 'nx_start');
});

test('marks a call-shaped mention and a macro-shaped one', () => {
  const call = at('ret = ub_setup_ent(uent);\n', 0, 10);
  assert.equal(call?.called, true);
  assert.equal(call?.kindHint, 'function');

  const macro = at('EXPORT_SYMBOL_GPL(ub_setup_ent);\n', 0, 3);
  assert.equal(macro?.name, 'EXPORT_SYMBOL_GPL');
  assert.equal(macro?.called, true);
  assert.equal(macro?.kindHint, 'function');

  const bareMacro = at('#ifdef CONFIG_UB\n', 0, 10);
  assert.equal(bareMacro?.name, 'CONFIG_UB');
  assert.equal(bareMacro?.called, false);
  assert.equal(bareMacro?.kindHint, 'macro');
});

test('splits a qualified C++ name into container and name', () => {
  const ref = at('void ns::Thing::run() {}\n', 0, 17);
  assert.ok(ref);
  assert.equal(ref.name, 'run');
  assert.equal(ref.container, 'ns::Thing');
  assert.equal(ref.raw, 'ns::Thing::run');
});

test('reports the document language, normalised', () => {
  assert.equal(at('int a;\n', 0, 4, 'c')?.language, 'c');
  assert.equal(at('const a = 1;\n', 0, 6, 'typescriptreact')?.language, 'typescript');
  assert.equal(at('int a;\n', 0, 4, 'cuda-cpp')?.language, 'cpp');
});

test('a member access resolves to the member name', () => {
  // Without a type checker the receiver is not a qualifier; CodeGraph is asked
  // for the member name and the ranking decides.
  const ref = at('uent->dev = dev;\n', 0, 8);
  assert.equal(ref?.name, 'dev');
  assert.equal(ref?.container, undefined);
});

test('ignores keywords, whitespace and lines that do not exist', () => {
  assert.equal(at('    return 0;\n', 0, 6), undefined);
  assert.equal(at('    \n', 0, 2), undefined);
  assert.equal(at('int a;\n', 4, 0), undefined);
});

test('reports no enclosing code region and is not an inline span', () => {
  const ref = at('int a;\n', 0, 4);
  assert.ok(ref);
  assert.equal(ref.inline, false);
  assert.deepEqual(ref.codeRange, ref.range);
});
