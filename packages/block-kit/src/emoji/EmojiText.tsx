import type { PlainTextElement } from "@slack/types";
import { Fragment, type ReactNode } from "react";
import { asString } from "../payloadValues";
import { parsePlainTextEmoji } from "../parser";
import { Emoji, InlineEmoji } from "./Emoji";
import { splitTypedEmoji, type TypedEmoji } from "./typed";

/** Slack's emoji sizes: 22px in 15px text, 16px in 13px text (a context block, a button). */
export const EMOJI_SIZE = 22;
export const SMALL_EMOJI_SIZE = 16;

/**
 * Text with the emoji typed in it as characters drawn as Slack's images, and everything else,
 * shortcodes included, as it is. Text without emoji comes back as the same string. `bare` is
 * {@link splitTypedEmoji}'s, for text objects.
 */
export function drawTypedEmoji(text: string, size = EMOJI_SIZE, bare = false): ReactNode {
  return drawPieces(splitTypedEmoji(text, bare), size);
}

/** What {@link splitTypedEmoji} made of a text, drawn; a string when no piece is an emoji. */
export function drawPieces(pieces: Array<string | TypedEmoji>, size: number): ReactNode {
  if (pieces.every((piece) => typeof piece === "string")) return pieces.join("");
  return pieces.map((piece, i) => (
    <Fragment key={i}>
      {typeof piece === "string" ? piece : <InlineEmoji {...piece} size={size} />}
    </Fragment>
  ));
}

/**
 * Whether a link's label is its own URL, which stays as it's written: `https://example.com/✅` keeps
 * its character. A bare `www.` address links to itself with `http://` in front.
 */
export function isOwnUrl(label: string, url: unknown): boolean {
  return label === url || `http://${label}` === url;
}

/**
 * Plain text with both kinds of emoji drawn: typed characters and `:name:` shortcodes. `draw`
 * renders the text in between, for a caller that breaks its lines.
 */
export function drawEmoji(
  text: string,
  size = EMOJI_SIZE,
  draw: (text: string) => ReactNode = (value) => drawTypedEmoji(value, size, true),
): ReactNode {
  return parsePlainTextEmoji(text).map((node, i) => (
    <Fragment key={i}>
      {node.type === "emoji" ? (
        <Emoji name={node.name} skinTone={node.skinTone} size={size} />
      ) : (
        draw(node.value)
      )}
    </Fragment>
  ));
}

/**
 * The label of a control: a `plain_text` object's text, cut by `cut`, with its emoji at `size`.
 * `emoji: false` keeps the characters as they are, as it does in any other plain text.
 */
export function drawLabel(
  text: PlainTextElement | undefined,
  size: number,
  cut: (text: string) => string = (value) => value,
): ReactNode {
  const value = cut(asString(text?.text) ?? "");
  return text?.emoji === false ? value : drawEmoji(value, size);
}
