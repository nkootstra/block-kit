import { describe, expect, it, spyOn } from "bun:test";
import { defaultEmojiImageUrl } from "../../../packages/block-kit/src/emoji/lookup";
import { withSkinTone } from "../../../packages/block-kit/src/emoji/skinTone";
import { emojiTable } from "../../../packages/block-kit/src/emoji/table";
import { PNG } from "pngjs";
import { fetchImage, imageProblem } from "./remoteImages";

const png = PNG.sync.write(new PNG({ width: 40, height: 40 }));

describe("imageProblem", () => {
  it("accepts a whole PNG", () => {
    expect(imageProblem(png)).toBeUndefined();
  });

  it("refuses a PNG cut short anywhere, and one with a changed byte", () => {
    const damaged = Buffer.from(png);
    damaged[50]! ^= 1;
    const bad = [damaged, ...Array.from(png.subarray(8), (_, i) => png.subarray(0, 8 + i))];
    expect(new Set(bad.map(imageProblem))).toEqual(new Set(["a PNG that is cut short or damaged"]));
  });

  it("refuses an image it can't check, and says what to do", () => {
    expect(imageProblem(Buffer.from("GIF89a"))).toBe(
      "not a PNG, the only kind that can be checked: add this kind to imageProblem in tools/visual/src/remoteImages.ts",
    );
  });
});

describe("fetchImage", () => {
  // Fails when the package moves to another version or image set than the one installed here.
  it("has every emoji the package draws without asking the CDN", async () => {
    const { names, toned } = emojiTable();
    const all = [...new Set(names.values())];
    const urls = [...all, ...[...toned].map((e) => withSkinTone(e, "1f3fd"))].map(
      defaultEmojiImageUrl,
    );
    const fetched = spyOn(globalThis, "fetch").mockRejectedValue(new Error("no network"));
    try {
      const log = () => {};
      const images = await Promise.all(
        urls.map((url) => fetchImage(url, { timeout: 1000, pause: 0, log })),
      );
      expect(urls.filter((_, i) => "problem" in images[i]!)).toEqual([]);
      expect(images[0]).toMatchObject({ type: "image/png" });
      expect(fetched).not.toHaveBeenCalled();
    } finally {
      fetched.mockRestore();
    }
    expect(urls.length).toBeGreaterThan(2000);
  });
});
