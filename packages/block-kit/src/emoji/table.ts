import { LEGACY_ALIASES } from "./aliases";
import { EMOJI } from "./data.generated";

/** The standard emoji by name, and which of them come in skin tones. */
export interface EmojiTable {
  /** Name (aliases like "+1" too) to lowercase codepoints, e.g. "1f44d". */
  names: Map<string, string>;
  /** The codepoints of the emoji that have a variant for every skin tone. */
  toned: Set<string>;
  /** Codepoints without variation selectors to the emoji's first name, e.g. "26a0" to "warning". */
  codes: Map<string, string>;
}

/** Reads the generated table: a line per emoji, `<codepoints>[*] <name> [<name>...]`, `*` for skin tones. */
export function unpackEmoji(packed: string): EmojiTable {
  const names = new Map<string, string>();
  const toned = new Set<string>();
  const codes = new Map<string, string>();
  for (const line of packed.split("\n")) {
    const [code, ...own] = line.split(" ") as [string, ...string[]];
    const hasTones = code.endsWith("*");
    const unified = hasTones ? code.slice(0, -1) : code;
    if (hasTones) toned.add(unified);
    for (const name of own) names.set(name, unified);
    codes.set(unified.replaceAll("-fe0f", ""), own[0] as string);
  }
  return { names, toned, codes };
}

let table: EmojiTable | undefined;

/** The emoji table, unpacked the first time an emoji is looked up, so importing it costs nothing. */
export function emojiTable(): EmojiTable {
  if (!table) {
    table = unpackEmoji(EMOJI);
    for (const [name, unified] of Object.entries(LEGACY_ALIASES)) table.names.set(name, unified);
  }
  return table;
}
