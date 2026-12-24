import type { MrkdwnElement, PlainTextElement } from "@slack/types";
import { drawEmoji } from "./emoji/EmojiText";
import { MrkdwnText } from "./Mrkdwn";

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
export function Text(props: TextProps) {
  return <TextWithEmoji {...props} />;
}

/**
 * The text of a select's, checkbox's or radio button's option, or of a container's subtitle: Slack
 * leaves emoji typed there as characters (extra/modal/typed-emoji@open,
 * extra/fidelity/text-object/emoji-in-blocks).
 */
export function TextKeepingEmoji({ text }: { text: TextObject }) {
  return <TextWithEmoji text={text} typedEmoji={false} />;
}

function TextWithEmoji({
  text,
  emojiSize = 22,
  typedEmoji = true,
}: TextProps & { typedEmoji?: boolean }) {
  if (typeof text !== "object" || text === null || typeof text.text !== "string") return null;
  if (text.type === "mrkdwn") {
    return (
      <MrkdwnText
        text={text.text}
        verbatim={text.verbatim}
        emojiSize={emojiSize}
        typedEmoji={typedEmoji}
      />
    );
  }

  // plain_text draws `:name:` shortcodes and typed emoji as images; `emoji: false` opts out.
  const emoji = (text as PlainTextElement).emoji ?? true;
  if (!emoji) return <span className="sbk-plain-text">{text.text}</span>;

  return (
    <span className="sbk-plain-text">
      {drawEmoji(text.text, emojiSize, typedEmoji ? undefined : (value) => value)}
    </span>
  );
}
