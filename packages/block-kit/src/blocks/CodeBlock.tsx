/**
 * Shared "code snippet" chrome used both by a `rich_text_preformatted` element that carries a
 * Builder-only `language` field, and by the Markdown block's fenced code blocks. Slack renders
 * these as a rounded card with a language label + copy button header, and a horizontally
 * scrolling, non-wrapping code area where each source line is its own line-box.
 */

import { Fragment, useEffect, useState } from "react";
import { CopyIcon } from "../icons";
import { own } from "../payloadValues";
import type { CodeToken } from "./highlight";

const LANGUAGE_LABELS: Record<string, string> = {
  js: "JavaScript",
  javascript: "JavaScript",
  jsx: "JavaScript",
  ts: "TypeScript",
  typescript: "TypeScript",
  tsx: "TypeScript",
  py: "Python",
  python: "Python",
  rb: "Ruby",
  ruby: "Ruby",
  go: "Go",
  golang: "Go",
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
  bash: "Bash",
  sh: "Shell",
  shell: "Shell",
  markdown: "Markdown",
  md: "Markdown",
  graphql: "GraphQL",
  xml: "XML",
};

function languageLabel(language: string): string {
  const known = own(LANGUAGE_LABELS, language.toLowerCase());
  if (known) return known;
  return language.charAt(0).toUpperCase() + language.slice(1);
}

export interface CodeBlockProps {
  language: string;
  code: string;
}

/** Results by language and code, so a block that renders again shows its colours at once. */
const results = new Map<string, CodeToken[][] | null>();
const RESULTS_KEPT = 200;
const key = (code: string, language: string) => `${language.trim().toLowerCase()}\n${code}`;
const highlighted = (code: string, language: string) => results.get(key(code, language));

/** Tokenizes `code`, loading the highlighter (and with it Shiki) the first time. */
async function highlight(code: string, language: string): Promise<CodeToken[][] | null> {
  const known = highlighted(code, language);
  if (known !== undefined) return known;
  const tokens = await (await import("./highlight")).highlight(code, language);
  if (results.size >= RESULTS_KEPT) results.delete(results.keys().next().value!);
  results.set(key(code, language), tokens);
  return tokens;
}

/**
 * The block's lines as Shiki tokenizes them, once they are: `undefined` while the highlighter (or
 * the language's grammar) loads, and `null` for a language Shiki doesn't know.
 */
function useHighlight(code: string, language: string): CodeToken[][] | null | undefined {
  const [result, setResult] = useState(() => ({
    code,
    language,
    tokens: highlighted(code, language),
  }));
  const current =
    result.code === code && result.language === language
      ? result.tokens
      : highlighted(code, language);
  useEffect(() => {
    if (current !== undefined) return;
    let live = true;
    highlight(code, language).then(
      (tokens) => live && setResult({ code, language, tokens }),
      () => live && setResult({ code, language, tokens: null }),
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

export function CodeBlock({ language, code }: CodeBlockProps) {
  const lines = code.split("\n");
  const tokens = useHighlight(code, language);
  return (
    <div className="sbk-code-block">
      <div className="sbk-code-block__box">
        <div className="sbk-code-block__header">
          <span className="sbk-code-block__language">{languageLabel(language)}</span>
          <button type="button" className="sbk-code-block__copy" aria-label="Copy">
            <CopyIcon width={16} height={16} />
          </button>
        </div>
        <div className="sbk-code-block__scroll">
          {/* `data-sbk-highlighting` marks a block whose colours are still on their way, so a
              screenshot can wait for them. */}
          <pre
            className="sbk-code-block__code"
            data-sbk-highlighting={tokens === undefined ? "" : undefined}
          >
            <code>
              {lines.map((line, i) => (
                <Fragment key={i}>
                  {/* Each line is an inline block as wide as the longest, so its sticky number
                      stays in view however far the block scrolls; newlines break them. */}
                  {i > 0 && "\n"}
                  <span className="sbk-code-block__line">
                    <span className="sbk-code-block__line-number" aria-hidden="true">
                      {i + 1}
                    </span>
                    {tokens?.[i]
                      ? tokens[i].map((token, j) => (
                          <span key={j} className={tokenClass(token)}>
                            {token.text}
                          </span>
                        ))
                      : line}
                  </span>
                </Fragment>
              ))}
            </code>
          </pre>
        </div>
      </div>
    </div>
  );
}
