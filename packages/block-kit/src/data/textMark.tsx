import type { ReactNode } from "react";
import { drawTypedEmoji, EMOJI_SIZE } from "../emoji/EmojiText";
import { splitTypedEmoji } from "../emoji/typed";

/** A stretch of a cell's text, as offsets into it: what a table filter marks. */
export interface TextMark {
  start: number;
  end: number;
}

/**
 * A piece of a cell's text that starts `from` characters into it, with the part `mark` covers
 * wrapped in Slack's highlight (`c-mrkdwn__highlight`).
 * Typed emoji are drawn as images unless `emojiSize` is null; one the mark covers in part (👍 found in
 * 👍🏽) is marked whole, since half an image can't be.
 */
export function markText(
  text: string,
  from: number,
  mark: TextMark | undefined,
  emojiSize: number | null = EMOJI_SIZE,
): ReactNode {
  const draw = (part: string) => (emojiSize === null ? part : drawTypedEmoji(part, emojiSize));
  let start = mark ? Math.max(mark.start - from, 0) : 0;
  let end = mark ? Math.min(mark.end - from, text.length) : 0;
  if (!mark || start >= end) return draw(text);
  let at = 0;
  for (const piece of emojiSize === null ? [] : splitTypedEmoji(text)) {
    const next = at + (typeof piece === "string" ? piece : piece.text).length;
    if (typeof piece !== "string") {
      if (at < start && start < next) start = at;
      if (at < end && end < next) end = next;
    }
    at = next;
  }
  return (
    <>
      {draw(text.slice(0, start))}
      <span className="sbk-data-table__match">{draw(text.slice(start, end))}</span>
      {draw(text.slice(end))}
    </>
  );
}
