# Changelog

All notable changes to this project will be documented in this file.

## [0.3.1] - 2026-12-19

### Fixed

- **A note in a workspace folder without a graph now resolves through a folder that has one.** Adding the
  notes folder (`../eos_note`) to `nuttxspace.code-workspace` made VS Code report that folder as the
  document's owner, so resolution stopped at a folder with no `.codegraph/` and the 0.2.6 outside-workspace
  fallback never ran. A document opened by its real path had worked only while it was outside every folder.
  `CodePort.workspaceRootsFor()` now orders every eligible root instead of trusting the owning folder
  alone: a graph nested around the document, the owning folder when a graph covers it, a graph found on
  the document's own path (including through symlinks), every graph-bearing workspace folder, then the
  plain folders for path-link bases. Resolution falls through that list until a graph answers, so the
  document's path or its workspace-folder ownership no longer decides whether a jump works; path links
  and the hover use the same root.
- The definition-miss hint checks every candidate root before claiming no index covers the folder.
- `test/activation.test.ts` covers a multi-root window with a graph-less notes folder, fallthrough to a
  second graph, and path links through the graph-bearing root. 122 tests pass.

## [0.3.0] - 2026-12-07

### Added

- **Source files navigate too, behind a switch.** `codeport.source.enabled` extends go-to-definition and
  Find All References to the name under the cursor in C, C++, Rust, Go, Python, TypeScript, Java and the
  rest of CodeGraph's languages. `source/SourceSymbol.ts` extracts the identifier — a tokenizer, not a
  parser, so the graph supplies the meaning exactly as it does for a Markdown mention, and a call-shaped
  mention still carries a `function` kind hint. `CodePort.symbolAtPosition()` dispatches on the document's
  language id; the Markdown path is unchanged.
- **The switch is off by default.** Where a language server already answers, CodePort's candidates would
  join its results in the same Peek list, so the feature is opt-in. Enabling it costs nothing when the
  name is unknown: the graph query is the only work done.
