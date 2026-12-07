/**
 * Symbol extraction for source files.
 *
 * A Markdown note has an explicit grammar for the code it quotes; a source file
 * has an implicit one — the identifier under the cursor. That is the only
 * question a definition request can ask of a file CodePort does not parse, so
 * this is deliberately a tokenizer, not a parser: it takes the (possibly
 * qualified) identifier at the cursor and leaves everything else to the resolver.
 *
 * What it therefore cannot do is tell a type from a local variable by context.
 * `ub_entity` in a declaration and a same-named local in another file both reach
 * CodeGraph by name; the evidence signals in `Ranking.ts` (language, kind hint,
 * qualifier) are what order the answers.
 */

import { isKeyword, looksLikeMacro, splitLines } from '../util/text.ts';
import { normalizeLanguageId } from '../util/language.ts';
import type { Position, Range, SymbolReference } from '../types.ts';

/** A (possibly qualified) identifier: `name` or `ns::Name`. */
const IDENTIFIER_RE = /[A-Za-z_][A-Za-z0-9_]*(?:::[A-Za-z_][A-Za-z0-9_]*)*/g;

interface Token {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

/** The identifier under, or immediately next to, the cursor column. */
function tokenAt(line: string, character: number): Token | undefined {
  let left: Token | undefined;

  for (const match of line.matchAll(IDENTIFIER_RE)) {
    const text = match[0];
    const start = match.index ?? 0;
    const end = start + text.length;

    // Cursor inside the identifier, or at either edge — `nx_start|()` and
    // `|nx_start` are both reasonable places to press F12.
    if (character >= start && character <= end) return { text, start, end };

    // Cursor immediately after it (`nx_start(|)`): the mention is what the
    // cursor just left. Keep the rightmost, so `a, b|` picks `b`.
    if (end === character - 1) left = { text, start, end };
  }

  return left;
}

/**
 * The symbol reference under `position` in a source file.
 *
 * `languageId` is the document's VS Code language id; it is normalised to
 * CodePort's own id so the resolver can compare it with what CodeGraph reports.
 */
export function symbolAtSource(
  text: string,
  position: Position,
  languageId: string
): SymbolReference | undefined {
  const line = splitLines(text)[position.line];
  if (!line) return undefined;

  const token = tokenAt(line, position.character);
  if (!token) return undefined;

  const segments = token.text.split('::');
  const name = segments[segments.length - 1]!;
  if (!name || isKeyword(name)) return undefined;

  const range: Range = {
    start: { line: position.line, character: token.start },
    end: { line: position.line, character: token.end },
  };
  const called = /^[ \t]*\(/.test(line.slice(token.end));

  return {
    name,
    raw: token.text,
    container: segments.length > 1 ? segments.slice(0, -1).join('::') : undefined,
    language: normalizeLanguageId(languageId),
    called,
    kindHint: called ? 'function' : looksLikeMacro(name) ? 'macro' : undefined,
    range,
    // A source mention has no enclosing code region to rewrite, so the range is
    // its own code range and it is not an inline Markdown span.
    codeRange: range,
    inline: false,
  };
}
