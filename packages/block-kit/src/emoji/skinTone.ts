/** Slack's skin-tone-2 to skin-tone-6, lightest first. */
export const SKIN_TONE_MODIFIERS = ["1f3fb", "1f3fc", "1f3fd", "1f3fe", "1f3ff"];

/**
 * The variant of an emoji in a skin tone: the modifier follows the first codepoint, in place of a
 * variation selector there. Every toned emoji in emoji-datasource follows this; the generator
 * checks.
 */
export function withSkinTone(unified: string, modifier: string): string {
  return unified.replace(/^([^-]+)(-fe0f)?/, `$1-${modifier}`);
}
