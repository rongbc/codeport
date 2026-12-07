/**
 * CodePort — Navigate Markdown to Source Code.
 *
 * Brings source-code navigation to Markdown, and — behind
 * `codeport.source.enabled` — to source files themselves. Symbols are resolved
 * through a CodeGraph code graph, read in-process.
 *
 * The extension entry point only wires things together; every layer below it is
 * described in `docs/ARCHITECTURE.md`.
 */

import * as vscode from 'vscode';
import { CodePort } from './core/CodePort.ts';
import { createDefinitionProvider } from './providers/DefinitionProvider.ts';
import { createReferenceProvider } from './providers/ReferenceProvider.ts';
import { createHoverProvider } from './providers/HoverProvider.ts';
import { createDocumentLinkProvider } from './providers/DocumentLinkProvider.ts';
import { registerCommands } from './commands/index.ts';
import { SOURCE_LANGUAGES } from './util/language.ts';

/**
 * Source files CodePort may answer for.
 *
 * A definition request inside a source file is already served by a language
 * server where one is installed, so this registration is always present but the
 * providers return nothing unless `codeport.source.enabled` is set. Hover is
 * deliberately not registered here: two hovers on every identifier would be
 * noise, and CodeGraph's answer is the one a language server already gives.
 */
const SOURCE_DOCUMENT_SELECTOR: vscode.DocumentSelector = SOURCE_LANGUAGES.map((language) => ({
  language,
}));

let codeport: CodePort | undefined;

export function activate(context: vscode.ExtensionContext): void {
  const instance = new CodePort(context);
  codeport = instance;

  context.subscriptions.push(
    vscode.languages.registerDefinitionProvider(
      { language: 'markdown' },
      createDefinitionProvider(instance)
    ),
    vscode.languages.registerReferenceProvider(
      { language: 'markdown' },
      createReferenceProvider(instance)
    ),
    vscode.languages.registerHoverProvider({ language: 'markdown' }, createHoverProvider(instance)),
    vscode.languages.registerDocumentLinkProvider(
      { language: 'markdown' },
      createDocumentLinkProvider(instance)
    ),
    vscode.languages.registerDefinitionProvider(
      SOURCE_DOCUMENT_SELECTOR,
      createDefinitionProvider(instance)
    ),
    vscode.languages.registerReferenceProvider(
      SOURCE_DOCUMENT_SELECTOR,
      createReferenceProvider(instance)
    ),
    ...registerCommands(instance)
  );

  instance.initialize();
}

export async function deactivate(): Promise<void> {
  await codeport?.dispose();
  codeport = undefined;
}