- **A source-file miss is silent.** The status-bar explanation ("no definition found … run codegraph
  index") remains Markdown-only, because in a source file a miss is routine and the language server's
  answer — not a status message from a second engine — is what the user should see.
- `test/source.test.ts` covers the extractor (cursor containment, call shape, qualified names, keywords,
  language normalisation); `test/source-activation.test.ts` runs the bundled extension with the switch on
  against a fixture graph. 119 tests pass.

### Changed

- Hover stays Markdown-only: registering it for source files would put two hovers on every identifier.

## [0.2.7] - 2026-10-28

### Fixed

- **An architecture-specific header now jumps to the one this build selects.** `up_interrupt_context` is a
  static inline in every `arch/*/irq.h`, and a header is never a translation unit — so build membership had
  no answer and fourteen equally-evidenced candidates opened a Peek list, while clangd in the same project
  jumped straight to `arch/arm/include/armv7-m/irq.h`. The compilation database already knows the answer:
  its `-march`/`-mcpu`/`--target` names the architecture directory, and `narrowToBuild()` now treats a
  candidate under that directory the way it treats a compiled unit. Membership still wins when the name is
  defined in a unit; another language is still never dropped; and a database whose flags name no directory
  changes nothing, so notes about a platform the workspace is not configured for keep resolving.
  `CompileCommands.ts` reads both database shapes (`arguments` and `command`) and normalises
  `armv8-a+crc`-style values; the ranking reason reads `build target armv7-m`.

## [0.2.6] - 2026-10-17

### Fixed

- **A note opened by a path outside the workspace now resolves.** The mention's root came from
  `vscode.workspace.getWorkspaceFolder(document.uri)`, so a document opened at a path that no folder owns —
  this repository's `note/` symlink, where VS Code reports nothing for the real path — left the single
  resolver `isAvailable() == false`. The pipeline then skipped the engine entirely: zero candidates, a bare
  "no definition found", and `[no resolver ran]` in the log, although the index held the symbol and
  `codegraph query` answered it. `CodePort.workspaceRootFor()` now falls back to the window's own folders,
  preferring one that has a graph, and traces which root it used. That is a heuristic only in a multi-root
  window; with one folder it is the only answer.
- **The miss is explained instead of silent.** The status-bar hint used to return an empty string when no
  folder owned the document; it now says so ("this file is not inside a workspace folder"), which is the one
  case the fallback cannot help with — a window with no folder open at all.
- **Hover names the defining file relative to the root it actually used.** The provenance path was computed
  against `getWorkspaceFolder()`, which is empty for those same documents, so it rendered as a path from the
  process working directory.
- **Path links keep the workspace's bases in those same notes.** `DocumentLinkProvider` still took its root
  from `getWorkspaceFolder()`, so a *relative* `codeport.codeLink.searchPaths` entry — this workspace's
  `nuttx` — was dropped and the only base left was the note's own directory: `libs/libc/stdio/lib_printf.c:43`
  stayed plain text while the identical mention in a note opened through `note/` linked. It now asks
  `CodePort.workspaceRootFor()` for the same root the resolver uses. Absolute entries and the note's own
  directory were never affected.
- `test/activation.test.ts` gained two end-to-end tests for exactly this: a notes directory reached through a
  `note/` symlink, a document opened by its real path outside the workspace, and (a) a definition that still
  comes back with the workspace's root in the log, (b) a path link that still resolves through a relative
  search path. 101 tests pass.

### Changed

- **The README is task-oriented.** Quick start (install → `codegraph index` → F12), a capability table, one
  worked note, the settings that matter and a troubleshooting table; the ranking signals, the build-narrowing
  rules, the supported-language catalogue and the "how it works" tour stay in `docs/ARCHITECTURE.md`, where
  they already were. The install steps no longer cite a version number, and the requirement to have a folder
  open no longer claims the note must live inside it.

## [0.2.5] - 2026-09-20

### Changed

- **Path links take any file type.** The extension whitelist (`.c`, `.h`, `.cc`, `.cpp`, `.cxx`, `.hpp`,
  `.hh`, `.S`, `.asm`) is gone: a mention qualifies if it carries an extension of any kind, or if it is
  written as a path (`src/Makefile`). Notes can now point at `schema.json`, `diagram.svg`, `README.md`, or an
  extensionless makefile. Nothing else loosened — the link is still created only when `fs.statSync` finds the
  target, so a wrong guess costs a `stat`, never a link to nowhere.
- **A relative path resolves next to the note.** The order for a relative mention is
  `codeport.codeLink.searchPaths` → workspace root → the Markdown file's own directory, first existing file
  winning; the note's directory used to be opt-in and is now unconditional.

### Added

- **`codeport.codeLink.searchPaths`** — extra base directories for relative path links. Each entry is an
  absolute path or a path relative to the workspace root, and entries are tried in order *before* the
  workspace root and the note's own directory. This is how a note reaches a tree outside the workspace, or a
  package inside a monorepo, without spelling out `../../..`.
- `test/activation.test.ts` grew by three tests (any file type plus a missing target, note-relative and
  extensionless path-shaped mentions, configured absolute/workspace-relative search paths); 99 tests pass.

### Removed

- `codeport.codeLink.enabled` and `codeport.codeLink.resolveRelativeToMarkdownFile`. Path links cannot be
  broken by anything but CodePort's own absence (they are a regex plus `fs.statSync`), so one switch said
  "links work" and the other said "look next to the note" — neither was a decision anyone makes twice.
  `codeport.enabled` remains the single master switch, and `codeport.codeLink.searchPaths` the only path-link
  knob. CodePort is pre-1.0, so no migration or deprecation period is owed; an existing `settings.json` entry
  for either key is now an unknown setting.

## [0.2.4] - 2026-09-17

### Changed

- **`codeport.codegraph.path` is deleted.** The extension is useless without CodeGraph, so "the tool is
  installed" is the only fact that matters — and installing it is what puts `codegraph` on `PATH`, which is
  where the SDK is loaded from now. A project-local `node_modules` install still wins over a global one. The
  setting was also the only reason `untrustedWorkspaces` needed a `restrictedConfigurations` entry: a
  repository ships `.vscode/settings.json`, and the setting was an injected `import()` path. With it gone,
  the remaining repository-controlled candidate — the workspace's own `node_modules` — is skipped unless
  `vscode.workspace.isTrusted`, so Restricted Mode still means something. `CODEGRAPH_SDK_PATH` stays as an
  undocumented escape hatch for tests.

### Fixed

- **A global CodeGraph install is found with no setting, nvm included.** The SDK search was a fixed list of
  prefixes, so `npm i -g @colbymchenry/codegraph` under **nvm** — where every Node version has its own
  prefix — was invisible: the resolver silently returned nothing, and because a graph *did* exist on disk
  the miss was reported as a missing index ("run `codegraph index …`") rather than a missing SDK. The search
  now reads `PATH` (resolving the `codegraph` shim to the package it links into, which also covers fnm,
  Volta and any custom prefix), then walks nvm's `versions/node/*` installs newest-first for editors started
  without nvm on `PATH`. A value that points at the CLI shim resolves to the SDK next to it rather than
  importing the shim itself (which *execs* a bundled Node instead of returning the API).
  `test/codegraph.test.ts` grew by five tests covering PATH, bare-name, the trust gate, nvm, and
  newest-version-first discovery.

## [0.2.3] - 2026-09-17

### Changed

- **The build signal now narrows, it no longer merely reorders.** 0.2.2 ranked a
  `compile_commands.json` translation unit first but still returned all twenty same-named definitions, so a
  Ctrl+Click in a note opened a Peek list — and whichever entry was taken became the file clangd then
  preferred for that symbol in source files. With a C/C++ build database that has an answer for the name,
  the answer now *replaces* the list: C-family candidates outside the build are dropped (candidates of
  another language are never dropped, because a C/C++ database cannot speak for them), and among the
  survivors a weak definition loses to a strong one. Verified on this repository's own notes:
  `up_allocate_heap` resolves to exactly one location, the chip override
  (`nuttx/arch/src/common/stm32/stm32_allocateheap_m3m4_v1.c:659`), not the generic `weak_function` default
  and not another chip's file. When the database has no answer for the name nothing is dropped, so notes
  about a board or `sim:nsh` the workspace is not configured for still resolve as before.
- Narrowing runs before the `MAX_CANDIDATES` cap, so a definition that a name-ordered graph query would have
  pushed past the twentieth hit is still found.
- `test/resolution.test.ts` grew from 31 to 36 tests (narrowing, the no-answer fallback, strong-over-weak,
  weak-linkage parsing, and the cap interaction).

### Added

- `src/resolution/WeakLinkage.ts`: detects a weak-linkage marker (`weak_function`, `__attribute__((weak))`,
  `WEAK`) on the definition's own source line, reading only the text in front of the symbol's name. This is
  the tie-break the linker applies between NuttX's generic ARCH default and a chip's override, and the only
  place it exists in a graph built without a preprocessor and without a link step.
- `STRONG_DEFINITION`, the reason a narrowed candidate carries when a weak definition was dropped.

## [0.2.2] - 2026-09-17

### Added

- **The build signal: `compile_commands.json` breaks ties between same-named definitions.** A static
  graph returns one `up_allocate_heap` definition per chip, all with identical evidence, so the order
  between them fell back to `(file_path, start_line)` — which is how a jump lands on another chip's file.
  For C/C++ projects that have a compilation database, a candidate whose file is a translation unit of that
  build now carries one more point (`BUILD_SIGNAL`) and is offered first. It is an optimization, not a
  filter: candidates outside the build keep their mention evidence and stay in the Peek list, no database
  means no signal at all, and non-C/C++ candidates are never reordered by a C/C++ database. New module
  `src/resolution/CompileCommands.ts` (discovery walks up from the Markdown file but never leaves the
  workspace; parsing is cached and invalidated by mtime and size, so `bear -- make` after a platform switch
  is picked up without a reload).

## [0.2.1] - 2026-09-17

### Changed

- Deleted the code the engine replacement left behind in modules that are still live. No behaviour
  change, but a fair amount of surface: `util/path.ts` lost the glob matcher and source-file classifier
  it inherited from the retired indexer and shrank from 113 to 19 lines, and `sha1`, `offsetAt`,
  `isIdentifierChar`, `oneLine`, `sameLanguage`, `SYMBOL_KINDS`, `rangeKey`, `isFenceDelimiter`,
  `fromVsRange`, `toVsPosition`, `loadedSdk` and `sdkUnavailable` went with it.
- Removed the unused `text` parameter from `positionAt`/`rangeFromOffsets`, and the now-unreachable
  `vscode` stub members (`RelativePattern`, `ProgressLocation`, `EventEmitter`, `createFileSystemWatcher`,
  `withProgress`).
- `test/fixtures/mock-lsp-server.mjs` is gone: it existed for the deleted LSP client's framing test and
  nothing referenced it.

### Added

- `noUnusedLocals`, so this class of rot is caught by the build instead of by grepping. The vscode stub
  also gained the `env.clipboard` the `Copy Command` branch calls — it was missing, and the branch was
  only unreachable because the stub's prompt returns `undefined`.

## [0.2.0] - 2026-09-17

### Changed

- **Version 0.2.0 is a breaking change**; no compatibility with 0.1.x is provided.
- **The symbol engine is now CodeGraph, and it is the only one.** The local tree-sitter index
  (`.codeport/index.db`) and the language-server tier (clangd via a hand-written LSP client) are gone —
  roughly 2,900 lines of source and 5.4 MB of WASM assets. CodePort reads a
  [CodeGraph](https://github.com/colbymchenry/codegraph) graph directly, in-process, with no daemon and no
  IPC. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#what-changed).
- **Any language CodeGraph parses now works**, instead of C/C++ only. There is no per-language adapter,
  extractor or project detector to write.
- **Find All References comes from the code graph.** CodeGraph's edges carry the exact line and column of
  each usage, so shift-F12 keeps resolution without a language server.
- **Path/line links are unaffected** and were already independent of the symbol engine; they now have
  tests asserting they survive CodeGraph being absent or unopenable.

### Added

- **`codeport.codegraph.path`** — where CodeGraph is installed (package directory, `npm-sdk.js` entry, or
  the `codegraph` CLI). Empty auto-detects the project's `node_modules` and the usual global prefixes.
  `CODEGRAPH_SDK_PATH` overrides it for scripts and tests.
- A `codegraph/` layer (`sdk.ts`, `CodegraphIndex.ts`) that owns the two conversions that are easy to get
  silently wrong: CodeGraph's 1-based lines, and its project-root-relative file paths.

### Removed

- **Settings**: `codeport.policy`, `codeport.policy.indexAcceptConfidence`, `codeport.index.*`,
  `codeport.languages`, `codeport.clangd.*`. A single engine has no policy to pick, and CodeGraph owns
  index configuration (in the project's `codegraph.json`).
- **The whole `md-code-links` migration.** The `CodePort: Migrate mdCodeLinks Settings` command, the
  `mdCodeLinks.*` reader and the `offerLegacyMigration` activation prompt are gone. CodePort is pre-1.0 and
  has no released settings surface worth preserving; the one legacy key that ever had a destination
  (`mdCodeLinks.enableFunctionJump`) pointed at a capability that no longer has a setting of its own.
- **The numeric confidence score.** `CODEGRAPH_WEIGHTS`, the normalisation and `clamp01` are gone, and the
  hover no longer prints a `0.85`. That number existed to be compared against
  `codeport.policy.indexAcceptConfidence`, which no longer exists, so it gated nothing while reading like a
  probability. `Confidence.ts` is now `Ranking.ts` and produces an integer evidence rank, which is what
  actually orders several same-named symbols. The vestigial "uniqueness" term (a property of the result
  set, not evidence about a candidate) went with it, and contradictions now subtract instead of rejecting —
  `sameLanguageFamily` is false for every language outside its table, so rejecting would have let a
  ```` ```text ```` fence silently drop every candidate.

### Known regressions

- **Preprocessor macros can no longer be jumped to.** CodeGraph has no macro node kind, so a `#define`
  name is not in the graph. The Definition provider's "not found" hint says so.
- **A bare mention with no fence language scores lower** (`0.60`, was `0.70`): the three-level language
  strategy is gone and the fence info string is the only remaining signal. This affects ranking and the
  hover's provenance line, not whether a jump works.
- **Overloads, templates and conditional compilation** are matched by name and import rather than
  semantically. This is the same class of answer the old index gave, not a capability the language-server
  tier used to provide.

### Requirements

- **CodeGraph must be installed and the project indexed** (`npm i -g @colbymchenry/codegraph` then
  `codegraph index`). Without it CodePort still activates and path links still work, but symbol navigation
  reports "no definition found" with a hint.

## [0.1.1] - 2026-09-14

### Fixed

- **`CodePort: Rebuild Index` no longer fails with `Maximum call stack size exceeded`.** The C/C++
  extractor walked the syntax tree recursively; generated or macro-heavy sources with deeply nested
  expressions, initialisers or namespaces overflowed the call stack and aborted the whole rebuild. The
  walk (and the call-callee resolver) now use an explicit stack / bounded loop, so tree depth is no
  longer a limit.
- A single file that fails symbol extraction is now skipped and logged instead of aborting the entire
  index run.
- Command titles no longer render with a doubled prefix (`CodePort: CodePort: …`).

## [0.1.0] - 2026-09-10

CodePort: `md-code-links` re-architected as a Markdown ↔ language-server navigation layer with a local
index. Engineering design in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

### Added

- **Dual-engine resolution.** A `ResolverPipeline` combines a local index and language servers, ranks
  candidates by confidence, and merges them. Policies: `index-first` (default), `lsp-first`, `index-only`,
  `lsp-only`.
- **CodePort Index** — `.codeport/index.db` (built-in `node:sqlite`, WAL) populated by WASM tree-sitter:
  functions, methods, classes/structs/unions, enums and enumerators, typedefs, aliases, variables, fields,
  namespaces, macros and includes. Incremental sync by content hash plus a debounced `FileSystemWatcher`.
  No call graph, by design.
- **`LanguageAdapter` + `ProjectDetector` abstractions** with a full clangd adapter (binary discovery,
  argv, seed files) and a C/C++ detector (`compile_commands.json`, `.clangd`). Adding a language does not
  touch the core.
- **Find All References** for Markdown symbols, resolved through the language server at the real
  definition.
- **Hover** showing the signature plus provenance: which engine answered, at what confidence, and why.
- **Insert Source Link** — rewrites inline code into a link at the definition, e.g.
  `` `nx_start()` `` → `[nx_start()](../sched/init/nx_start.c#L123)`.
- **Three-level language detection**: fence info string → document project → workspace projects; never
  guesses.
- **Explicit no-result reporting**: "no definition found" instead of a wrong jump, with the attempt
  visible in the log.
- Commands: Rebuild Index, Show Index Statistics, Show Log, Migrate mdCodeLinks Settings.
- Settings under `codeport.*` for both engines, the policy and thresholds.
- Non-destructive migration of `mdCodeLinks.*` settings, offered once on activation.
- TypeScript sources bundled with esbuild; 68 unit and integration tests, including an end-to-end test
  that runs the real bundle against a stubbed VS Code API and a real C project.

### Changed

- Renamed from `md-code-links` / *Markdown Code Links* to `codeport` / *CodePort*.
- `extension.js` (monolithic, clangd hard-wired) split into `markdown/`, `core/`, `resolution/` (formerly
  resolver logic inline), `lsp/`, `adapters/`, `project/`, `index/`, `providers/`, `commands/`.
- The LSP client is now generic (any server over stdio) with byte-accurate framing and graceful
  `shutdown`/`exit`.
- Language server and code-link features are independently switchable.
- `mdCodeLinks.enableFunctionJump` → `codeport.definition.enabled`, `mdCodeLinks.prewarmIndex` →
  `codeport.index.prewarm`, `mdCodeLinks.clangdPath` → `codeport.clangd.path`.
- Path/line links are unchanged by default; resolving them relative to the Markdown file is now an opt-in
  setting.
- `codeport.trace` defaults to `messages`; `off` still reports warnings and errors.

### Fixed

- The index is no longer gated on project detection. A workspace with neither `compile_commands.json` nor
  `.clangd` previously never received an index, so every lookup failed — even though the index needs no
  build system at all. The index is workspace-scoped; only the language server requires a detected
  project. `IndexService.startInBackground()` is now idempotent per root, so an on-demand index
  (`codeport.index.prewarm = false`) is populated on first use instead of staying empty.
- LSP framing is byte-accurate, so multi-byte UTF-8 in indexed source cannot desynchronise the stream.
- Graceful `shutdown`/`exit` on dispose (previously every shutdown waited out the kill grace period).
- Only named aggregates and enums with a body become symbols; `struct Node *next;` no longer emits a
  phantom `Node::Node`.
- The Markdown parse cache keys on document version *and* text length, so a reused version counter cannot
  serve a stale parse.
- Hover text inside code spans is no longer escaped with stray backslashes.

## [0.0.2] - 2026-08-29

### Added

- Function-name jump: clangd-powered go-to-definition (F12 / Ctrl+Click) for identifiers inside Markdown
  code blocks and inline code.
- Background index warm-up: `didOpen` a seed file from `compile_commands.json` to wake clangd's background
  indexer.
- Settings: `mdCodeLinks.enableFunctionJump`, `mdCodeLinks.prewarmIndex`, `mdCodeLinks.clangdPath`.

### Changed

- Path/line links now resolve only absolute paths and project-root-relative paths.

## [0.0.1] - 2026-08-29

### Added

- Clickable `path/file.c:line` links in Markdown (Ctrl+Click opens file, `#L` fragment reveals line).
