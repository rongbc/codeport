/**
 * End-to-end activation test.
 *
 * Runs the **real esbuild bundle** (`dist/extension.js`) against a stubbed VS Code
 * API, a real temporary project and a stand-in CodeGraph SDK. This is the closest
 * thing to launching the extension that works without a display, and it covers the
 * whole chain:
 *
 *   Markdown text -> parser -> CodegraphResolver -> CodeGraph -> provider
 *                 -> vscode.Location
 *
 * The SDK is injected through `CODEGRAPH_SDK_PATH` — the same escape hatch the
 * shipped extension honours when the `PATH` lookup is not enough.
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

const SOURCE = `#include <stdio.h>

static int helper(int a) {
    return a + 1;
}

void nx_start(void) {
    helper(1);
}
`;

const MAIN = `void nx_start(void);

int main(void) {
    nx_start();
    return 0;
}
`;

let workspace: string;
let customRoot: string;
let outsideRoot: string;
let notesRoot: string;
let otherRoot: string;
let handle: ReturnType<typeof installVscodeStub>;
let extension: { activate(context: unknown): unknown; deactivate(): Promise<void> };

before(() => {
  // `npm test` runs the `pretest` build first. Asserting here keeps a bare
  // `node --test` run from failing with a confusing module-not-found error.
  assert.ok(fs.existsSync(BUNDLE), 'run `npm run build` first (npm test does it via pretest)');

  workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'codeport-e2e-'));
  fs.writeFileSync(path.join(workspace, 'a.c'), SOURCE);
  fs.writeFileSync(path.join(workspace, 'main.c'), MAIN);
  fs.mkdirSync(path.join(workspace, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(workspace, 'docs', 'notes.md'), 'Call `nx_start()` to boot.\n');

  // Bases for the path-link tests: one configured relative to the workspace root,
  // one absolute and outside it entirely.
  fs.mkdirSync(path.join(workspace, 'vendor'), { recursive: true });
  fs.writeFileSync(path.join(workspace, 'vendor', 'bundled.min.js'), '// bundled\n');
  customRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'codeport-extra-'));
  fs.writeFileSync(path.join(customRoot, 'outside.log'), 'outside\n');

  // A notes directory reached through a symlink inside the workspace, the way the
  // real vault is: `note/` -> `../eos_note/nuttx`. VS Code reports no workspace
  // folder for the real path, which is the case the fallback root exists for.
  outsideRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'codeport-vault-'));
  fs.writeFileSync(path.join(outsideRoot, 'notes.md'), 'Call `nx_start()` to boot.\n');
  fs.symlinkSync(outsideRoot, path.join(workspace, 'note'));

  // A second workspace folder that holds notes but no graph, the way a multi-root
  // window puts `eos_note` next to `nuttxspace`.
  notesRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'codeport-notes-'));
  fs.writeFileSync(path.join(notesRoot, 'notes.md'), 'Call `nx_start()` to boot.\n');

  // The graph lives *in the workspace*, and `filePath` is relative to it — as the
  // real CodeGraph reports it.
  fakeGraphRoot(
    workspace,
    {
      nodes: [
        node({
          id: 'fn:nx_start',
          kind: 'function',
          name: 'nx_start',
          qualifiedName: 'nx_start',
          language: 'c',
          filePath: 'a.c',
          startLine: 7,
          endLine: 9,
          startColumn: 5,
          endColumn: 1,
          signature: 'void nx_start(void)',
        }),
        node({
          id: 'fn:helper',
          kind: 'function',
          name: 'helper',
          language: 'c',
          filePath: 'a.c',
          startLine: 3,
          endLine: 5,
          startColumn: 11,
          endColumn: 1,
        }),
        node({
          id: 'fn:main',
          kind: 'function',
          name: 'main',
          language: 'c',
          filePath: 'main.c',
          startLine: 3,
          endLine: 6,
          startColumn: 4,
          endColumn: 1,
        }),
      ],
      usages: {
        'fn:nx_start': [
          {
            node: node({ id: 'fn:main', name: 'main', kind: 'function', filePath: 'main.c', startLine: 3, endLine: 6 }),
            edge: {
              source: 'fn:main',
              target: 'fn:nx_start',
              kind: 'calls',
              line: 4,
              column: 4,
              metadata: { refName: 'nx_start', confidence: 0.9, resolvedBy: 'exact-match' },
            },
          },
        ],
      },
    },
    '.'
  );

  // A further graph-bearing folder, so the resolver has to fall through to it
  // when the first graph does not know the name.
  const otherParent = fs.mkdtempSync(path.join(os.tmpdir(), 'codeport-other-'));
  otherRoot = fakeGraphRoot(
    otherParent,
    {
      nodes: [
        node({
          id: 'fn:other_symbol',
          kind: 'function',
          name: 'other_symbol',
          language: 'c',
          filePath: 'other.c',
          startLine: 1,
          endLine: 2,
          startColumn: 4,
          endColumn: 1,
        }),
      ],
    },
    '.'
  );

  process.env.CODEGRAPH_SDK_PATH = FAKE_SDK;
  handle = installVscodeStub({
    workspaceRoots: [workspace, notesRoot, otherRoot],
    extensionPath: ROOT,
    settings: {
      'codeport.trace': 'verbose',
      'codeport.codeLink.searchPaths': ['vendor', customRoot],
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
    fs.rmSync(customRoot, { recursive: true, force: true });
    fs.rmSync(outsideRoot, { recursive: true, force: true });
    fs.rmSync(notesRoot, { recursive: true, force: true });
    fs.rmSync(otherRoot, { recursive: true, force: true });
  }
});

let documentCounter = 0;

/** A Markdown document at `fsPath`; nothing on disk is needed to resolve. */
function documentAt(fsPath: string, text: string): any {
  const lines = text.split('\n');
  return {
    uri: { fsPath, toString: () => `file://${fsPath}` },
    version: 1,
    languageId: 'markdown',
    getText: () => text,
    // The document-link provider works in offsets, so it needs this.
    positionAt: (offset: number) => {
      let remaining = offset;
      for (let line = 0; line < lines.length; line++) {
        const length = lines[line]!.length + 1;
        if (remaining < length) return { line, character: remaining };
        remaining -= length;
      }
      return { line: lines.length - 1, character: 0 };
    },
  };
}

