import { SKIN_TONE_MODIFIERS } from "./skinTone";
import { emojiTable } from "./table";

/** An emoji typed as a character, by its shortcode's name. */
export interface TypedEmoji {
  name: string;
  /** 2-6, as in Slack's `skin-tone-N`. */
  skinTone?: number;
  /** The characters as typed. */
  text: string;
}

/** Every emoji has one of these in it, so text without them skips the search and the table. */
const MAYBE_EMOJI = /[\ufe0f\u20e3\u200d\p{Regional_Indicator}\p{Extended_Pictographic}]/u;

/**
 * The characters of the emoji set that Slack leaves as text in a text object unless U+FE0F follows.
 * It draws the others, such as ❤ and ↔ (extra/fidelity/text-object/bare-emoji has ten of them).
 */
const TEXT_MARKS = "©®™";

// A flag, a keycap, or a picture with its skin tone or selector, tags (England's flag) and the
// pictures joined to it. U+FE0E after it asks for the text form: it's matched too, so that no shorter
// emoji is found in its place, and no emoji in the table has it.
const PICTURE = String.raw`(?:\p{Emoji_Modifier_Base}\p{Emoji_Modifier}|\p{Extended_Pictographic}\ufe0f?)`;
const EMOJI = new RegExp(
  String.raw`(?:\p{Regional_Indicator}{2}|[#*0-9]\ufe0f?\u20e3|${PICTURE}(?:[\u{e0020}-\u{e007f}]+|(?:\u200d${PICTURE})*))\ufe0e?`,
  "gu",
);

const TONES = /-(1f3f[b-f])/g;
const withoutSelectors = (unified: string) => unified.replaceAll("-fe0f", "");

/** The standard emoji `text` is, or null when Slack has no single shortcode for it. */
function typedEmoji(text: string, bare: boolean): TypedEmoji | null {
  const { codes, names, toned } = emojiTable();
  const codepoints = Array.from(text, (char) =>
    (char.codePointAt(0) as number).toString(16).padStart(4, "0"),
  );
  const typed = withoutSelectors(codepoints.join("-"));
  const modifier = typed.match(TONES)?.[0].slice(1);
  const name = codes.get(typed.replace(TONES, ""));
  if (name === undefined) return null;
  const unified = names.get(name) as string;
  if (!modifier) {
    // Unicode has ❤ and © as text until U+FE0F says otherwise.
    const isText = codepoints.length === 1 && unified.endsWith("-fe0f");
    return isText && (!bare || TEXT_MARKS.includes(text)) ? null : { name, text };
  }
  // Only an emoji in one tone has a shortcode: two people can each have their own.
  if (!toned.has(unified)) return null;
  return { name, skinTone: SKIN_TONE_MODIFIERS.indexOf(modifier) + 2, text };
}

/**
 * Splits text at the emoji typed in it as characters, which Slack shows as its own images
 * (extra/fidelity/text-object/unicode-emoji; flags, keycaps and joined emoji aren't in it and follow
 * from the image set). The pieces' texts joined are the text as it was.
 * With `bare`, for the text of a `mrkdwn` or `plain_text` object, that includes characters such as ❤
 * without the U+FE0F that makes them emoji. In rich text Slack leaves those as text.
 */
export function splitTypedEmoji(text: string, bare = false): Array<string | TypedEmoji> {
  if (!MAYBE_EMOJI.test(text)) return text ? [text] : [];
  const pieces: Array<string | TypedEmoji> = [];
  let from = 0;
  for (const match of text.matchAll(EMOJI)) {
    const emoji = typedEmoji(match[0], bare);
    if (!emoji) continue;
    if (match.index > from) pieces.push(text.slice(from, match.index));
    pieces.push(emoji);
    from = match.index + match[0].length;
  }
  if (from < text.length) pieces.push(text.slice(from));
  return pieces;
}
