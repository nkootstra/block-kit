import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { resolveEmoji } from "./lookup";
import { splitTypedEmoji } from "./typed";

interface SourceEmoji {
  unified: string;
  short_names: string[];
  skin_variations?: Record<string, { unified: string }>;
}
const source: SourceEmoji[] = JSON.parse(
  readFileSync(createRequire(import.meta.url).resolve("emoji-datasource/emoji.json"), "utf8"),
);
const typed = (unified: string) =>
  String.fromCodePoint(...unified.split("-").map((code) => Number.parseInt(code, 16)));

/** What the text becomes: its strings, and each emoji as its shortcode. */
const read = (text: string) =>
  splitTypedEmoji(text).map((piece) =>
    typeof piece === "string"
      ? piece
      : [
          `:${piece.name}:${piece.skinTone ? `:skin-tone-${piece.skinTone}:` : (piece.tones ?? "")}`,
        ],
  );

describe("splitTypedEmoji", () => {
  // The characters of extra/fidelity/text-object/unicode-emoji, with the names Slack gives them.
  it.each([
    ["🚀 Release", [[":rocket:"], " Release"]],
    ["✅ Build", [[":white_check_mark:"], " Build"]],
    ["⚠️ Two", [[":warning:"], " Two"]],
    ["👍🏽 Approved", [[":+1::skin-tone-4:"], " Approved"]],
    ["🕒 Finished", [[":clock3:"], " Finished"]],
    ["🎉 Celebrate", [[":tada:"], " Celebrate"]],
  ])("finds the emoji in %j", (text, pieces) => {
    expect(read(text)).toEqual(pieces);
  });

  it("finds every emoji of emoji-datasource, in every single skin tone, as its own image", () => {
    const wrong: string[] = [];
    let checked = 0;
    for (const { unified, short_names, skin_variations = {} } of source) {
      // A skin tone on its own is a swatch, not something to draw in place of the character.
      if (short_names[0]?.startsWith("skin-tone-")) continue;
      const single = Object.entries(skin_variations).filter(([tones]) => !tones.includes("-"));
      for (const code of [unified, ...single.map(([, variant]) => variant.unified)]) {
        checked++;
        const [piece, ...rest] = splitTypedEmoji(typed(code));
        const image =
          piece && typeof piece !== "string" && resolveEmoji(piece.name, piece.skinTone, undefined);
        if (rest.length > 0 || !image || image.kind !== "unicode")
          wrong.push(`${code}: not one emoji`);
        else if (image.unified !== code.toLowerCase()) wrong.push(`${code}: ${image.unified}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(checked).toBeGreaterThan(3000);
  });

  it("keeps the characters each emoji was typed with", () => {
    const text = "a👍🏽b ⚠️ 🇳🇱👩‍💻 1️⃣ ❤️‍🔥 c";
    const pieces = splitTypedEmoji(text);
    expect(pieces.filter((piece) => typeof piece !== "string")).toHaveLength(6);
    expect(pieces.map((p) => (typeof p === "string" ? p : p.text)).join("")).toBe(text);
  });

  it("finds emoji against letters and against each other", () => {
    expect(read("ab✅cd")).toEqual(["ab", [":white_check_mark:"], "cd"]);
    expect(read("🎉🎉")).toEqual([[":tada:"], [":tada:"]]);
    expect(read("🇳🇱🇧🇪")).toEqual([[":flag-nl:"], [":flag-be:"]]);
  });

  it("leaves a skin tone after an emoji that has none", () => {
    expect(read("🎉🏽")).toEqual([[":tada:"], "🏽"]);
  });

  it("finds a joined emoji typed without its variation selectors", () => {
    expect(read("❤\u200d🔥")).toEqual([[":heart_on_fire:"]]);
  });

  it.each([
    ["digits and signs", "#1 * 42"],
    ["signs without an emoji selector", "© 2026 Ada™"],
    ["an emoji with the text selector", "✅\ufe0e ⚠\ufe0e"],
    ["a toned emoji with the text selector", "👍🏽\ufe0e"],
    ["a joined emoji with the text selector", "👩‍💻\ufe0e"],
    ["a lone skin tone", "🏽"],
    ["an unpaired regional indicator", "🇳"],
    ["a flag that isn't one", "🇽🇽"],
    ["a couple in one tone where only two tones exist", "👨🏽‍❤️‍👨"],
    ["a shortcode", ":tada:"],
    ["nothing", ""],
  ])("leaves %s as text", (_, text) => {
    expect(splitTypedEmoji(text).join("")).toBe(text);
    expect(splitTypedEmoji(text).every((piece) => typeof piece === "string")).toBe(true);
  });

  // The lines of extra/fidelity/text-object/bare-emoji.
  describe("characters that Unicode counts as text unless U+FE0F follows", () => {
    const characters = [..."©®™❤⚠☎✔☀ℹ▶↔♻‼"];
    const drawn = (selector: string) =>
      characters.filter((char) => typeof splitTypedEmoji(char + selector)[0] !== "string");

    it("are emoji, except ©, ® and ™", () => {
      expect(drawn("")).toEqual([..."❤⚠☎✔☀ℹ▶↔♻‼"]);
      expect(read("© ❤")).toEqual(["© ", [":heart:"]]);
    });

    it("are all emoji with U+FE0F and all text with U+FE0E", () => {
      expect(drawn("\ufe0f")).toEqual(characters);
      expect(drawn("\ufe0e")).toEqual([]);
    });

    it("are every such character of the emoji set, except ©, ® and ™", () => {
      const bare = source
        .filter(({ unified }) => /^[^-]+-FE0F$/.test(unified))
        .map(({ unified }) => typed(unified.replace("-FE0F", "")));
      expect(bare.length).toBeGreaterThan(200);
      expect(bare.filter((char) => typeof splitTypedEmoji(char)[0] === "string")).toEqual([
        "©",
        "®",
        "™",
      ]);
    });
  });

  // extra/fidelity/text-object/emoji-sequences, a quirk of Slack's.
  it("finds two people with a skin tone each as the pair without tones, then the tones", () => {
    expect(read("👩🏽‍🤝‍👨🏿")).toEqual([[":man_and_woman_holding_hands::skin-tone-4-6:"]]);
  });

  it("finds every pair of emoji-datasource in two skin tones that way", () => {
    const tones = ["1F3FB", "1F3FC", "1F3FD", "1F3FE", "1F3FF"];
    let checked = 0;
    for (const { short_names, skin_variations = {} } of source) {
      for (const [key, { unified }] of Object.entries(skin_variations)) {
        if (!key.includes("-")) continue;
        checked++;
        const [one, two] = key.split("-").map((tone) => tones.indexOf(tone) + 2);
        expect(read(typed(unified))).toEqual([[`:${short_names[0]}::skin-tone-${one}-${two}:`]]);
      }
    }
    expect(checked).toBe(295);
  });

  it("converts © and ™ typed with the emoji selector", () => {
    expect(read("©️™️")).toEqual([[":copyright:"], [":tm:"]]);
  });
});
