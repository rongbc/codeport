/**
 * End-to-end source-file navigation.
 *
 * Same chain as `activation.test.ts`, entered from the other side: a C file
 * instead of a note. The switch is what makes it opt-in, so this file activates
 * the extension with `codeport.source.enabled` on and asserts that a definition
 * request on a real identifier lands on the graph's answer, and that the miss
 * path stays silent (a language server, not CodePort, owns the usual answer).
 */

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { installVscodeStub } from './support/vscode-stub.ts';
import { FAKE_SDK, fakeGraphRoot, node } from './support/env.ts';

const requireCjs = createRequire(import.meta.url);
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BUNDLE = path.join(ROOT, 'dist', 'extension.js');

const ENTITY = 'drivers/ub/ubus/ubus_entity.c';

const ENTITY_SOURCE = `struct ub_entity *ub_alloc_ent(void)
{
	return kzalloc(sizeof(struct ub_entity), GFP_KERNEL);
}

int ub_setup_ent(struct ub_entity *uent)
{
	return 0;
}

static int probe(struct ub_entity *uent)
{
	return ub_setup_ent(uent);
}
`;

let workspace: string;
let handle: ReturnType<typeof installVscodeStub>;
let extension: { activate(context: unknown): unknown; deactivate(): Promise<void> };

before(() => {
  assert.ok(fs.existsSync(BUNDLE), 'run `npm run build` first (npm test does it via pretest)');

  workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'codeport-source-'));
  const filePath = path.join(workspace, ENTITY);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, ENTITY_SOURCE);

  fakeGraphRoot(
    workspace,
    {
      nodes: [
        node({
          id: 'fn:ub_alloc_ent',
          kind: 'function',
          name: 'ub_alloc_ent',
          language: 'c',
          filePath: ENTITY,
          startLine: 1,
          endLine: 4,
          startColumn: 18,
          endColumn: 1,
          signature: 'struct ub_entity *ub_alloc_ent(void)',
        }),
        node({
          id: 'fn:ub_setup_ent',
          kind: 'function',
          name: 'ub_setup_ent',
          language: 'c',
          filePath: ENTITY,
          startLine: 6,
          endLine: 9,
          startColumn: 4,
          endColumn: 1,
          signature: 'int ub_setup_ent(struct ub_entity *uent)',
        }),
      ],
      usages: {
        'fn:ub_setup_ent': [
          {
            node: node({
              id: 'fn:probe',
              name: 'probe',
              kind: 'function',
              language: 'c',
              filePath: ENTITY,
              startLine: 11,
              endLine: 14,
            }),
            edge: {
              source: 'fn:probe',
              target: 'fn:ub_setup_ent',
              kind: 'calls',
              line: 13,
              column: 9,
              metadata: { refName: 'ub_setup_ent', confidence: 0.9, resolvedBy: 'exact-match' },
            },
          },
        ],
      },
    },
    '.'
  );

  process.env.CODEGRAPH_SDK_PATH = FAKE_SDK;
  handle = installVscodeStub({
    workspaceRoot: workspace,
    extensionPath: ROOT,
    settings: {
      'codeport.trace': 'verbose',
      'codeport.source.enabled': true,
    },
  });
  extension = requireCjs(BUNDLE) as typeof extension;
  extension.activate({
    subscriptions: [],
    extensionPath: ROOT,
    extension: { id: 'RongBaichuan.codeport' },
    globalState: { get: () => undefined, update: async () => {} },
  });
});

after(async () => {
  try {
    await extension?.deactivate();
  } finally {
    handle?.restore();
    delete process.env.CODEGRAPH_SDK_PATH;
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});

const token = { isCancellationRequested: false };

/** A source document backed by the text written in `before`. */
function sourceDocument(text: string): any {
  const fsPath = path.join(workspace, ENTITY);
  return {
    uri: { fsPath, toString: () => `file://${fsPath}` },
    version: 1,
    languageId: 'c',
    getText: () => text,
  };
}

/** Position of a character offset, so tests can point at a name by index. */
function positionOf(text: string, offset: number): { line: number; character: number } {
  const before = text.slice(0, offset);
  const line = before.split('\n').length - 1;
  return { line, character: offset - (before.lastIndexOf('\n') + 1) };
}

test('a definition request inside a C file jumps to its definition', async () => {
  const provider = handle.providers.get('definition');
  const document = sourceDocument(ENTITY_SOURCE);
  const position = positionOf(ENTITY_SOURCE, ENTITY_SOURCE.lastIndexOf('ub_setup_ent'));

  const result = await provider.provideDefinition(document, position, token);
  assert.ok(result, `expected a definition; log: ${handle.stub.logLines.join(' | ')}`);
  assert.equal(result.length, 1);
  assert.equal(result[0].uri.fsPath, path.join(workspace, ENTITY));
  // CodeGraph's startLine is 1-based; the editor wants line 5.
  assert.equal(result[0].range.start.line, 5);
});

test('a symbol under a call site is found without a Markdown document', async () => {
  const provider = handle.providers.get('definition');
  // Same text, but the request lands on the call at the end of the file.
  const document = sourceDocument(ENTITY_SOURCE);
  const call = ENTITY_SOURCE.indexOf('ub_setup_ent(uent)');
  const result = await provider.provideDefinition(document, positionOf(ENTITY_SOURCE, call), token);

  assert.ok(result, `expected a definition; log: ${handle.stub.logLines.join(' | ')}`);
  assert.equal(result[0].range.start.line, 5);
  assert.match(handle.stub.logLines.join('\n'), /codegraph=1/);
});

test('Find All References works from a source file too', async () => {
  const provider = handle.providers.get('reference');
  const document = sourceDocument(ENTITY_SOURCE);
  const call = ENTITY_SOURCE.indexOf('ub_setup_ent(uent)');
  const result = await provider.provideReferences(
    document,
    positionOf(ENTITY_SOURCE, call),
    { includeDeclaration: true },
    token
  );

  assert.ok(result, `expected references; log: ${handle.stub.logLines.join(' | ')}`);
  const lines = result.map((location: any) => location.range.start.line).sort((a: number, b: number) => a - b);
  // The declaration (line 5, 0-based) and the call edge's site (line 12).
  assert.deepEqual(lines, [5, 12]);
});

test('a miss in a source file stays silent instead of explaining itself', async () => {
  const provider = handle.providers.get('definition');
  const document = sourceDocument('int probe(void) { return definitely_not_a_symbol(); }\n');
  const before = handle.stub.statusMessages.length;

  const result = await provider.provideDefinition(document, { line: 0, character: 30 }, token);
  assert.equal(result, undefined);
  assert.equal(
    handle.stub.statusMessages.length,
    before,
    'a source-file miss must not push a status-bar message'
  );
});