function fakeDocument(text: string): any {
  return documentAt(path.join(workspace, 'docs', `notes-${++documentCounter}.md`), text);
}

/** A source file, which the source-file path (not the Markdown parser) serves. */
function sourceDocument(text: string, languageId = 'c'): any {
  const document = documentAt(
    path.join(workspace, 'src', `source-${++documentCounter}.c`),
    text
  );
  document.languageId = languageId;
  return document;
}

const token = { isCancellationRequested: false };

test('activation registers the Markdown and source providers and commands', () => {
  const languages = [...handle.stub.registeredLanguages];
  assert.equal(languages[0], 'markdown', 'the Markdown providers come first');
  for (const language of ['c', 'cpp', 'rust', 'go', 'python', 'typescript']) {
    assert.ok(languages.includes(language), `${language} source files must be covered`);
  }
  for (const kind of ['definition', 'reference', 'hover', 'documentLink']) {
    assert.ok(handle.providers.has(kind), `${kind} provider must be registered`);
  }
  for (const command of [
    'codeport.goToDefinition',
    'codeport.peekDefinition',
    'codeport.findReferences',
    'codeport.insertSourceLink',
    'codeport.rebuildIndex',
    'codeport.showIndexStats',
    'codeport.showLog',
  ]) {
    assert.ok(handle.stub.registeredCommands.has(command), `${command} must be registered`);
  }
});

