import { useBlockKitConfig } from "../context";
import { imageUrl } from "../safeUrl";
import { Tooltip } from "../Tooltip";
import { defaultEmojiImageUrl, resolveEmoji } from "./lookup";
import { inlineStyle } from "../inlineStyle";

/** Slack's emoji size in 15px text, where it's as high as its line (base.css). */
const TEXT_SIZE = 22;

export interface EmojiProps {
  /** Shortcode without colons, e.g. `"+1"` or `"basketball"`. */
  name: string;
  /** Fitzpatrick modifier 2-6, as in Slack's `skin-tone-N`. */
  skinTone?: number;
  /** Rendered width/height in px. Defaults to 22, Slack's inline size at 15px text. */
  size?: number;
}

/** An emoji's image and its shortcode with colons, or null for a name that isn't an emoji. */
export function emojiImage(
  name: string,
  skinTone: number | undefined,
  emoji: ReturnType<typeof useBlockKitConfig>["emoji"],
): { src: string; label: string } | null {
  const resolved = resolveEmoji(name, skinTone, emoji.custom);
  if (!resolved) return null;
  // Slack names the tone too, e.g. `:wave::skin-tone-4:`.
  const label =
    resolved.kind === "unicode" && skinTone && skinTone >= 2 && skinTone <= 6
      ? `:${name}::skin-tone-${skinTone}:`
      : `:${name}:`;
  const src =
    resolved.kind === "custom"
      ? resolved.url
      : (emoji.imageUrl ?? defaultEmojiImageUrl)(resolved.unified);
  return { src, label };
}

/** What Slack calls the tones, from skin-tone-2 to skin-tone-6; the last two follow Unicode's names. */
const TONE_NAMES = ["light", "medium-light", "medium", "medium-dark", "dark"];

/** An emoji's name for screen readers, e.g. "white check mark emoji". */
function spokenName(name: string, skinTone = 0): string {
  const tone = TONE_NAMES[skinTone - 2];
  return `${name.replace(/(?<!^)[-_]/g, " ")} emoji${tone ? ` with ${tone} skin tone` : ""}`;
}

/** `:wave::skin-tone-4:`, with or without the outer colons, as a name and a tone. */
export function splitShortcode(shortcode: string): { name: string; skinTone?: number } {
  const [name = "", tone] = shortcode.replace(/^:|:$/g, "").split("::skin-tone-");
  return { name, skinTone: tone ? Number(tone) : undefined };
}

/** Renders a `:name:` shortcode as an image, matching Slack exactly. Unknown names fall back to the literal text. */
export function Emoji(props: EmojiProps) {
  return <InlineEmoji {...props} />;
}

/** {@link Emoji}, which can carry the character it was typed as, for what reads the text back. */
export function InlineEmoji({
  name,
  skinTone,
  size = TEXT_SIZE,
  text,
}: EmojiProps & { text?: string }) {
  const { emoji } = useBlockKitConfig();
  const image = emojiImage(name, skinTone, emoji);
  if (!image) return <>{`:${name}:`}</>;
  const { src, label } = image;
  const inText = size === TEXT_SIZE;

  // Slack's tooltip shows the emoji again, 64px on a white tile, above its shortcode
  // (catalog/rich-text/emoji@hover-emoji-1).
  const tip = (
    <>
      <span className="sbk-tooltip__emoji">
        <img className="sbk-tooltip__emoji-img" src={imageUrl(src)} alt="" draggable={false} />
      </span>
      {label}
    </>
  );

  return (
    <Tooltip label={tip}>
      <span
        className={inText ? "sbk-emoji sbk-emoji--text" : "sbk-emoji"}
        data-text={text}
        {...inlineStyle({ width: size, height: inText ? undefined : size })}
      >
        <img
          className="sbk-emoji__img"
          src={imageUrl(src)}
          alt={label}
          aria-label={spokenName(name, skinTone)}
          draggable={false}
          {...inlineStyle({ width: size, height: size, top: "50%", marginTop: -size / 2 })}
        />
      </span>
    </Tooltip>
  );
}
