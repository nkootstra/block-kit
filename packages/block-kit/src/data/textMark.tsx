import type { ReactNode } from "react";
import { drawPieces, EMOJI_SIZE } from "../emoji/EmojiText";
import { splitTypedEmoji, type TypedEmoji } from "../emoji/typed";

/** A stretch of a cell's text, as offsets into it: what a table filter marks. */
export interface TextMark {
  start: number;
  end: number;
}

/**
 * A piece of a cell's text that starts `from` characters into it, with the part `mark` covers
 * wrapped in Slack's highlight (`c-mrkdwn__highlight`).
 * Typed emoji are drawn as images unless `emojiSize` is null; one the mark covers in part (👍 found in
 * 👍🏽) is marked whole, since half an image can't be. The text is split before it's marked, so a mark
 * never makes an emoji of a part of something that stays text.
 */
export function markText(
  text: string,
  from: number,
  mark: TextMark | undefined,
  emojiSize: number | null = EMOJI_SIZE,
): ReactNode {
  const pieces = emojiSize === null ? [text] : splitTypedEmoji(text);
  const draw = (part: Array<string | TypedEmoji>) => drawPieces(part, emojiSize ?? EMOJI_SIZE);
  const start = mark ? Math.max(mark.start - from, 0) : 0;
  const end = mark ? Math.min(mark.end - from, text.length) : 0;
  if (!mark || start >= end) return draw(pieces);
  const before: typeof pieces = [];
  const marked: typeof pieces = [];
  const after: typeof pieces = [];
  let at = 0;
  for (const piece of pieces) {
    if (typeof piece === "string") {
      const cut = (offset: number) => Math.max(offset - at, 0);
      before.push(piece.slice(0, cut(start)));
      marked.push(piece.slice(cut(start), cut(end)));
      after.push(piece.slice(cut(end)));
      at += piece.length;
    } else {
      const next = at + piece.text.length;
      (next <= start ? before : at >= end ? after : marked).push(piece);
      at = next;
    }
  }
  return (
    <>
      {draw(before)}
      <span className="sbk-data-table__match">{draw(marked)}</span>
      {draw(after)}
    </>
  );
}