test('the resolver is reported as ready in the log', () => {
  const log = handle.stub.logLines.join('\n');
  assert.match(log, /CodeGraph ready for 4 language\(s\)/, `log: ${log}`);
  assert.match(log, /resolver=codegraph/);
});

test('a Markdown symbol resolves to its source definition', async () => {
  const provider = handle.providers.get('definition');
  const document = fakeDocument('Call `nx_start()` to boot.\n');
  // Cursor on the `(` after `nx_start`.
  const result = await provider.provideDefinition(document, { line: 0, character: 15 }, token);

  assert.ok(result, `expected a definition; log: ${handle.stub.logLines.join(' | ')}`);
  assert.equal(result.length, 1);
  const location = result[0];
  assert.equal(location.uri.fsPath, path.join(workspace, 'a.c'));
  // CodeGraph reports `startLine: 7` (1-based); the editor wants 6 (0-based).
  assert.equal(location.range.start.line, 6, 'the 1-based CodeGraph line must be shifted');
  assert.equal(location.range.start.character, 5);
});

test('the pipeline log names the engine that answered', () => {
  const log = handle.stub.logLines.join('\n');
  assert.match(log, /\[pipeline\] resolved "nx_start"/, `log: ${log}`);
  assert.match(log, /codegraph=1/);
});

test('a note opened by its real path outside the workspace still resolves', async () => {
  const provider = handle.providers.get('definition');
  // The note lives inside the workspace only through `note/`, and VS Code reports
  // no workspace folder for the real path it was opened by.
  const document = documentAt(
    path.join(outsideRoot, 'notes.md'),
    'Call `nx_start()` to boot.\n'
  );
  assert.equal(handle.vscode.workspace.getWorkspaceFolder(document.uri), undefined);

  const result = await provider.provideDefinition(document, { line: 0, character: 15 }, token);
  assert.ok(result, `expected a definition; log: ${handle.stub.logLines.join(' | ')}`);
  assert.equal(result[0].uri.fsPath, path.join(workspace, 'a.c'));
  assert.equal(result[0].range.start.line, 6);

  const log = handle.stub.logLines.join('\n');
  assert.match(log, /resolve "nx_start" against /, `log: ${log}`);
  assert.match(log, /codegraph=1/);

  // The hover names the defining file relative to the root it actually used.
  const hover = await handle.providers
    .get('hover')
    .provideHover(document, { line: 0, character: 8 }, token);
  assert.ok(hover);
  assert.match(String(hover.contents.value), /a\.c:7/, `got: ${String(hover.contents.value)}`);
});

test('a note in a workspace folder without a graph resolves through a folder that has one', async () => {
  const provider = handle.providers.get('definition');
  const document = documentAt(path.join(notesRoot, 'notes.md'), 'Call `nx_start()` to boot.\n');
  // VS Code reports the notes folder as the owner; it holds no graph.
  assert.equal(handle.vscode.workspace.getWorkspaceFolder(document.uri)?.uri.fsPath, notesRoot);

  const result = await provider.provideDefinition(document, { line: 0, character: 15 }, token);
  assert.ok(result, `expected a definition; log: ${handle.stub.logLines.join(' | ')}`);
  assert.equal(result[0].uri.fsPath, path.join(workspace, 'a.c'));
  assert.equal(result[0].range.start.line, 6);

  const hover = await handle.providers
    .get('hover')
    .provideHover(document, { line: 0, character: 8 }, token);
  assert.ok(hover);
  assert.match(String(hover.contents.value), /a\.c:7/, `got: ${String(hover.contents.value)}`);
});

test('a note in a graph-less folder falls through to a second graph-bearing folder', async () => {
  const provider = handle.providers.get('definition');
  const document = documentAt(path.join(notesRoot, 'notes.md'), 'Call `other_symbol()`.\n');
  const result = await provider.provideDefinition(document, { line: 0, character: 10 }, token);

  assert.ok(result, `expected a definition; log: ${handle.stub.logLines.join(' | ')}`);
  assert.equal(result[0].uri.fsPath, path.join(otherRoot, 'other.c'));
});

