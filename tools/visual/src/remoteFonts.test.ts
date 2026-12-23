import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import { ROOT } from "./paths";
import { fontProblem } from "./remoteFonts";

const lato = new Uint8Array(
  await Bun.file(
    join(ROOT, "packages/block-kit/fonts/block-kit-text-latin-regular.woff2"),
  ).arrayBuffer(),
);

describe("fontProblem", () => {
  it("accepts a whole font", () => {
    expect(fontProblem(lato)).toBeUndefined();
  });

  it("refuses a font that stops early", () => {
    expect(fontProblem(lato.slice(0, 5000))).toBe(
      `only 5000 of the font's ${lato.length} bytes arrived`,
    );
  });

  it("refuses a page sent instead of a font, and an empty answer", () => {
    expect(fontProblem(Buffer.from("<!doctype html><title>Sign in</title>"))).toBe(
      "not a WOFF font",
    );
    expect(fontProblem(new Uint8Array())).toBe("not a WOFF font");
  });
});
