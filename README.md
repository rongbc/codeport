# CodePort — Navigate Markdown to Source Code

[简体中文](README.zh-CN.md) · **English**

<img src="media/codeport_logo.png" alt="CodePort" width="96" />

![VS Code](https://img.shields.io/badge/VS%20Code-1.90%2B-blue) ![License](https://img.shields.io/badge/license-MIT-blue) ![Engine](https://img.shields.io/badge/engine-CodeGraph-orange)

Put the cursor on a name written in your Markdown and jump to its source. CodePort brings
go-to-definition, Peek, Find All References and hover to fenced code blocks and inline code, plus
clickable `path/file.c:42` links — backed by a [CodeGraph](https://github.com/colbymchenry/codegraph)
index. One switch (`codeport.source.enabled`) extends the same jumps to source files themselves.

## Quick start

**1. Install the extension.** Package it once, then install what it produced (or pick the same file with
Extensions → `…` → *Install from VSIX…*):

```sh
npm install && npm run package
code --install-extension codeport-*.vsix
```

**2. Index your project once.** CodePort reads a CodeGraph index; it never builds one.

```sh
npm i -g @colbymchenry/codegraph --registry=https://registry.npmjs.org
cd <your-project> && codegraph index
```

> Use the official npm registry. Mirrors such as npmmirror do not carry CodeGraph's platform package,
> and npm reports the unfetchable optional dependency as success — the install looks fine and fails on
> first use.

**3. Jump.** Open a note in that project, put the cursor on a name inside a code block or inline code,
and press **F12** (or **Ctrl+Click**).

## What you can do

| I want to… | Do this |
| --- | --- |
| jump to the definition | **F12** / **Ctrl+Click** on `nx_start()` in code or inline code |
| jump inside a source file | turn on `codeport.source.enabled`, then **F12** on any name in C, C++, Rust, Go, TypeScript, … |
| peek without leaving the note | **Alt+F12** |
| know where the answer came from | hover: signature, `file:line`, and the evidence behind the pick |
| find every use | **Shift+F12** |
| open a mentioned file | **Ctrl+Click** a `src/main.c:42` or `docs/diagram.svg` link |
| link a mention to its definition | right-click inline code → **CodePort: Insert Source Link** |

That last one rewrites `` `nx_start()` `` into `[nx_start()](../sched/init/nx_start.c#L123)`.

### A note, and what happens in it

````markdown
# Scheduler

Call `nx_start()` to initialise the scheduler; it is declared in `include/nx/sched.h:42`.

```c
nxsched_add_readytorun(tcb);
```
````

- `nx_start` and `nxsched_add_readytorun` jump to their definitions.
- `include/nx/sched.h:42` opens that file at line 42.
- Hovering any of them says why that definition was picked.

A name with several definitions opens the usual Peek list. In C/C++ projects that have a
`compile_commands.json`, that list narrows to the one definition the build uses — the translation unit it
compiles, or the architecture directory its `-march`/`-mcpu` names, which is how an arch-specific header
gets a precise jump too.

## Source files (opt-in)

`codeport.source.enabled` extends the same navigation to source files. With it on, **F12**, **Alt+F12**
and **Shift+F12** work on the name under the cursor in C, C++, Rust, Go, Python, TypeScript, Java and
the other languages CodeGraph indexes. Nothing is parsed locally: the identifier is looked up in the
graph, so this is navigation for a tree with no language server — a kernel, a bare build — not a
replacement for clangd where clangd works.

It is off by default and meant as the fallback: turn it on where nothing else navigates — a kernel tree
without `compile_commands.json`. Where a language server does answer, CodePort's candidates would join
its results in the same Peek list, so two engines end up answering the same request. Hover stays
Markdown-only: two hovers on every identifier is noise.

## Path links

Any file type, and a link appears only when the target exists.

```
`/home/me/proj/src/main.c:42`   absolute — opens at line 42
`src/main.c:42`                 relative — search paths, workspace root, then the note's own folder
`docs/diagram.svg`              images, JSON, Markdown — anything
`src/Makefile`                  no extension, still a path
```

Notes that live outside the code tree can add their own bases with `codeport.codeLink.searchPaths`.
Path links never touch the graph, so they work even without CodeGraph.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `codeport.enabled` | `true` | master switch |
| `codeport.definition.enabled` | `true` | go-to-definition in Markdown |
| `codeport.references.enabled` | `true` | Find All References |
| `codeport.hover.enabled` | `true` | hover |
| `codeport.source.enabled` | `false` | go-to-definition and Find All References inside source files; use it only where no other extension jumps there |
| `codeport.codeLink.searchPaths` | `[]` | extra bases for relative path links |
| `codeport.trace` | `messages` | `CodePort: Show Log` verbosity (`off` still shows warnings and errors) |

Where CodeGraph lives is deliberately not a setting: install it and it is found on `PATH`. What goes
into the index — files, languages, ignores — is CodeGraph's own `codegraph.json`.

## Requirements

- VS Code 1.90 or newer.
- CodeGraph installed and the project indexed (`codegraph index`). Without it, path links still work
  but symbol navigation reports "no definition found".
- A CodeGraph index covering a project the window can reach: a workspace folder, or a folder on the
  file's own path. The note itself may live elsewhere — in a workspace folder with no index of its own,
  or opened by a path outside every folder — and still resolves through any indexed folder in the window.

## Commands

`CodePort: Go to Definition` · `CodePort: Peek Definition` · `CodePort: Find All References` ·
`CodePort: Insert Source Link` · `CodePort: Show Log` · `CodePort: Show Index Statistics` ·
`CodePort: Show Index Rebuild Command`

## What it won't do

- **Macros.** `#define` names are not in the graph, so a `SOME_MACRO` mention will not resolve.
- **Prose.** Only fenced code blocks and inline code are scanned; a name in a sentence is left alone.
- **Compiler-grade semantics.** Overloads, templates and `#ifdef` branches are matched by name and
  import, so an ambiguous name can pick the wrong candidate — hover shows the evidence it used.
- **Links inside fenced code.** Markdown does not render them, so Insert Source Link is inline-code only.
- **Type-aware source navigation.** In a source file the mention is the identifier under the cursor, so a
  member access is looked up by its own name, and a name defined in two checkouts opens a Peek list
  instead of guessing which one you meant.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| "no definition found" | `CodePort: Show Log`. Usually the project has no index (`codegraph index`), or the name is a macro |
| "CodeGraph was not found" | `npm i -g @colbymchenry/codegraph` — CodePort loads it from `PATH` |
| wrong definition for an ambiguous name | hover to see the evidence; write the qualified form (`` `nx::start()` ``) |
| F12 does nothing inside a `.c` file | enable `codeport.source.enabled`; with a language server installed, its answer is the one you get by default |
| stale after a refactor | run `codegraph sync` in the project |

## More

- [CodeGraph](https://github.com/colbymchenry/codegraph) — the graph engine CodePort reads
- [Architecture](docs/ARCHITECTURE.md) — how a mention becomes a jump, and the capability boundary
- [Changelog](CHANGELOG.md) · [Issues](https://github.com/rongbc/codeport/issues)

## Development

`npm install` → `npm run check` (typecheck, build, tests) · `npm run package` writes `codeport-*.vsix` ·
F5 launches an Extension Development Host. Design notes: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

MIT — see [LICENSE](LICENSE).
