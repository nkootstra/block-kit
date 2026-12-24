import { SKIN_TONE_MODIFIERS } from "./skinTone";
import { emojiTable } from "./table";

/** An emoji typed as a character, by its shortcode's name. */
export interface TypedEmoji {
  name: string;
  /** 2-6, as in Slack's `skin-tone-N`. */
  skinTone?: number;
  /** The skin tones of two people as Slack shows them, `:skin-tone-4-6:`, in text after the image. */
  tones?: string;
  /** The characters as typed. */
  text: string;
}

/** Every emoji has one of these in it, so text without them skips the search and the table. */
const MAYBE_EMOJI = /[\ufe0f\u20e3\u200d\p{Regional_Indicator}\p{Extended_Pictographic}]/u;

/**
 * The characters of the emoji set that Slack leaves as text unless U+FE0F follows.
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
/** Two people or hands, each with a skin tone of their own: the first and the last picture. */
const TWO_TONES = /^[^-]+-(1f3f[b-f])-200d-(?:.*-)?[^-]+-(1f3f[b-f])$/;
/** Those whose emoji without tones is a character of its own, by their codepoints without tones. */
const PAIRS: Record<string, string> = {
  "1f469-200d-1f91d-200d-1f468": "1f46b",
  "1f468-200d-1f91d-200d-1f468": "1f46c",
  "1f469-200d-1f91d-200d-1f469": "1f46d",
  "1f9d1-200d-2764-200d-1f48b-200d-1f9d1": "1f48f",
  "1f9d1-200d-2764-200d-1f9d1": "1f491",
  "1faf1-200d-1faf2": "1f91d",
};
const withoutSelectors = (unified: string) => unified.replaceAll("-fe0f", "");

/** The standard emoji `text` is, or null when Slack has no single shortcode for it. */
function typedEmoji(text: string): TypedEmoji | null {
  const { codes, names, toned } = emojiTable();
  const codepoints = Array.from(text, (char) =>
    (char.codePointAt(0) as number).toString(16).padStart(4, "0"),
  );
  const typed = withoutSelectors(codepoints.join("-"));
  const pair = TWO_TONES.exec(typed);
  if (pair) return typedPair(typed, pair, text);
  const modifier = typed.match(TONES)?.[0].slice(1);
  const name = codes.get(typed.replace(TONES, ""));
  if (name === undefined) return null;
  const unified = names.get(name) as string;
  if (!modifier) return TEXT_MARKS.includes(text) ? null : { name, text };
  if (!toned.has(unified)) return null;
  return { name, skinTone: slackTone(modifier), text };
}

const slackTone = (modifier: string) => SKIN_TONE_MODIFIERS.indexOf(modifier) + 2;

/**
 * Two people with a skin tone each. Slack has images for them, but this is a quirk of its own: it
 * draws the pair without tones and shows the tones as text after it
 * (extra/fidelity/text-object/emoji-sequences).
 */
function typedPair(typed: string, [, first, last]: RegExpExecArray, text: string) {
  const [one, two] = [slackTone(first as string), slackTone(last as string)];
  const untoned = typed.replace(TONES, "");
  const whole = PAIRS[untoned];
  // Such a pair in one tone is that character with one modifier, not two people joined.
  if (whole ? one === two : !/-(?:1f91d|2764)-/.test(untoned)) return null;
  const name = emojiTable().codes.get(whole ?? untoned);
  return name === undefined ? null : { name, tones: `:skin-tone-${one}-${two}:`, text };
}

/**
 * Splits the text of a `mrkdwn`, `plain_text` or `markdown` object at the emoji typed in it as
 * characters, which Slack shows as its own images there (extra/fidelity/text-object/unicode-emoji and
 * emoji-sequences). In rich text and tables it leaves them as characters (extra/rich-text/typed-emoji,
 * extra/fidelity/table/typed-emoji). The pieces' texts joined are the text as it was.
 */
export function splitTypedEmoji(text: string): Array<string | TypedEmoji> {
  if (!MAYBE_EMOJI.test(text)) return text ? [text] : [];
  const pieces: Array<string | TypedEmoji> = [];
  let from = 0;
  for (const match of text.matchAll(EMOJI)) {
    const emoji = typedEmoji(match[0]);
    if (!emoji) continue;
    if (match.index > from) pieces.push(text.slice(from, match.index));
    pieces.push(emoji);
    from = match.index + match[0].length;
  }
  if (from < text.length) pieces.push(text.slice(from));
  return pieces;
}
