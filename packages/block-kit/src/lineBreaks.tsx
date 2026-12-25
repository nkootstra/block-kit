import type { ReactNode } from "react";

/** A run of line breaks, for `split`, which keeps it. */
export const BREAKS = /((?:\r?\n)+)/;

/**
 * A run of line breaks as Slack draws it: one starts a new line, and of more each after the first
 * leaves a gap of 8px (extra/fidelity/rich-text/line-breaks, extra/section/blank-lines). With `opens`,
 * at the start of a later section, one leaves a gap too. What a gap stands for is in its `data-text`,
 * so that a table that is copied or downloaded keeps it.
 */
export function drawBreaks(run: string, opens = false): ReactNode {
  const count = run.split("\n").length - 1;
  if (count === 1 && !opens) return <br />;
  const gaps = Math.max(count - 1, 1);
  return Array.from({ length: gaps }, (_, i) => (
    <span key={i} className="sbk-rich-text__br" data-text={i === 0 && count > 1 ? "\n\n" : "\n"}>
      {/* Keeps the blank lines in text a reader selects and copies, as in Slack. All of them in one
          element: a `<br>` in every gap made a text of very many blank lines slow to draw. In a
          `<span>` instead of this `<i>`, Firefox copies one line break too few. */}
      {i === 0 && <i className="sbk-rich-text__br-copy">{"\n".repeat(gaps)}</i>}
    </span>
  ));
}

/** Plain text without the line breaks at its start and end, which Slack leaves out. */
export function trimBreaks(text: string): string {
  let start = 0;
  let end = text.length;
  while (text[start] === "\n" || text.startsWith("\r\n", start))
    start += text[start] === "\n" ? 1 : 2;
  while (end > start && text[end - 1] === "\n") end -= text[end - 2] === "\r" ? 2 : 1;
  return text.slice(start, end);
}
