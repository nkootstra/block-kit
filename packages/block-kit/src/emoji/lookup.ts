import { SKIN_TONE_MODIFIERS, withSkinTone } from "./skinTone";
import { emojiTable } from "./table";

export type ResolvedEmoji = { kind: "unicode"; unified: string } | { kind: "custom"; url: string };

/** A skin tone at the end of an alias's name, as in `alias:wave::skin-tone-4`. */
const ALIAS_TONE = /::skin-tone-([2-6])$/;

/**
 * Resolves a `:name:` shortcode to a Unicode codepoint or a workspace custom emoji URL.
 * `custom` entries may point at a URL, or `alias:<name>` to point at another emoji, custom or
 * standard, as emoji.list of the Slack API gives them. A skin tone asked for goes to the emoji the
 * alias ends at. Returns null when the name isn't recognized, or its aliases lead nowhere or in a
 * circle; if one of them has a standard emoji's name, it's that emoji instead.
 */
export function resolveEmoji(
  name: string,
  skinTone: number | undefined,
  custom: Record<string, string> | undefined,
): ResolvedEmoji | null {
  if (typeof name !== "string") return null;
  const { names, toned } = emojiTable();
  let unified: string | undefined;
  let tone = skinTone;
  let current = name;
  const seen = new Set<string>();
  while (!seen.has(current)) {
    seen.add(current);
    unified = names.get(current.toLowerCase()) ?? unified;
    const value: unknown = custom && Object.hasOwn(custom, current) ? custom[current] : undefined;
    if (typeof value !== "string") break;
    if (!value.startsWith("alias:")) return { kind: "custom", url: value };
    current = value.slice("alias:".length);
    const aliasTone = ALIAS_TONE.exec(current);
    if (aliasTone) {
      current = current.slice(0, aliasTone.index);
      tone ||= Number(aliasTone[1]);
    }
  }
  if (!unified) return null;

  // A payload can ask for a tone that isn't one, such as 2.5.
  const modifier = tone && SKIN_TONE_MODIFIERS[tone - 2];
  if (modifier && toned.has(unified))
    return { kind: "unicode", unified: withSkinTone(unified, modifier) };
  return { kind: "unicode", unified };
}

/** Whether a `:name:` is an emoji, standard or in `custom`, for the parsers. */
export const isEmojiIn = (custom: Record<string, string> | undefined) => (name: string) =>
  resolveEmoji(name, undefined, custom) !== null;

/**
 * The `skin-tone-N` (2-6) a rich-text emoji's `unicode` carries, e.g. 4 for `1f44b-1f3fd`; Slack
 * draws the emoji in that tone.
 */
export function skinToneOf(unicode: string | undefined): number | undefined {
  const codepoints = typeof unicode === "string" ? unicode.toLowerCase().split("-") : [];
  const at = SKIN_TONE_MODIFIERS.findIndex((modifier) => codepoints.includes(modifier));
  return at === -1 ? undefined : at + 2;
}

/**
 * ♀, ♂ and ⚕ have no image in the Apple set. Slack draws Google's for them
 * (extra/fidelity/text-object/bare-emoji-all).
 */
const NOT_IN_APPLE = new Set(["2640-fe0f", "2642-fe0f", "2695-fe0f"]);

/** Apple emoji set served from jsDelivr, Slack's own image source for standard emoji. */
export function defaultEmojiImageUrl(unified: string): string {
  const set = NOT_IN_APPLE.has(unified) ? "google" : "apple";
  return `https://cdn.jsdelivr.net/npm/emoji-datasource-${set}@16.0.0/img/${set}/64/${unified}.png`;
}
