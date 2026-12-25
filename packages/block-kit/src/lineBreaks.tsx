import type { ReactNode } from "react";

/** A run of line breaks, for `split`, which keeps it. */
export const BREAKS = /((?:\r?\n)+)/;

/**
 * A run of line breaks as Slack draws it: one starts a new line, and of more each after the first
 * leaves a gap of 8px (extra/fidelity/rich-text/line-breaks). With `opens`, at the start of a later
 * section, one leaves a gap too. What a gap stands for is in its `data-text`, so that a table that is
 * copied or downloaded keeps it.
 */
export function drawBreaks(run: string, opens = false): ReactNode {
  const count = run.split("\n").length - 1;
  if (count === 1 && !opens) return <br />;
  return Array.from({ length: Math.max(count - 1, 1) }, (_, i) => (
    <span key={i} className="sbk-rich-text__br" data-text={i === 0 && count > 1 ? "\n\n" : "\n"} />
  ));
}

/** Plain text without the line breaks at its start and end, which Slack leaves out. */
export function trimBreaks(text: string): string {
  return text.replace(/^(?:\r?\n)+/, "").replace(/(?:\r?\n)+$/, "");
}
