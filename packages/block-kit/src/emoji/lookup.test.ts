import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { defaultEmojiImageUrl, resolveEmoji } from "./lookup";
import { emojiTable } from "./table";

// data.generated.ts is packed, so what it unpacks to is checked against where it came from.
interface SourceEmoji {
  unified: string;
  short_names: string[];
  has_img_apple: boolean;
  skin_variations?: Record<string, { unified: string; has_img_apple: boolean }>;
}
const source: SourceEmoji[] = JSON.parse(
  readFileSync(createRequire(import.meta.url).resolve("emoji-datasource/emoji.json"), "utf8"),
);
// Slack's skin-tone-2 to skin-tone-6, as emoji-datasource names them.
const TONES = [
  [2, "1F3FB"],
  [3, "1F3FC"],
  [4, "1F3FD"],
  [5, "1F3FE"],
  [6, "1F3FF"],
] as const;

const unicode = (unified: string) => ({ kind: "unicode", unified: unified.toLowerCase() });

describe("resolveEmoji", () => {
  it("resolves every name in emoji-datasource, in every skin tone", () => {
    const wrong: string[] = [];
    let checked = 0;
    const check = (name: string, tone: number | undefined, unified: string) => {
      checked++;
      const got = resolveEmoji(name, tone, undefined);
      if (JSON.stringify(got) !== JSON.stringify(unicode(unified)))
        wrong.push(`${name}, tone ${tone}: ${JSON.stringify(got)}, not ${unified}`);
    };
    for (const { short_names, unified, skin_variations } of source) {
      for (const name of short_names) {
        check(name, undefined, unified);
        // An emoji without tones keeps its own image.
        for (const [tone, key] of TONES)
          check(name, tone, skin_variations?.[key]?.unified ?? unified);
      }
    }
    expect(wrong).toEqual([]);
    // emoji-datasource 16.0.0's 1,972 names, plain and in five tones.
    expect(checked).toBe(11_832);
  });

  it("knows no name emoji-datasource doesn't have, besides Slack's own alias", () => {
    const names = new Set(source.flatMap((emoji) => emoji.short_names));
    const extra = [...emojiTable().names.keys()].filter((name) => !names.has(name));
    expect(extra).toEqual(["simple_smile"]);
    expect(resolveEmoji("simple_smile", undefined, undefined)).toEqual(unicode("1F642"));
  });

  it.each(["not_an_emoji", "", " ", "1f44d", "1f44d*", "constructor", "__proto__"])(
    "doesn't resolve %j",
    (name) => {
      expect(resolveEmoji(name, undefined, undefined)).toBeNull();
    },
  );

  it("resolves a name whatever its case", () => {
    expect(resolveEmoji("ThumbsUp", undefined, undefined)).toEqual(unicode("1F44D"));
  });

  // The two shapes a tone takes: after the first codepoint, and in place of its variation selector.
  it.each([
    ["wave", "1f44b-1f3fd"],
    ["v", "270c-1f3fd"],
    ["male-detective", "1f575-1f3fd-200d-2642-fe0f"],
  ])("draws %s in skin tone 4 as %s", (name, unified) => {
    expect(resolveEmoji(name, 4, undefined)).toEqual({ kind: "unicode", unified });
  });
});

describe("defaultEmojiImageUrl", () => {
  it("asks for an image that exists: Apple's, or Google's for the three Apple's set lacks", () => {
    const images = source.flatMap((emoji) => [
      emoji,
      ...Object.values(emoji.skin_variations ?? {}),
    ]);
    const lacking = images.filter((image) => !image.has_img_apple);
    expect(lacking.map(({ unified }) => unified)).toEqual(["2640-FE0F", "2642-FE0F", "2695-FE0F"]);
    const google = images.filter(({ unified }) =>
      defaultEmojiImageUrl(unified.toLowerCase()).includes("/img/google/"),
    );
    expect(google).toEqual(lacking);
    expect(defaultEmojiImageUrl("2640-fe0f")).toBe(
      "https://cdn.jsdelivr.net/npm/emoji-datasource-google@16.0.0/img/google/64/2640-fe0f.png",
    );
  });
});
