/**
 * Gives a system emoji the width and height it has in the references when compare.ts runs on Linux.
 *
 * Where Slack keeps an emoji as a character (a table's cells, `emoji: false`), the system's emoji
 * font draws it. The references were captured on a Mac with two device pixels to a CSS pixel, where
 * Apple's emoji is as wide as the font size, 15px at 15px, and the boxes around it are frozen at
 * that. Linux's Noto Color Emoji is a font of pictures, each 136px wide for a font size of 109px, so
 * an emoji there took 18.7px: it was cut off in the frozen boxes and ours weren't
 * (extra/fidelity/data-table/typed-emoji).
 *
 * The font also says how high a line with an emoji is where the line height is `normal`, as on a
 * button. Slack's label is frozen 17px high there, and ours came out 16px, half a pixel too low in
 * the button (extra/fidelity/text-object/emoji-false).
 *
 * The rule below scales the font by the inverse of its own numbers and gives it the height of
 * Apple's, on both sides alike. Only the emoji changes, so a wrong character, font size or place of
 * ours still shows. It joins
 * the family `appleLogo`, which both Slack's font stack and ours name right before the system's.
 *
 * A character that is text until U+FE0F follows it (⚠, ❤) has the same code either way, so that rule
 * can't have it. It is in a second family, which `useSelectorEmoji` gives to the elements that only
 * have such characters drawn as emoji: a data table's cell with ⚠️ lost its last letter otherwise
 * (extra/fidelity/data-table/emoji-column-widths).
 */

import type { Page } from "playwright";

/** What the references record: an emoji is one font size wide. */
const RECORDED_EM = 1;

/**
 * How far an emoji's line reaches above and below its baseline, in the font's units: the `hhea`
 * table of Apple Color Emoji 22.0d3e2 (macOS 27.0.1). The container can't read that font. The label
 * of emoji-false is as high as these numbers make it, which emojiWidth.browser.ts measures again.
 */
const APPLE = { ascent: 800, descent: 250, unitsPerEm: 800 };

const FAMILY = "Noto Color Emoji";

/** The family with the characters that are text by default. */
const SELECTOR_FAMILY = "sbk-selector-emoji";

/**
 * How wide an emoji is in a font of pictures, and the font size its pictures are for, both in
 * pixels. Throws on any other font, and on one whose emoji aren't all as wide.
 */
export function emojiPictures(font: Uint8Array): { width: number; size: number } {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  const table = (tag: string) => {
    for (let i = 0; i < view.getUint16(4); i++) {
      const record = 12 + i * 16;
      if (String.fromCharCode(...font.subarray(record, record + 4)) === tag)
        return view.getUint32(record + 8);
    }
    throw new Error(`The emoji font has no ${tag} table, so it isn't a font of pictures`);
  };
  const [locations, pictures] = [table("CBLC"), table("CBDT")];
  if (view.getUint32(locations + 4) !== 1)
    throw new Error("The emoji font has pictures for more than one font size");
  // The one BitmapSize record: where its lists of glyphs are, how many, and its font size.
  const size = view.getUint8(locations + 8 + 44);
  const lists = locations + view.getUint32(locations + 8);
  const widths = new Set<number>();
  for (let i = 0; i < view.getUint32(locations + 8 + 8); i++) {
    const [first, last] = [view.getUint16(lists + i * 8), view.getUint16(lists + i * 8 + 2)];
    const list = lists + view.getUint32(lists + i * 8 + 4);
    const [format, picture] = [view.getUint16(list), view.getUint16(list + 2)];
    // Offsets of four or two bytes, to pictures that start with their own height, width, x, y and
    // advance, a byte each.
    if ((format !== 1 && format !== 3) || (picture !== 17 && picture !== 18))
      throw new Error(`The emoji font lists its pictures in a way this can't read: ${format}`);
    const offset = (n: number) =>
      format === 1 ? view.getUint32(list + 8 + n * 4) : view.getUint16(list + 8 + n * 2);
    const data = pictures + view.getUint32(list + 4);
    for (let n = 0; n <= last - first; n++)
      if (offset(n + 1) > offset(n)) widths.add(view.getUint8(data + offset(n) + 4));
  }
  if (widths.size !== 1)
    throw new Error(`The emoji font's pictures have ${widths.size} widths instead of one`);
  return { width: [...widths][0]!, size };
}

