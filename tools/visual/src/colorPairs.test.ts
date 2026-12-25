import { describe, expect, it } from "bun:test";
import { PNG } from "pngjs";
import { colorPairKey, findColorPairs } from "./colorPairs";
import type { Box } from "./layout";
import type { Rgb } from "./pad";

const WHITE: Rgb = [255, 255, 255];
const LINE: Rgb = [234, 234, 234];

/** A 60×40 picture of `background` with `boxes` painted on it. */
function picture(boxes: [Box, Rgb][] = [], background = WHITE): PNG {
  const png = new PNG({ width: 60, height: 40 });
  const paint = ({ x, y, width, height }: Box, color: Rgb) => {
    for (let row = y; row < y + height; row++)
      for (let column = x; column < x + width; column++)
        png.data.set([...color, 255], (row * 60 + column) * 4);
  };
  paint({ x: 0, y: 0, width: 60, height: 40 }, background);
  for (const [box, color] of boxes) paint(box, color);
  return png;
}
const box = (x: number, y: number, width: number, height: number): Box => ({ x, y, width, height });

describe("findColorPairs", () => {
  it("finds nothing in equal pictures", () => {
    const line: [Box, Rgb][] = [[box(5, 5, 30, 1), LINE]];
    expect(findColorPairs(picture(line), picture(line))).toEqual([]);
  });

  it("finds a line of one pixel that only Slack draws, with its place and length", () => {
    expect(findColorPairs(picture([[box(11, 3, 1, 34), LINE]]), picture())).toEqual([
      { slack: "#eaeaea", ours: "#ffffff", length: 34, direction: "down", x: 11, y: 3 },
    ]);
    expect(findColorPairs(picture(), picture([[box(0, 39, 60, 1), LINE]]))).toEqual([
      { slack: "#ffffff", ours: "#eaeaea", length: 60, direction: "across", x: 0, y: 39 },
    ]);
  });

  it("counts from 12 pixels", () => {
    const run = (width: number) =>
      findColorPairs(picture([[box(5, 5, width, 1), LINE]]), picture());
    expect(run(11)).toEqual([]);
    expect(run(12)).toMatchObject([{ length: 12 }]);
  });

  it("counts from 4 steps in any one channel", () => {
    const fill = (color: Rgb) => findColorPairs(picture([], color), picture());
    expect(fill([252, 252, 252])).toEqual([]);
    expect(fill([255, 255, 251])).toMatchObject([{ slack: "#fffffb", ours: "#ffffff" }]);
    expect(fill([251, 255, 255])).toMatchObject([{ slack: "#fbffff", ours: "#ffffff" }]);
  });

  it("skips pixels whose colors change along the way, as in a photo or text", () => {
    const stripes = Array.from({ length: 60 * 40 }, (_, i): [Box, Rgb] => {
      const shade = 100 + ((i * 7 + Math.floor(i / 60) * 3) % 60);
      return [box(i % 60, Math.floor(i / 60), 1, 1), [shade, shade, shade]];
    });
    expect(findColorPairs(picture(stripes), picture())).toEqual([]);
  });

  it("doesn't join the end of one row with the start of the next", () => {
    const wrapped: [Box, Rgb][] = [
      [box(52, 5, 8, 1), LINE],
      [box(0, 6, 8, 1), LINE],
    ];
    expect(findColorPairs(picture(wrapped), picture())).toEqual([]);
  });

  it("reports a pair once, where its run is longest", () => {
    const found = findColorPairs(
      picture([
        [box(2, 2, 20, 1), LINE],
        [box(40, 5, 1, 25), LINE],
      ]),
      picture(),
    );
    expect(found).toMatchObject([{ length: 25, direction: "down", x: 40, y: 5 }]);
  });

  it("reports each pair of a run whose color changes on one side", () => {
    const slack = picture([[box(0, 5, 60, 1), LINE]]);
    const ours = picture([[box(30, 5, 30, 1), [200, 200, 200]]]);
    expect(findColorPairs(slack, ours).map(colorPairKey)).toEqual([
      "#eaeaea>#c8c8c8",
      "#eaeaea>#ffffff",
    ]);
  });

  describe("with emoji and images", () => {
    const emoji = box(10, 10, 20, 20);
    const slack = picture([[emoji, [9, 151, 31]]]);
    const ours = picture([[emoji, [21, 154, 42]]]);

    it("skips what lies in an image on both sides", () => {
      expect(findColorPairs(slack, ours)).toHaveLength(1);
      expect(findColorPairs(slack, ours, { slack: [emoji], ours: [emoji] })).toEqual([]);
    });

    it("finds an image only one side has, or has elsewhere", () => {
      expect(findColorPairs(slack, picture(), { slack: [emoji], ours: [] })).toHaveLength(1);
      const elsewhere = [box(35, 10, 20, 20)];
      expect(findColorPairs(slack, picture(), { slack: [emoji], ours: elsewhere })).toHaveLength(1);
    });

    it("still finds what sticks out of it or runs past it", () => {
      const lined = picture([[box(0, 20, 60, 1), LINE]]);
      const images = { slack: [emoji], ours: [emoji] };
      expect(findColorPairs(lined, picture(), images)).toMatchObject([{ length: 30, x: 30 }]);
    });

    it("takes a box partly off the picture, or on part of a pixel, by the pixels it touches", () => {
      const corner = picture([[box(0, 0, 20, 20), LINE]]);
      const off = [box(-5.4, -5.4, 25, 25)];
      expect(findColorPairs(corner, picture(), { slack: off, ours: off })).toEqual([]);
      // Not by those at the other end of the row above.
      const edge = picture([[box(59, 0, 1, 20), LINE]]);
      expect(findColorPairs(edge, picture(), { slack: off, ours: off })).toHaveLength(1);
    });
  });
});
