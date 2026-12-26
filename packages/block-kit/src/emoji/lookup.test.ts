import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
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

describe("the license notice", () => {
  // The MIT license asks that the notice goes with every copy of the table.
  it("has emoji-datasource's copyright and license, word for word", () => {
    const license = readFileSync(
      createRequire(import.meta.url).resolve("emoji-datasource/LICENSE"),
      "utf8",
    );
    const notices = readFileSync(
      join(import.meta.dirname, "../../THIRD-PARTY-NOTICES.txt"),
      "utf8",
    );
    expect(notices).toContain(license.trim());
  });
});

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

// emoji.list of the Slack API lists an alias as "alias:<name>". What Slack draws for an alias that
// leads nowhere, or with a skin tone, isn't recorded.
describe("resolveEmoji with aliases", () => {
  const PARROT = "https://example.com/parrot.gif";
  const parrot = { kind: "custom", url: PARROT };
  const resolve = (name: string, custom: Record<string, string>, skinTone?: number) =>
    resolveEmoji(name, skinTone, custom);

  it("follows an alias to a standard emoji", () => {
    expect(resolve("shipit", { shipit: "alias:rocket" })).toEqual(unicode("1F680"));
  });

  it("follows an alias to a custom emoji", () => {
    expect(resolve("dance", { dance: "alias:parrot", parrot: PARROT })).toEqual(parrot);
  });

  it("follows a chain of aliases to its end", () => {
    const custom = { "our-ship": "alias:shipit", shipit: "alias:launch", launch: "alias:rocket" };
    expect(resolve("our-ship", custom)).toEqual(unicode("1F680"));
    expect(resolve("our-ship", { ...custom, launch: "alias:parrot", parrot: PARROT })).toEqual(
      parrot,
    );
  });

  it("doesn't resolve an alias to a name that doesn't exist", () => {
    expect(resolve("shipit", { shipit: "alias:squirrel" })).toBeNull();
    expect(resolve("shipit", { shipit: "alias:" })).toBeNull();
    expect(resolve("shipit", { shipit: "alias:constructor" })).toBeNull();
  });

  it("doesn't resolve a circle of aliases", () => {
    const custom = {
      shipit: "alias:launch",
      launch: "alias:liftoff",
      liftoff: "alias:shipit",
      "our-ship": "alias:launch",
      self: "alias:self",
    };
    for (const name of Object.keys(custom)) expect(resolve(name, custom)).toBeNull();
  });

  it("draws an alias in the skin tone asked for", () => {
    expect(resolve("hello", { hello: "alias:wave" }, 4)).toEqual(unicode("1F44B-1F3FD"));
    expect(resolve("shipit", { shipit: "alias:rocket" }, 4)).toEqual(unicode("1F680"));
    expect(resolve("dance", { dance: "alias:parrot", parrot: PARROT }, 4)).toEqual(parrot);
  });

  it("draws an alias to an emoji with a skin tone in that tone, unless another is asked for", () => {
    const custom = { hello: "alias:wave::skin-tone-4", hi: "alias:hello" };
    expect(resolve("hello", custom)).toEqual(unicode("1F44B-1F3FD"));
    expect(resolve("hi", custom)).toEqual(unicode("1F44B-1F3FD"));
    expect(resolve("hello", custom, 2)).toEqual(unicode("1F44B-1F3FB"));
  });

  it("draws an alias with a standard emoji's name as what it points at", () => {
    expect(resolve("tada", { tada: "alias:rocket" })).toEqual(unicode("1F680"));
    expect(resolve("tada", { tada: "alias:parrot", parrot: PARROT })).toEqual(parrot);
  });

  it("draws the standard emoji when an alias with its name leads nowhere", () => {
    expect(resolve("tada", { tada: "alias:squirrel" })).toEqual(unicode("1F389"));
    expect(resolve("tada", { tada: "alias:tada" })).toEqual(unicode("1F389"));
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
    expect(new URL(defaultEmojiImageUrl("2640-fe0f")).pathname).toBe(
      "/npm/emoji-datasource-google@16.0.0/img/google/64/2640-fe0f.png",
    );
  });
});
