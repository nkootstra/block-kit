import type { MrkdwnElement, PlainTextElement } from "@slack/types";
import { drawEmoji } from "./emoji/EmojiText";
import { Mrkdwn } from "./Mrkdwn";

export type TextObject = PlainTextElement | MrkdwnElement;

export interface TextProps {
  text: TextObject;
  /** Pixel size for emoji images. Defaults to 22 (Slack's inline size at 15px text). */
  emojiSize?: number;
}

/**
 * Renders a Block Kit text object. Anything that isn't one (a missing text, or a `text` that isn't a
 * string) renders nothing.
 */
export function Text({ text, emojiSize = 22 }: TextProps) {
  if (typeof text !== "object" || text === null || typeof text.text !== "string") return null;
  if (text.type === "mrkdwn") {
    return <Mrkdwn text={text.text} verbatim={text.verbatim} emojiSize={emojiSize} />;
  }

  // plain_text draws `:name:` shortcodes and typed emoji as images; `emoji: false` opts out.
  const emoji = (text as PlainTextElement).emoji ?? true;
  if (!emoji) return <span className="sbk-plain-text">{text.text}</span>;

  return <span className="sbk-plain-text">{drawEmoji(text.text, emojiSize)}</span>;
}
