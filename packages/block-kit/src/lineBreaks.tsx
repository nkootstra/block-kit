import type { ReactNode } from "react";

/** A run of line breaks, for `split`, which keeps it. */
export const BREAKS = /((?:\r?\n)+)/;

/**
 * A run of line breaks as Slack draws it: one starts a new line, and of more each after the first
 * leaves a gap of 8px (extra/fidelity/rich-text/line-breaks, extra/section/blank-lines). With `opens`,
 * at the start of a later section, one leaves a gap too. What a gap stands for is in its `data-text`,
 * so that a table that is copied or downloaded keeps it. `starts`: whether its text starts with the run.
 */
export function drawBreaks(
  run: string,
  { opens = false, starts = opens }: { opens?: boolean; starts?: boolean } = {},
): ReactNode {
  const count = run.split("\n").length - 1;
  if (count === 1 && !opens) return <br />;
  return drawGaps(Math.max(count - 1, 1), { starts, afterText: count > 1 });
}

/**
 * The gaps of `count` blank lines. `starts`: whether they start a text. `afterText`: whether the first
 * one also ends the line above it, as it does unless that is the end of a section.
 */
export function drawGaps(
  count: number,
  { starts = false, afterText = true }: { starts?: boolean; afterText?: boolean } = {},
): ReactNode {
  const className = "sbk-rich-text__br";
  return Array.from({ length: count }, (_, i) => (
    <span
      key={i}
      className={starts && i === 0 ? `${className} ${className}--start` : className}
      data-text={i === 0 && afterText ? "\n\n" : "\n"}
    >
      {i === 0 && <CopiedBreaks count={starts ? 1 : count} />}
      {i === 1 && starts && <CopiedBreaks count={count - 1} />}
    </span>
  ));
}

/**
 * Keeps the blank lines of a run of gaps in text a reader selects and copies. Slack has a line break in
 * the gaps of mrkdwn and plain text for it. In rich text and markdown blocks its gaps are empty, and
 * keeping the blank lines is our own choice. All in one element: a `<br>` in every gap made a text of
 * very many blank lines slow to draw. Only a gap that starts a text has its own, which RichText.css
 * leaves out in Firefox after a quote, a code block or a list. In a `<span>` instead of this `<i>`,
 * Firefox copies one line break too few.
 */
const CopiedBreaks = ({ count }: { count: number }) => (
  <i className="sbk-rich-text__br-copy">{"\n".repeat(count)}</i>
);

/** Plain text without the line breaks at its start and end, which Slack leaves out. */
export function trimBreaks(text: string): string {
  let start = 0;
  let end = text.length;
  while (text[start] === "\n" || text.startsWith("\r\n", start))
    start += text[start] === "\n" ? 1 : 2;
  while (end > start && text[end - 1] === "\n") end -= text[end - 2] === "\r" ? 2 : 1;
  return text.slice(start, end);
}