test('path links in a graph-less workspace folder use the graph-bearing root', async () => {
  const document = documentAt(path.join(notesRoot, 'notes.md'), 'See `vendor/bundled.min.js`.\n');
  const links = await handle.providers
    .get('documentLink')
    .provideDocumentLinks(document, token);
  const targets = (links ?? [])
    .filter((link: any) => link.target)
    .map((link: any) => link.target.fsPath);

  assert.ok(
    targets.includes(path.join(workspace, 'vendor', 'bundled.min.js')),
    `the workspace-relative search path must still apply; got ${JSON.stringify(targets)}`
  );
});

test('path links in a note opened outside the workspace keep the workspace bases', async () => {
  // `vendor` is a *relative* `codeport.codeLink.searchPaths` entry, so it can only
  // resolve against a workspace root — the same fallback the resolver uses.
  const document = documentAt(
    path.join(outsideRoot, 'notes.md'),
    'See `vendor/bundled.min.js` next to `outside.log`.\n'
  );
  const links = await handle.providers
    .get('documentLink')
    .provideDocumentLinks(document, token);
  const targets = (links ?? [])
    .filter((link: any) => link.target)
    .map((link: any) => link.target.fsPath);

  assert.ok(
    targets.includes(path.join(workspace, 'vendor', 'bundled.min.js')),
    `the workspace-relative search path must still apply; got ${JSON.stringify(targets)}`
  );
});

test('hover reports the definition site and provenance', async () => {
  const provider = handle.providers.get('hover');
  const document = fakeDocument('Call `nx_start()` to boot.\n');
  const hover = await provider.provideHover(document, { line: 0, character: 8 }, token);

  assert.ok(hover, 'expected hover content');
  const value = String(hover.contents.value);
  assert.match(value, /nx_start/);
  assert.match(value, /a\.c/, `hover must name the defining file; got: ${value}`);
  assert.match(
    value,
    /codegraph · exact name/,
    `hover must state which engine answered and on what evidence; got: ${value}`
  );
});

test('hover falls back to reading the symbol source when there is no signature', async () => {
  const provider = handle.providers.get('hover');
  const document = fakeDocument('Call `helper()` to add one.\n');
  const hover = await provider.provideHover(document, { line: 0, character: 8 }, token);
  assert.ok(hover);
  const value = String(hover.contents.value);
  // `helper` has no signature in the fixture, so CodeGraph's own source read is
  // what fills the code block.
  assert.match(value, /static int helper\(int a\)/, `got: ${value}`);
});

test('find-all-references returns the exact usage site plus the declaration', async () => {
  const provider = handle.providers.get('reference');
  const document = fakeDocument('Call `nx_start()` twice.\n');
  const result = await provider.provideReferences(
    document,
    { line: 0, character: 8 },
    { includeDeclaration: true },
    token
  );

  assert.ok(result, `expected references; log: ${handle.stub.logLines.join(' | ')}`);
  const sites = result.map((location: any) => `${path.basename(location.uri.fsPath)}:${location.range.start.line}`);
  assert.ok(sites.includes('a.c:6'), `the declaration must be included; got ${sites.join(', ')}`);
  // The edge reported the call at main.c line 4 (1-based) -> 3 (0-based).
  assert.ok(sites.includes('main.c:3'), `the call site must be included; got ${sites.join(', ')}`);

  const callSite = result.find((location: any) => path.basename(location.uri.fsPath) === 'main.c');
  assert.equal(callSite.range.start.character, 4);
  // The range covers the referenced name, which the edge carried as `refName`.
  assert.equal(callSite.range.end.character, 4 + 'nx_start'.length);
});

