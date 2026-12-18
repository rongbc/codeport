/**
 * `CodePort` — the facade the VS Code layer talks to.
 *
 * Owns the CodeGraph index service, the resolver pipeline and the Markdown parse
 * cache, and rebuilds the engines whenever the configuration changes.
 *
 * The dependency direction is one-way and deliberate:
 *
 *   providers -> CodePort -> pipeline -> CodegraphResolver -> CodeGraph
 *
 * Nothing below `CodePort` imports `vscode`, which is what keeps the interesting
 * parts unit-testable. Note where the project root comes from: CodePort used to
 * run a project detector to decide which language server to start. CodeGraph owns
 * that question now — it finds its own graph by walking up from a file — so the
 * only thing left to look up is which folder holds a graph the document can use;
 * see {@link CodePort.workspaceRootsFor}.
 */

import * as vscode from 'vscode';
import fs from 'node:fs';
import path from 'node:path';
import { CodegraphIndexService, type CodegraphIndex } from '../codegraph/CodegraphIndex.ts';
import { findGraphRoot, type CodegraphStats } from '../codegraph/sdk.ts';
import { CodegraphResolver } from '../resolution/CodegraphResolver.ts';
import { ResolverPipeline } from '../resolution/ResolverPipeline.ts';
import { MarkdownParserCache, symbolAt, type ParsedMarkdown } from '../markdown/MarkdownParser.ts';
import { symbolAtSource } from '../source/SourceSymbol.ts';
import { readConfig, type CodePortConfig } from '../config.ts';
import { Logger } from '../logger.ts';
import { CONFIG_SECTION } from '../constants.ts';
import type { ResolveContext, ResolutionOutcome } from '../resolution/Resolver.ts';
import type { Location, SymbolReference } from '../types.ts';
import { pathToUri, tryUriToPath } from '../util/uri.ts';
import { fromVsPosition } from '../vscode/convert.ts';

/** A CodeGraph index found for a workspace, with its statistics. */
export interface GraphSummary extends CodegraphStats {
  readonly root: string;
}

/** How many resolved definitions `Find All References` expands. */
const MAX_REFERENCE_TARGETS = 5;

export class CodePort {
  readonly logger: Logger;

  private readonly context: vscode.ExtensionContext;
  private readonly parserCache = new MarkdownParserCache();
  private readonly disposables: vscode.Disposable[] = [];

  private graphs: CodegraphIndexService;
  private pipeline: ResolverPipeline;
  private configCache: CodePortConfig | undefined;

  constructor(context: vscode.ExtensionContext) {
    this.context = context;
    const config = readConfig();

    this.logger = new Logger();
    this.logger.setLevel(config.trace);
    this.logger.section(`CodePort ${context.extension.id} activated`);

    this.graphs = this.createIndexService();
    this.pipeline = this.createPipeline();
  }

