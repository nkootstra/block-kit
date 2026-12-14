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

/**
 * The tokens of each line of `code` in `language`, or `null` when Shiki has no grammar for it
 * (the block then stays plain).
 */
export async function highlight(code: string, language: string): Promise<CodeToken[][] | null> {
  const id = language.trim().toLowerCase();
  const core = await loadHighlighter();
  if (!core.getLoadedLanguages().includes(id)) {
    const { bundledLanguages } = await import("shiki/langs");
    const grammar = Object.hasOwn(bundledLanguages, id)
      ? bundledLanguages[id as keyof typeof bundledLanguages]
      : undefined;
    if (!grammar) return null;
    await core.loadLanguage(grammar);
  }
  // No time limit: Shiki's default gives up on a line after 500ms and leaves the rest of it plain,
  // as Slack's 20ms limit does on a cold grammar.
  const { tokens } = core.codeToTokens(code, {
    lang: id,
    theme: THEME.name!,
    tokenizeTimeLimit: 0,
  });
  return tokens.map((line) =>
    line.map((token) => {
      const out: CodeToken = { text: token.content };
      const kind = KIND_BY_COLOR.get((token.color ?? "").toUpperCase());
      if (kind) out.kind = kind;
      if (token.fontStyle && token.fontStyle & ITALIC) out.italic = true;
      if (token.fontStyle && token.fontStyle & BOLD) out.bold = true;
      return out;
    }),
  );
}