test('source files stay untouched until codeport.source.enabled is on', async () => {
  const provider = handle.providers.get('definition');
  // `nx_start` is indexed, so a hit here would mean the switch is ignored.
  const document = sourceDocument('void boot(void) { nx_start(); }\n');
  assert.equal(
    await provider.provideDefinition(document, { line: 0, character: 20 }, token),
    undefined,
    'the source-file path is opt-in'
  );
});

test('prose and unindexed names yield nothing instead of a wrong guess', async () => {
  const provider = handle.providers.get('definition');
  const prose = fakeDocument('The nx_start function boots the system.\n');
  assert.equal(
    await provider.provideDefinition(prose, { line: 0, character: 10 }, token),
    undefined,
    'plain prose must never resolve'
  );

  const unknown = fakeDocument('Call `definitely_not_a_symbol()` here.\n');
  assert.equal(
    await provider.provideDefinition(unknown, { line: 0, character: 10 }, token),
    undefined,
    'an unknown name must not produce a location'
  );
});

test('path links still work — they never touch the symbol engine', async () => {
  const provider = handle.providers.get('documentLink');
  const document = fakeDocument('See `a.c:7` and `main.c:4` for the boot path.\n');
  const links = await provider.provideDocumentLinks(document, token);

  const targets = (links ?? [])
    .filter((link: any) => link.target)
    .map((link: any) => link.target.fsPath);
  assert.ok(
    targets.includes(path.join(workspace, 'a.c')),
    `path links must keep working without the resolver; got ${JSON.stringify(targets)}`
  );
});

function linkTargets(links: any[] | undefined): string[] {
  return (links ?? []).filter((link: any) => link.target).map((link: any) => link.target.fsPath);
}

async function pathLinkTargets(text: string): Promise<string[]> {
  const provider = handle.providers.get('documentLink');
  return linkTargets(await provider.provideDocumentLinks(fakeDocument(text), token));
}

test('path links take any file type, and still refuse a target that does not exist', async () => {
  fs.writeFileSync(path.join(workspace, 'data.json'), '{}\n');
  fs.writeFileSync(path.join(workspace, 'notes.md'), '# notes\n');

  const targets = await pathLinkTargets('See `data.json:3`, `notes.md` and `archive.tar.gz`.\n');

  assert.ok(targets.includes(path.join(workspace, 'data.json')), `got ${JSON.stringify(targets)}`);
  assert.ok(targets.includes(path.join(workspace, 'notes.md')), `got ${JSON.stringify(targets)}`);
  assert.ok(
    !targets.some((target) => target.endsWith('archive.tar.gz')),
    'a mention of a missing file must not become a link'
  );
});

test('a relative path resolves next to the note by default', async () => {
  fs.writeFileSync(path.join(workspace, 'docs', 'local.cfg'), 'local\n');
  fs.writeFileSync(path.join(workspace, 'docs', 'plain'), 'extensionless\n');

  const targets = await pathLinkTargets('See `local.cfg` and `docs/plain`.\n');

  assert.ok(
    targets.includes(path.join(workspace, 'docs', 'local.cfg')),
    `the note's own directory is a default base; got ${JSON.stringify(targets)}`
  );
  assert.ok(
    targets.includes(path.join(workspace, 'docs', 'plain')),
    `a directory-shaped mention needs no extension; got ${JSON.stringify(targets)}`
  );
});

test('configured search paths are tried, workspace-relative and absolute', async () => {
  const targets = await pathLinkTargets('See `bundled.min.js` and `outside.log`.\n');

  assert.ok(
    targets.includes(path.join(workspace, 'vendor', 'bundled.min.js')),
    `a workspace-relative search path must be honoured; got ${JSON.stringify(targets)}`
  );
  assert.ok(
    targets.includes(path.join(customRoot, 'outside.log')),
    `an absolute search path must be honoured; got ${JSON.stringify(targets)}`
  );
});

test('deactivate shuts everything down cleanly', async () => {
  await extension.deactivate();
  assert.equal(handle.stub.disposed.count > 0, true, 'disposables must be released');
});
