import type { MrkdwnElement, PlainTextElement } from "@slack/types";
import { Fragment, type ReactNode } from "react";
import { useBlockKitConfig } from "../context";
import { BREAKS, drawBreaks, trimBreaks } from "../lineBreaks";
import type { DrawnNode } from "../textLimits";
import { asString } from "../payloadValues";
import { parsePlainTextEmoji } from "../parser";
import { storeMrkdwn, storeText } from "../parser/parse";
import { RestText } from "../RestText";
import { Emoji, InlineEmoji } from "./Emoji";
import { isEmojiIn, resolveEmoji } from "./lookup";
import { splitTypedEmoji, type TypedEmoji } from "./typed";

/** Slack's emoji sizes: 22px in 15px text, 16px in 13px text (a context block, a button). */
export const EMOJI_SIZE = 22;
export const SMALL_EMOJI_SIZE = 16;

/**
 * Text with the emoji typed in it as characters drawn as Slack's images, and everything else,
 * shortcodes included, as it is. Text without emoji comes back as the same string.
 */
export function drawTypedEmoji(text: string, size = EMOJI_SIZE): ReactNode {
  const pieces = splitTypedEmoji(text);
  if (pieces.every((piece) => typeof piece === "string")) return text;
  return pieces.map((piece, i) => (
    <Fragment key={i}>{typeof piece === "string" ? piece : drawPiece(piece, size)}</Fragment>
  ));
}

function drawPiece({ tones, text, ...emoji }: TypedEmoji, size: number): ReactNode {
  if (!tones) return <InlineEmoji {...emoji} text={text} size={size} />;
  return (
    <span data-text={text}>
      <InlineEmoji {...emoji} size={size} />
      {tones}
    </span>
  );
}

/**
 * Plain text with its line breaks drawn, as Slack's `p-plain_text_element` does: one starts a new line,
 * and more in a row leave gaps of 8px (extra/fidelity/text-object/plain-line-breaks). `draw` renders the
 * text of each line.
 */
