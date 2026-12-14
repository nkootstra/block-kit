/**
 * Syntax highlighting for a code block that names its language, as Slack draws it: Shiki, with its
 * JavaScript regex engine and a theme that colours a handful of scopes from Slack's palette and
 * leaves the rest in the text colour. `CodeBlock` imports this module only when it renders, and it
 * imports Shiki and a language's grammar only when a block uses them, so a page without such a
 * block downloads none of it.
 *
 * Slack's own highlighter gives up on a line after 20ms, so the first render after it loads a
 * grammar can end slow lines early; every later render is complete. This one has no time limit
 * and draws what Slack draws from then on.
 *
 * Shiki colours tokens through a theme. Ours gives each kind of token a placeholder colour, which
 * is read back as the kind, so the colours themselves stay in CSS and follow the light and dark
 * themes like the rest of the package.
 */

import type { HighlighterCore, ThemeRegistrationRaw } from "shiki/core";

/** A kind of token Slack's code theme colours; everything else is plain text. */
export type TokenKind =
  | "comment"
  | "string"
  | "escape"
  | "constant"
  | "entity"
  | "punctuation"
  | "invalid"
  | "diff-range"
  | "deleted"
  | "inserted";

export interface CodeToken {
  text: string;
  kind?: TokenKind;
  italic?: boolean;
  bold?: boolean;
}

/** The scopes each kind covers, in the order Slack's theme lists them: a later rule wins. */
const RULES: [TokenKind | "emphasis" | "strong", string[]][] = [
  ["comment", ["comment", "punctuation.definition.comment"]],
  ["string", ["string", "string.regexp", "constant.other.symbol"]],
  ["escape", ["constant.character.escape"]],
  ["constant", ["constant.numeric", "constant.character", "constant.keyword", "constant"]],
  ["entity", ["entity.name"]],
  ["punctuation", ["punctuation"]],
  ["invalid", ["invalid"]],
  ["emphasis", ["emphasis"]],
  ["strong", ["strong"]],
  ["diff-range", ["meta.diff.header", "meta.diff.range"]],
  ["deleted", ["markup.deleted", "markup.deleted.diff", "punctuation.definition.deleted.diff"]],
  ["inserted", ["markup.inserted", "markup.inserted.diff", "punctuation.definition.inserted.diff"]],
];

const placeholder = (i: number) => `#0000${(i + 1).toString(16).padStart(2, "0")}`;
const KIND_BY_COLOR = new Map<string, TokenKind>();
const THEME: ThemeRegistrationRaw = {
  name: "sbk-slack",
  settings: [
    { settings: { foreground: "#000000", background: "#ffffff" } },
    ...RULES.map(([kind, scope], i) => {
      if (kind === "emphasis") return { scope, settings: { fontStyle: "italic" } };
      if (kind === "strong") return { scope, settings: { fontStyle: "bold" } };
      KIND_BY_COLOR.set(placeholder(i).toUpperCase(), kind);
      return { scope, settings: { foreground: placeholder(i) } };
    }),
  ],
};

// Shiki's FontStyle flags.
const ITALIC = 1;
const BOLD = 2;

let highlighter: Promise<HighlighterCore> | undefined;

function loadHighlighter(): Promise<HighlighterCore> {
  highlighter ??= Promise.all([import("shiki/core"), import("shiki/engine/javascript")]).then(
    ([{ createHighlighterCore }, { createJavaScriptRegexEngine }]) =>
      createHighlighterCore({ themes: [THEME], langs: [], engine: createJavaScriptRegexEngine() }),
  );
  // A failed download is tried again by the next block rather than remembered.
  highlighter.catch(() => {
    highlighter = undefined;
  });
  return highlighter;
}

/** What Slack draws for a code block: its language's name, and its lines once Shiki has them. */
export interface Highlighted {
  /** The label: Shiki's name for the language, or the language as written when Shiki has none. */
  name: string;
  /** Each line's tokens; `null` when Shiki doesn't know the language, and the block stays plain. */
  lines: CodeToken[][] | null;
}

// Shiki's languages without a grammar, which Slack numbers but leaves uncoloured ("ansi" too,
// whose escape codes Slack would colour; it's rare enough to draw plain).
const PLAIN = new Set(["plaintext", "txt", "text", "plain", "ansi"]);

/**
 * Highlights `code` as Slack does: by the first word of `language`, lowercased, which Shiki knows
 * by its ID or an alias.
 */
export async function highlight(code: string, language: string): Promise<Highlighted> {
  const word = language.trim().split(/\s/, 1)[0]!.toLowerCase();
  if (PLAIN.has(word))
    return { name: language, lines: code.split("\n").map((text) => (text ? [{ text }] : [])) };
  const [core, { bundledLanguages, bundledLanguagesInfo }] = await Promise.all([
    loadHighlighter(),
    import("shiki/langs"),
  ]);
  const info = bundledLanguagesInfo.find(
    (lang) => lang.id === word || lang.aliases?.includes(word),
  );
  if (!info) return { name: language, lines: null };
  if (!core.getLoadedLanguages().includes(info.id))
    await core.loadLanguage(bundledLanguages[info.id as keyof typeof bundledLanguages]);
  // No time limit: Shiki's default gives up on a line after 500ms and leaves the rest of it plain,
  // as Slack's 20ms limit does on a cold grammar.
  const { tokens } = core.codeToTokens(code, {
    lang: info.id,
    theme: THEME.name!,
    tokenizeTimeLimit: 0,
  });
  const lines = tokens.map((line) =>
    line.map((token) => {
      const out: CodeToken = { text: token.content };
      const kind = KIND_BY_COLOR.get((token.color ?? "").toUpperCase());
      if (kind) out.kind = kind;
      if (token.fontStyle && token.fontStyle & ITALIC) out.italic = true;
      if (token.fontStyle && token.fontStyle & BOLD) out.bold = true;
      return out;
    }),
  );
  return { name: info.name, lines };
}
