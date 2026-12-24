import { describe, expect, it } from "bun:test";
import { LAUNCH_OPTIONS, launchOptions } from "./launch";

describe("launchOptions", () => {
  it("turns font hinting off by default, as the required comparison draws", () => {
    expect(LAUNCH_OPTIONS.args).toContain("--font-render-hinting=none");
    expect(launchOptions().args).toContain("--font-render-hinting=none");
  });

  // The hinting-on comparison draws with full hinting, headless Chromium's default.
  it("leaves Chromium's own font hinting on when asked, and keeps the rest", () => {
    const hinted = launchOptions({ hinting: true });
    expect(hinted.args?.filter((arg) => arg.includes("font-render-hinting"))).toEqual([]);
    expect(hinted.args).toContain("--disable-lcd-text");
    expect(hinted.args).toContain("--disable-partial-raster");
    expect(hinted.ignoreDefaultArgs).toEqual(LAUNCH_OPTIONS.ignoreDefaultArgs);
  });
});
