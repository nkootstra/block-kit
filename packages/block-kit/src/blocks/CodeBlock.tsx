/**
 * Shared "code snippet" chrome used both by a `rich_text_preformatted` element that carries a
 * Builder-only `language` field, and by the Markdown block's fenced code blocks. Slack renders
 * these as a rounded card with a language label + copy button header, and a horizontally
 * scrolling, non-wrapping code area where each source line is its own line-box.
 */

import { Fragment, useEffect, useState } from "react";
import { CopyIcon } from "../icons";
import { own } from "../payloadValues";
import type { CodeToken, Highlighted } from "./highlight";

const LANGUAGE_LABELS: Record<string, string> = {
  js: "JavaScript",
  javascript: "JavaScript",
  jsx: "JSX",
  ts: "TypeScript",
  typescript: "TypeScript",
  tsx: "TSX",
  py: "Python",
  python: "Python",
  rb: "Ruby",
  ruby: "Ruby",
  go: "Go",
  rs: "Rust",
  rust: "Rust",
  java: "Java",
  kotlin: "Kotlin",
  swift: "Swift",
  php: "PHP",
  c: "C",
  cpp: "C++",
  "c++": "C++",
  csharp: "C#",
  "c#": "C#",
  cs: "C#",
  html: "HTML",
  css: "CSS",
  scss: "SCSS",
  json: "JSON",
  yaml: "YAML",
  yml: "YAML",
  sql: "SQL",
  bash: "Shell",
  sh: "Shell",
  shell: "Shell",
  markdown: "Markdown",
  md: "Markdown",
  graphql: "GraphQL",
  xml: "XML",
};

/**
 * The label until the highlighter gives Shiki's own name for the language: Shiki's name for the
 * common ones, and the language as written for the rest, as Slack shows one Shiki doesn't know.
 */
function languageLabel(language: string): string {
  return own(LANGUAGE_LABELS, language.trim().split(/\s/, 1)[0]!.toLowerCase()) ?? language;
}

export interface CodeBlockProps {
  language: string;
  code: string;
}

/** Results by language and code, so a block that renders again shows its colours at once. */
const results = new Map<string, Highlighted>();
const RESULTS_KEPT = 200;
const key = (code: string, language: string) => `${language}\n${code}`;
const highlighted = (code: string, language: string) => results.get(key(code, language));

/** Highlights `code`, loading the highlighter (and with it Shiki) the first time. */
async function highlight(code: string, language: string): Promise<Highlighted> {
  const known = highlighted(code, language);
  if (known) return known;
  const result = await (await import("./highlight")).highlight(code, language);
  if (results.size >= RESULTS_KEPT) results.delete(results.keys().next().value!);
  results.set(key(code, language), result);
  return result;
}

/** The block as the highlighter draws it, or `undefined` while it (or the grammar) loads. */
function useHighlight(code: string, language: string): Highlighted | undefined {
  const [state, setState] = useState(() => ({
    code,
    language,
    result: highlighted(code, language),
  }));
  const current =
    state.code === code && state.language === language ? state.result : highlighted(code, language);
  useEffect(() => {
    if (current) return;
    let live = true;
    highlight(code, language).then(
      (result) => live && setState({ code, language, result }),
      // Shiki didn't load: the block stays plain, as Slack's does.
      () => live && setState({ code, language, result: { name: language, lines: null } }),
    );
    return () => {
      live = false;
    };
  }, [code, language, current]);
  return current;
}

function tokenClass(token: CodeToken): string | undefined {
  const names = [
    token.kind && `sbk-code-block__token--${token.kind}`,
    token.italic && "sbk-code-block__token--italic",
    token.bold && "sbk-code-block__token--bold",
  ].filter(Boolean);
  return names.length ? names.join(" ") : undefined;
}

/**
 * Slack's lines: with Shiki's tokens, each numbered in a gutter; without (loading, or a language
 * Shiki doesn't know), plain and unnumbered, as Slack draws a block it hasn't highlighted.
 */
function Lines({ code, tokens }: { code: string; tokens: CodeToken[][] | null | undefined }) {
  return code.split("\n").map((line, i) => (
    <Fragment key={i}>
      {/* Each line is an inline block as wide as the longest, so its sticky number stays in
          view however far the block scrolls; newlines break them. */}
      {i > 0 && "\n"}
      <span className="sbk-code-block__line">
        {tokens ? (
          <>
            <span className="sbk-code-block__line-number" aria-hidden="true">
              {i + 1}
            </span>
            {tokens[i]?.map((token, j) => (
              <span key={j} className={tokenClass(token)}>
                {token.text}
              </span>
            ))}
          </>
        ) : (
          line
        )}
      </span>
    </Fragment>
  ));
}

export function CodeBlock({ language, code }: CodeBlockProps) {
  const highlighted = useHighlight(code, language);
  return (
    <div className="sbk-code-block">
      <div className="sbk-code-block__box">
        <div className="sbk-code-block__header">
          <span className="sbk-code-block__language">
            {highlighted?.name ?? languageLabel(language)}
          </span>
          <button type="button" className="sbk-code-block__copy" aria-label="Copy">
            <CopyIcon width={16} height={16} />
          </button>
        </div>
        <div className="sbk-code-block__scroll">
          {/* `data-sbk-highlighting` marks a block whose colours are still on their way, so a
              screenshot can wait for them. */}
          <pre
            className="sbk-code-block__code"
            data-sbk-highlighting={highlighted ? undefined : ""}
          >
            <code>
              <Lines code={code} tokens={highlighted?.lines} />
            </code>
          </pre>
        </div>
      </div>
    </div>
  );
}
