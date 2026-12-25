import type { ReactNode } from "react";

/** A run of line breaks, for `split`, which keeps it. */
export const BREAKS = /((?:\r?\n)+)/;

/**
 * A run of line breaks as Slack draws it: one starts a new line, and of more each after the first
 * leaves a gap of 8px (extra/fidelity/rich-text/line-breaks, extra/section/blank-lines). With `opens`,
 * at the start of a later section, one leaves a gap too. `starts`: whether its text starts with it.
 */
export function drawBreaks(
  run: string,
  { opens = false, starts = opens }: { opens?: boolean; starts?: boolean } = {},
): ReactNode {
  const count = run.split("\n").length - 1;
  if (count === 1 && !opens) return <br />;
  return Array.from({ length: Math.max(count - 1, 1) }, (_, i) => (
    <Gap key={i} text={i === 0 && count > 1 ? "\n\n" : "\n"} starts={starts && i === 0} />
  ));
}

/**
 * The gap of a blank line. `text` is what it stands for, so that a table that is copied or downloaded
 * keeps it. Its hidden line break keeps the blank line in text a reader selects and copies: Slack has it
 * in mrkdwn and plain text, and in rich text and markdown blocks it is our own. In a `<span>` instead of this `<i>`, Firefox
 * copies one line break too few. Where the gap `starts` a text, RichText.css looks at what is before it.
 */
export function Gap({ text, starts = false }: { text: string; starts?: boolean }) {
  return (
    <span
      className={`sbk-rich-text__br${starts ? " sbk-rich-text__br--start" : ""}`}
      data-text={text}
    >
      <i className="sbk-rich-text__br-copy">
        <br />
      </i>
    </span>
  );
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
