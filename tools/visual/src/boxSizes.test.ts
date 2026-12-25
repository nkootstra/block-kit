import { describe, expect, it } from "bun:test";
import { sizeDifferences, sizeKey } from "./boxSizes";

const box = (width: number, height: number) => ({ x: 0, y: 0, width, height });
const preview = { dialog: false };

describe("sizeDifferences", () => {
  it("finds a preview that is taller or shorter than Slack's", () => {
    expect(sizeDifferences([box(512, 56.5)], [box(476, 62)], preview)).toEqual([
      { box: "preview", side: "height", slack: 56.5, ours: 62 },
    ]);
    expect(sizeDifferences([box(512, 62)], [box(476, 56.5)], preview).map(sizeKey)).toEqual([
      "preview height 62>56.5",
    ]);
  });

  it("counts from one pixel", () => {
    expect(sizeDifferences([box(512, 40)], [box(512, 40.99)], preview)).toEqual([]);
    expect(sizeDifferences([box(512, 40)], [box(512, 41)], preview)).toHaveLength(1);
  });

  it("leaves out the preview's width, which the playground sets", () => {
    expect(sizeDifferences([box(512, 40)], [box(476, 40)], preview)).toEqual([]);
  });

  it("compares both sides of a dialog and of each popover", () => {
    expect(
      sizeDifferences([box(520, 166.5)], [box(480, 166.5)], { dialog: true }).map(sizeKey),
    ).toEqual(["dialog width 520>480"]);
    expect(
      sizeDifferences(
        [box(512, 40), box(250, 108.1875), box(100, 32)],
        [box(476, 40), box(250, 108), box(98, 30)],
        preview,
      ).map(sizeKey),
    ).toEqual(["popover 2 width 100>98", "popover 2 height 32>30"]);
  });

  it("rounds what the baseline records", () => {
    expect(
      sizeDifferences([box(512, 1757.15625)], [box(476, 1755.140625)], preview).map(sizeKey),
    ).toEqual(["preview height 1757.16>1755.14"]);
  });

  it("leaves a popover only one side has to the pictures", () => {
    expect(sizeDifferences([box(512, 40), box(250, 108)], [box(476, 40)], preview)).toEqual([]);
  });
});
