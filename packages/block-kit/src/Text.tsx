import type { MrkdwnElement, PlainTextElement } from "@slack/types";
import { drawEmoji } from "./emoji/EmojiText";
import { MrkdwnSpan } from "./Mrkdwn";

export type TextObject = PlainTextElement | MrkdwnElement;

export interface TextProps {
  text: TextObject;
  /** Pixel size for emoji images. Defaults to 22 (Slack's inline size at 15px text). */
  emojiSize?: number;
  /**
   * Whether the text takes its direction from its own first letter, whatever the page's, as nearly
   * every text object does in Slack (`dir="auto"`). A container's title and `plain_text` subtitle don't.
   */
  ownDirection?: boolean;
}

/**
 * Renders a Block Kit text object. Anything that isn't one (a missing text, or a `text` that isn't a
 * string) renders nothing.
 */
export function Text({ text, emojiSize = 22, ownDirection = true }: TextProps) {
  if (typeof text !== "object" || text === null || typeof text.text !== "string") return null;
  const dir = ownDirection ? "auto" : undefined;
  if (text.type === "mrkdwn") {
    return <MrkdwnSpan text={text.text} verbatim={text.verbatim} emojiSize={emojiSize} dir={dir} />;
  }

  // plain_text draws `:name:` shortcodes and typed emoji as images; `emoji: false` opts out.
  const emoji = (text as PlainTextElement).emoji ?? true;
  if (!emoji)
    return (
      <span className="sbk-plain-text" dir={dir}>
        {text.text}
      </span>
    );

  return (
    <span className="sbk-plain-text" dir={dir}>
      {drawEmoji(text.text, emojiSize)}
    </span>
  );
}
