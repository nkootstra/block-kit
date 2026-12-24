import { SKIN_TONE_MODIFIERS, withSkinTone } from "./skinTone";
import { emojiTable } from "./table";

export type ResolvedEmoji = { kind: "unicode"; unified: string } | { kind: "custom"; url: string };

/**
 * Resolves a `:name:` shortcode to a Unicode codepoint or a workspace custom emoji URL.
 * `custom` entries may point at a URL, or `alias:<name>` to point at another emoji (which may
 * itself be a standard one). Returns null when the name isn't recognized.
 */
export function resolveEmoji(
  name: string,
  skinTone: number | undefined,
  custom: Record<string, string> | undefined,
): ResolvedEmoji | null {
  if (typeof name !== "string") return null;
  if (custom) {
    let current = name;
    const seen = new Set<string>();
    while (Object.hasOwn(custom, current) && !seen.has(current)) {
      seen.add(current);
      const value = custom[current];
      if (typeof value !== "string") break;
      if (value.startsWith("alias:")) {
        current = value.slice("alias:".length);
        continue;
      }
      return { kind: "custom", url: value };
    }
  }

  const { names, toned } = emojiTable();
  const unified = names.get(name.toLowerCase());
  if (!unified) return null;

  // A payload can ask for a tone that isn't one, such as 2.5.
  const modifier = skinTone && SKIN_TONE_MODIFIERS[skinTone - 2];
  if (modifier && toned.has(unified))
    return { kind: "unicode", unified: withSkinTone(unified, modifier) };
  return { kind: "unicode", unified };
}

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