export function drawLines(text: string, draw: (line: string) => ReactNode): ReactNode {
  if (!text.includes("\n")) return draw(text);
  return text
    .split(BREAKS)
    .map((part, i, parts) => (
      <Fragment key={i}>
        {i % 2 === 0 ? draw(part) : drawBreaks(part, { starts: i === 1 && parts[0] === "" })}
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
  draw?: (text: string) => ReactNode,
): ReactNode {
  return <EmojiText text={text} size={size} draw={draw} />;
}

/**
 * {@link drawEmoji} as a component, which knows the custom emoji. A `:name:` that isn't an emoji is
 * one piece with the text around it: the browser places the letters of separate pieces a little
 * differently than Slack's (extra/fidelity/markdown/heading-marks).
 */
function EmojiText({
  text,
  size,
  draw = (value) => drawTypedEmoji(value, size),
}: {
  text: string;
  size: number;
  draw?: (text: string) => ReactNode;
}) {
  const { custom } = useBlockKitConfig().emoji;
  return drawEmojiNodes(parsePlainTextEmoji(text, isEmojiIn(custom)), size, draw);
}

/** The nodes of a plain text: its text and emoji, and what an attachment cuts off. */
export function drawEmojiNodes(
  nodes: DrawnNode[],
  size: number,
  draw: (text: string) => ReactNode,
): ReactNode {
  return nodes.map((node, i) => (
    <Fragment key={i}>
      {node.type === "emoji" ? (
        <Emoji name={node.name} skinTone={node.skinTone} size={size} />
      ) : node.type === "rest" ? (
        <RestText shown={node.shown && draw(node.shown.value)}>
          {drawEmojiNodes(node.children, size, draw)}
        </RestText>
      ) : node.type === "text" ? (
        draw(node.value)
      ) : null}
    </Fragment>
  ));
}

/**
 * The label of a control: a `plain_text` object's text, cut by `cut`, with its emoji at `size`.
 * `emoji: false` keeps the characters as they are, line breaks too, as it does in any other plain text.
 */
export function drawLabel(
  text: PlainTextElement | undefined,
  size: number,
  cut: (text: string) => string = (value) => value,
): ReactNode {
  const value = cut(asString(text?.text) ?? "");
  if (text?.emoji === false) return value;
  return drawEmoji(trimBreaks(value), size, (part) =>
    drawLines(part, (line) => drawTypedEmoji(line, size)),
  );
}

/** The shortcode Slack writes for a typed emoji, e.g. `:+1::skin-tone-4:`. */
function shortcodeOf({ name, skinTone, tones = "" }: TypedEmoji): string {
  return `:${name}:${skinTone ? `:skin-tone-${skinTone}:` : tones}`;
}

/**
 * A text's pieces where Slack shows shortcodes as text. `emoji: false` keeps the characters, and so
 * does an emoji without a shortcode in our table; no recording shows either.
 */
function shortcodePieces(text: PlainTextElement | undefined): Array<string | TypedEmoji> {
  const value = asString(text?.text) ?? "";
  return text?.emoji === false ? [value] : splitTypedEmoji(value);
}

/**
 * A `plain_text` object's text with the emoji typed in it as shortcodes, for an attribute: a text
 * field's placeholder, and the name a screen reader gets for a select or a container
 * (extra/modal/typed-emoji, extra/actions/typed-emoji).
 */
export function shortcodeText(text: PlainTextElement | undefined): string | undefined {
  if (asString(text?.text) === undefined) return undefined;
  return shortcodePieces(text)
    .map((piece) => (typeof piece === "string" ? piece : shortcodeOf(piece)))
    .join("");
}

/**
 * The text as it was typed, for the `data-text` of an element that shows {@link shortcodeText}, so
 * what reads the text back gets the characters: a confirm dialog's title and buttons
 * (extra/actions/typed-emoji@asks) and a container's title
 * (extra/fidelity/text-object/emoji-in-blocks). Undefined when nothing was replaced.
 */
export function typedText(text: PlainTextElement | undefined): string | undefined {
  const value = asString(text?.text);
  return value === shortcodeText(text) ? undefined : value;
}

/**
 * A text object as Slack stores it, which the question in the selection dialog shows as it is: with
 * shortcodes for typed emoji, `&`, `<` and `>` escaped, and the markup of `mrkdwn`
 * (extra/actions/multi-confirm-marks, extra/actions/multi-confirm-ampersands).
 */
export function storedText(text: PlainTextElement | MrkdwnElement | undefined): string {
  const value = asString(text?.text) ?? "";
  if (text?.type !== "mrkdwn") return storeText(shortcodeText(text) ?? "");
  return splitTypedEmoji(storeMrkdwn(value, { verbatim: text.verbatim }))
    .map((piece) => (typeof piece === "string" ? piece : shortcodeOf(piece)))
    .join("");
}

/**
 * A `plain_text` object's text with its `:name:` shortcodes as characters, for where Slack draws no
 * images: the placeholder on the button of a select without search
 * (extra/fidelity/static-select/no-search-long). A name that isn't a standard emoji stays as typed.
 */
export function characterText(
  text: PlainTextElement | undefined,
  custom: Record<string, string> | undefined,
): string | undefined {
  const value = asString(text?.text);
  if (value === undefined || text?.emoji === false) return value;
  return parsePlainTextEmoji(value, isEmojiIn(custom))
    .map((node) => {
      if (node.type !== "emoji") return node.value;
      const emoji = resolveEmoji(node.name, node.skinTone, custom);
      if (emoji?.kind === "unicode")
        return String.fromCodePoint(...emoji.unified.split("-").map((hex) => parseInt(hex, 16)));
      return `:${node.name}:${node.skinTone ? `:skin-tone-${node.skinTone}:` : ""}`;
    })
    .join("");
}
