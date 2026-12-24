import { describe, expect, it } from "bun:test";
import { emojiFace, emojiPictures, emojiWidth } from "./emojiWidth";

/** The two tables of a font of pictures, for the glyphs 1, 2, 3…, one picture as wide as each width. */
function pictureFont({
  widths,
  size,
  sizes = 1,
}: Record<"size", number> & { widths: number[]; sizes?: number }) {
  const [CBLC, CBDT] = [44, 200];
  const font = new Uint8Array(CBDT + 4 + widths.length * 5);
  const view = new DataView(font.buffer);
  view.setUint16(4, 2);
  for (const [i, [tag, at]] of (
    [
      ["CBLC", CBLC],
      ["CBDT", CBDT],
    ] as const
  ).entries()) {
    font.set(new TextEncoder().encode(tag), 12 + i * 16);
    view.setUint32(12 + i * 16 + 8, at);
  }
  view.setUint32(CBLC + 4, sizes);
  view.setUint32(CBLC + 8, 56); // The lists start after the one size.
  view.setUint32(CBLC + 16, 1);
  view.setUint8(CBLC + 52, size);
  const list = CBLC + 56;
  view.setUint16(list, 1);
  view.setUint16(list + 2, widths.length);
  view.setUint32(list + 4, 8);
  view.setUint16(list + 8, 3);
  view.setUint16(list + 10, 17);
  view.setUint32(list + 12, 4);
  for (let i = 0; i <= widths.length; i++) view.setUint16(list + 16 + i * 2, i * 5);
  widths.forEach((width, i) => font.set([90, 91, 0, 92, width], CBDT + 4 + i * 5));
  return font;
}

describe("emojiPictures", () => {
  it("reads how wide the font's pictures are and the font size they are for", () => {
    expect(emojiPictures(pictureFont({ widths: [125, 125], size: 100 }))).toEqual({
      width: 125,
      size: 100,
    });
  });

  it("refuses a font whose emoji aren't all as wide", () => {
    const font = pictureFont({ widths: [125, 125, 130], size: 100 });
    expect(() => emojiPictures(font)).toThrow("have 2 widths instead of one");
  });

  it("refuses a font with pictures for two font sizes", () => {
    const font = pictureFont({ widths: [125], size: 100, sizes: 2 });
    expect(() => emojiPictures(font)).toThrow("for more than one font size");
  });

  it("refuses a font without pictures, such as one of outlines", () => {
    expect(() => emojiPictures(new Uint8Array(12))).toThrow("has no CBLC table");
  });
});

describe("emojiFace", () => {
  it("scales the emoji to one font size wide, by the font's own numbers", () => {
    expect(emojiFace({ width: 125, size: 100 })).toContain("size-adjust: 80%;");
  });

  it("gives the emoji's line Apple's height at that size", () => {
    const face = emojiFace({ width: 125, size: 100 });
    // 1em above the baseline and 0.3125em below it, each times 1.25 to undo the 80%.
    expect(face).toContain("ascent-override: 125%; descent-override: 39.0625%;");
  });
});

describe("emojiWidth", () => {
  it("adds nothing on a Mac, which has the references' own emoji font", async () => {
    expect(await emojiWidth("darwin")).toBe("");
  });
});