/**
 * The characters that are emoji by themselves, or with `textByDefault` every one that can be. Never
 * the digits, `#` and `*`, which are text in a keycap too.
 */
function emojiRanges(textByDefault: boolean): string {
  const drawn = textByDefault ? /^\p{Emoji}$/u : /^\p{Emoji_Presentation}$/u;
  const ranges: string[] = [];
  let start = 0;
  for (let code = 0x80; code <= 0x1ffff; code++) {
    const emoji = drawn.test(String.fromCodePoint(code));
    if (emoji && !start) start = code;
    if (!emoji && start) {
      ranges.push(`U+${start.toString(16)}-${(code - 1).toString(16)}`);
      start = 0;
    }
  }
  // What joins several into one: without these, 👩‍💻 is drawn as two emoji.
  return [...ranges, "U+200d", "U+fe0f", "U+e0020-e007f"].join(",");
}

/** The rules for an emoji font with these pictures. */
export function emojiFace({ width, size }: { width: number; size: number }): string {
  const adjust = ((RECORDED_EM * size) / width) * 100;
  // `size-adjust` scales these two as well, so they are given for the font as it was.
  const [ascent, descent] = [APPLE.ascent, APPLE.descent].map(
    (units) => ((units / APPLE.unitsPerEm) * 100 * width) / size,
  );
  // No weight of its own, like Slack's `appleLogo`: one for all weights would lose to that one.
  const face = (family: string, textByDefault: boolean) =>
    `@font-face { font-family: ${family}; src: local("${FAMILY}"); size-adjust: ${adjust}%; ascent-override: ${ascent}%; descent-override: ${descent}%; line-gap-override: 0%; unicode-range: ${emojiRanges(textByDefault)}; }`;
  return face("appleLogo", false) + face(SELECTOR_FAMILY, true);
}

/** The file of the system's emoji font. */
function emojiFile(): string {
  const found = Bun.spawnSync(["fc-match", "-f", "%{family}\n%{file}", FAMILY]).stdout.toString();
  const [family, file] = found.split("\n");
  if (family !== FAMILY || !file)
    throw new Error(
      `The comparison on Linux needs the font ${FAMILY}: run it in the Playwright image, as CI does (README.md)`,
    );
  return file;
}

/**
 * Puts the second family first in the elements with an emoji that is text by default, such as ⚠️,
 * 👩‍⚕️ or ☝🏽. An element that also has one as text (a bare ⚠) keeps its fonts, as the family would draw
 * that as an emoji too. Runs on both sides alike and may run again after the page changed.
 */
export async function useSelectorEmoji(page: Page, platform: string): Promise<void> {
  if (platform !== "linux") return;
  await page.evaluate(async (family) => {
    const textByDefault = /(?![#*\d\p{Emoji_Presentation}])\p{Emoji}/u;
    const asText = /^\p{Emoji}\u{FE0E}?$/u;
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    const found: Array<{ el: HTMLElement; fonts: string }> = [];
    for (const el of document.body.querySelectorAll<HTMLElement>("*")) {
      const text = [...el.childNodes].map((n) => (n instanceof Text ? n.data : "\n")).join("");
      if (!textByDefault.test(text)) continue;
      const characters = [...segmenter.segment(text)]
        .map(({ segment }) => segment)
        .filter((segment) => textByDefault.test(segment));
      const own = getComputedStyle(el).fontFamily.replace(`${family}, `, "");
      // One with a bare character says its own fonts too, or it would inherit the family.
      const bare = characters.some((character) => asText.test(character));
      found.push({ el, fonts: bare ? own : `${family}, ${own}` });
    }
    for (const { el, fonts } of found) el.style.fontFamily = fonts;
    if (found.length > 0) await document.fonts.load(`15px ${family}`, "⚠️");
  }, SELECTOR_FAMILY);
}

/** The rules for this computer. Only Linux gets one: a Mac draws the references' own emoji font. */
export async function emojiWidth(platform: string): Promise<string> {
  if (platform !== "linux") return "";
  return emojiFace(emojiPictures(await Bun.file(emojiFile()).bytes()));
}
