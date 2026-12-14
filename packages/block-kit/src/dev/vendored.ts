import { commonJsModules } from "./commonjs";
import { esModules } from "./esm";

/** The React files the page's import map points at, and the specifier each re-exports. */
export const REACT_ENTRIES: Record<string, string> = {
  "react.js": "react",
  "react-jsx-runtime.js": "react/jsx-runtime",
  "react-dom.js": "react-dom",
  "react-dom-client.js": "react-dom/client",
};

/** The parser chunk's markdown dependencies, likewise. */
export const MARKDOWN_ENTRIES: Record<string, string> = {
  "mdast-util-from-markdown.js": "mdast-util-from-markdown",
  "mdast-util-gfm.js": "mdast-util-gfm",
  "micromark-extension-gfm.js": "micromark-extension-gfm",
};

/** The code highlighter's entries (see blocks/highlight.ts), likewise. */
export const HIGHLIGHT_ENTRIES: Record<string, string> = {
  "shiki-core.js": "shiki/core",
  "shiki-engine-javascript.js": "shiki/engine/javascript",
  "shiki-langs.js": "shiki/langs",
};

/**
 * The modules the page loads from installed packages rather than from dist/, by file name under
 * `ROUTES.assets`. React comes from the first of `reactFrom` that has it installed (the project's
 * own install, then the one next to this package); the markdown packages and Shiki from
 * `markdownFrom`, which is this package's own dependencies. `undefined` when no React is found.
 */
export function vendoredModules(
  reactFrom: string[],
  markdownFrom: string,
): Map<string, string> | undefined {
  for (const base of reactFrom) {
    let react: Map<string, string>;
    try {
      react = commonJsModules(base, REACT_ENTRIES);
    } catch {
      continue; // Not installed there.
    }
    return new Map([
      ...react,
      ...esModules(markdownFrom, { ...MARKDOWN_ENTRIES, ...HIGHLIGHT_ENTRIES }),
    ]);
  }
  return undefined;
}
