import { describe, expect, it } from "bun:test";
import { PNG } from "pngjs";
import { imageProblem } from "./remoteImages";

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