  /** Register workspace listeners. */
  initialize(): void {
    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration(CONFIG_SECTION)) this.onConfigurationChanged();
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        this.graphs.closeAll();
        this.logger.trace('workspace folders changed; open graphs closed');
      }),
      vscode.workspace.onDidCloseTextDocument((document) => {
        this.parserCache.invalidate(document.uri.toString());
      })
    );

    void this.logEngineStatus();
  }

  private async logEngineStatus(): Promise<void> {
    const languages = await this.supportedLanguages();
    this.logger.info(
      languages.length > 0
        ? `CodeGraph ready for ${languages.length} language(s); resolver=${this.pipeline.resolverIds().join(',')}`
        : 'CodeGraph was not found; install it (npm i -g @colbymchenry/codegraph) ' +
            'so that `codegraph` is on PATH'
    );
  }

  /* ------------------------------ config ------------------------------ */

  getConfig(): CodePortConfig {
    if (!this.configCache) this.configCache = readConfig();
    return this.configCache;
  }

  /**
   * The SDK search is entirely CodeGraph's own doing — CodePort has no setting for
   * where it lives, because the extension is useless without the tool and an
   * installed CLI is what puts it on `PATH`. The one thing the search must know is
   * whether the workspace is trusted: a repository ships its own `node_modules`,
   * and importing an SDK from there would run repository code in the extension host.
   */
  private createIndexService(): CodegraphIndexService {
    return new CodegraphIndexService({
      sdk: {
        extensionPath: this.context.extensionPath,
        workspaceTrusted: vscode.workspace.isTrusted,
      },
    });
  }

  private createPipeline(): ResolverPipeline {
    const graphs = this.graphs;
    return new ResolverPipeline(
      [
        new CodegraphResolver({
          lookup: (root) => graphs.lookup(root),
          open: (root) => graphs.open(root),
          logger: this.logger,
        }),
      ],
      { logger: this.logger }
    );
  }

  private onConfigurationChanged(): void {
    this.configCache = undefined;
    this.logger.setLevel(this.getConfig().trace);
  }

  /* --------------------------- document access --------------------------- */

  readDocument(document: vscode.TextDocument): ParsedMarkdown {
    return this.parserCache.get(document.uri.toString(), document.version, document.getText());
  }

  /**
   * Roots a mention in `document` may be resolved against, most specific first.
   *
   * The owning workspace folder does not have to be the folder that holds the
   * graph: a multi-root window puts a notes folder next to its source folder, and
   * a note opened by its real path sits outside every folder. So the order is:
   *
   * 1. a graph nested in the owning folder around the document;
   * 2. the owning folder, when a graph covers it;
   * 3. a graph found by walking up from the document's own path;
   * 4. every workspace folder a graph covers;
   * 5. the owning folder, then the window's folders, so path links still have a
   *    base when no graph exists anywhere.
   */
  workspaceRootsFor(document: vscode.TextDocument): string[] {
    const roots: string[] = [];
    const push = (root: string | undefined): void => {
      if (root && !roots.includes(root)) roots.push(root);
    };

    const folder = vscode.workspace.getWorkspaceFolder(document.uri);
    const folderPath = folder?.uri.fsPath;
    const folderGraph = folderPath ? findGraphRoot(folderPath) : undefined;
    const folders = (vscode.workspace.workspaceFolders ?? []).map((each) => each.uri.fsPath);
    const documentGraph = graphRootForFile(document.uri.fsPath);
    const nestedGraph =
      folderPath && documentGraph && documentGraph !== folderGraph &&
      isInside(folderPath, documentGraph)
        ? documentGraph
        : undefined;

    push(nestedGraph);
    if (folderPath && folderGraph) push(folderPath);
    if (documentGraph && documentGraph !== folderGraph) push(documentGraph);
    for (const root of folders) {
      if (findGraphRoot(root) !== undefined) push(root);
    }
    push(folderPath);
    for (const root of folders) push(root);

    if (roots.length === 0) {
      this.logger.trace('document is outside the workspace and no workspace folder is open');
    }
    return roots;
  }

  /** The first root a mention in `document` is resolved against. */
  workspaceRootFor(document: vscode.TextDocument): string | undefined {
    const chosen = this.workspaceRootsFor(document)[0];
    if (chosen) this.logger.trace(`document "${document.uri.toString()}" resolves against ${chosen}`);
    return chosen;
  }

  /** True for a document the Markdown parser owns. */
  isMarkdownDocument(document: vscode.TextDocument): boolean {
    return document.languageId === 'markdown';
  }

  /**
   * The symbol mention under (or just left of) a cursor position.
   *
   * A Markdown note is parsed for code regions; any other document is read as a
   * source file, where the identifier at the cursor is the mention. Which of the
   * two the caller may use is the caller's policy — `codeport.source.enabled`
   * gates the source path at the provider.
   */
  symbolAtPosition(
    document: vscode.TextDocument,
    position: vscode.Position
  ): SymbolReference | undefined {
    const at = fromVsPosition(position);
    if (this.isMarkdownDocument(document)) return symbolAt(this.readDocument(document), at);
    return symbolAtSource(document.getText(), at, document.languageId);
  }

  /* ------------------------------ resolving ------------------------------ */

  /** Run the resolver pipeline for a mention. */
  async resolve(
    reference: SymbolReference,
    document: vscode.TextDocument,
    token?: vscode.CancellationToken
  ): Promise<ResolutionOutcome> {
    if (token?.isCancellationRequested) {
      return { candidates: [], results: [], durationMs: 0 };
    }

    const documentUri = document.uri.toString();
    const roots = this.workspaceRootsFor(document);
    if (roots.length === 0) return { candidates: [], results: [], durationMs: 0 };

    let last: ResolutionOutcome | undefined;
    for (const workspaceRoot of roots) {
      if (token?.isCancellationRequested) break;
      this.logger.trace(`resolve "${reference.raw}" against ${workspaceRoot}`);
      const context: ResolveContext = {
        reference,
        documentUri,
        position: reference.range.start,
        language: reference.language,
        workspaceRoot,
        isCancelled: token ? () => token.isCancellationRequested : undefined,
      };
      const outcome = await this.pipeline.resolve(context);
      if (outcome.candidates.length > 0) return outcome;
      last ??= outcome;
    }
    return last ?? { candidates: [], results: [], durationMs: 0 };
  }

  /**
   * Reference sites of a resolved symbol.
   *
   * CodeGraph's edges carry the exact line and column of each usage plus the
   * referenced name, so this is a faithful stand-in for the language server's
   * `textDocument/references` — at the cost of being a static, name-resolved call
   * graph rather than a semantic one.
   */
  async referencesFor(
    location: Location,
    symbolId: string | undefined,
    includeDeclaration: boolean
  ): Promise<Location[]> {
    if (!symbolId) return [];
    const resolved = await this.withIndexFor(location, (index) => index.usages(symbolId));
    if (!resolved) return [];

    const found: Location[] = includeDeclaration ? [location] : [];
    for (const usage of resolved.value) {
      const site = usage.edge;
      if (typeof site.line !== 'number') continue;
      const line = Math.max(0, site.line - 1);
      const column = Math.max(0, site.column ?? 0);
      const name = site.metadata?.['refName'];
      const width = typeof name === 'string' && name.length > 0 ? name.length : 0;
      found.push({
        uri: pathToUri(resolveNodeFile(resolved.root, usage.node.filePath)),
        range: {
          start: { line, character: column },
          end: { line, character: column + width },
        },
      });
    }
    return found;
  }

  /**
   * The symbol's own source text.
   *
   * Used by the hover when CodeGraph reported no `signature`, which is the one
   * case where a snippet beats metadata.
   */
  async symbolSource(location: Location, symbolId: string | undefined): Promise<string | undefined> {
    if (!symbolId) return undefined;
    const resolved = await this.withIndexFor(location, (index) => index.code(symbolId));
    return resolved?.value;
  }

  /** How many definitions to walk for one `Find All References`. */
  referenceTargetLimit(): number {
    return MAX_REFERENCE_TARGETS;
  }

  /** Languages the installed CodeGraph can parse. */
  async supportedLanguages(): Promise<readonly string[]> {
    return this.graphs.supportedLanguages();
  }

  /* ------------------------------ graph info ------------------------------ */

  /** Statistics for the CodeGraph index governing `workspaceRoot`, if any. */
  async graphSummary(workspaceRoot: string): Promise<GraphSummary | undefined> {
    const root = findGraphRoot(workspaceRoot);
    if (!root) return undefined;
    const index = await this.graphs.open(root);
    const stats = index?.stats();
    if (!stats) return undefined;
    return { root, ...stats };
  }

  /* ------------------------------ lifecycle ------------------------------ */

  async dispose(): Promise<void> {
    for (const disposable of this.disposables) disposable.dispose();
    this.disposables.length = 0;
    this.graphs.closeAll();
    this.parserCache.clear();
    this.logger.info('CodePort deactivated');
    this.logger.dispose();
  }

  /**
   * Run `use` against the graph that owns `location`, opening it if needed.
   *
   * The graph root is derived from the *resolved file*, not from the workspace:
   * a mention in one folder can legitimately resolve into a graph that lives
   * above a different one.
   */
  private async withIndexFor<T>(
    location: Location,
    use: (index: CodegraphIndex) => T
  ): Promise<{ readonly root: string; readonly value: T } | undefined> {
    const filePath = tryUriToPath(location.uri);
    if (!filePath) return undefined;
    const root = findGraphRoot(path.dirname(filePath));
    if (!root) return undefined;
    const index = await this.graphs.open(root);
    if (!index) return undefined;
    return { root, value: use(index) };
  }
}

/** CodeGraph stores file paths relative to the project root. */
function resolveNodeFile(root: string, filePath: string): string {
  return path.isAbsolute(filePath) ? filePath : path.resolve(root, filePath);
}

/**
 * The nearest graph covering a document's own path.
 *
 * The lexical walk comes first so a note opened through a symlink inside the
 * indexed tree still finds that graph; the symlink-resolved walk is the fallback
 * for a note whose path leads into an indexed tree from outside it.
 */
function graphRootForFile(filePath: string): string | undefined {
  if (!path.isAbsolute(filePath)) return undefined;
  const directory = path.dirname(filePath);
  const direct = findGraphRoot(directory);
  if (direct) return direct;
  try {
    const real = fs.realpathSync(directory);
    return real === directory ? undefined : findGraphRoot(real);
  } catch {
    return undefined;
  }
}

/** True when `child` is `parent` or lies below it. */
function isInside(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}
