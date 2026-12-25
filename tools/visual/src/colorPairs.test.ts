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

  describe("with a fill whose color alternates by one step", () => {
    const OURS: Rgb = [23, 126, 86];
    /** A picture with `rows` rows of `width` pixels from 5,5, each pixel in the color `at` gives. */
    const drawn = (width: number, rows: number, at: (x: number, y: number) => Rgb) =>
      picture(
        Array.from({ length: width * rows }, (_, i): [Box, Rgb] => {
          const x = i % width;
          const y = Math.floor(i / width);
          return [box(5 + x, 5 + y, 1, 1), at(x, y)];
        }),
      );
    /** As Chromium draws Slack's hovered confirm button in dark. */
    const hover = (x: number, y: number): Rgb => [38, (x + y) % 2 ? 136 : 135, 98];
    const ours = (width: number, rows: number) => picture([[box(5, 5, width, rows), OURS]]);

    it("finds it once, named by its lower color", () => {
      expect(findColorPairs(drawn(40, 20, hover), ours(40, 20))).toEqual([
        { slack: "#268762", ours: "#177e56", length: 40, direction: "across", x: 5, y: 5 },
      ]);
    });

    it("finds it in ours, and down a column", () => {
      expect(findColorPairs(ours(1, 30), drawn(1, 30, hover))).toEqual([
        { slack: "#177e56", ours: "#268762", length: 30, direction: "down", x: 5, y: 5 },
      ]);
    });

    it("finds it up to the picture's edges", () => {
      const all = picture(
        Array.from({ length: 60 * 40 }, (_, i): [Box, Rgb] => {
          const x = i % 60;
          const y = Math.floor(i / 60);
          return [box(x, y, 1, 1), hover(x, y)];
        }),
      );
      expect(findColorPairs(all, picture([], OURS))).toMatchObject([{ length: 60, x: 0, y: 0 }]);
      const column = picture(
        Array.from({ length: 40 }, (_, y): [Box, Rgb] => [box(59, y, 1, 1), hover(0, y)]),
      );
      expect(findColorPairs(column, picture())).toMatchObject([
        { length: 40, direction: "down", x: 59, y: 0 },
      ]);
    });

    it("counts from 16 pixels", () => {
      const run = (width: number) => findColorPairs(drawn(width, 1, hover), ours(width, 1));
      expect(run(15)).toEqual([]);
      expect(run(16)).toMatchObject([{ length: 16 }]);
    });

    it("finds one that changes for a single pixel in 8", () => {
      const seldom = drawn(40, 1, (x) => [38, x % 8 === 3 ? 136 : 135, 98]);
      expect(findColorPairs(seldom, ours(40, 1))).toMatchObject([{ slack: "#268762", length: 40 }]);
    });

    it("reports it as the run of one color, when one of its rows is that", () => {
      const slack = drawn(40, 2, (x, y) => (y === 0 ? hover(x, y) : [38, 136, 98]));
      expect(findColorPairs(slack, ours(40, 2))).toMatchObject([{ slack: "#268862", y: 6 }]);
    });

    it("reports the longest run when its rows differ by a step", () => {
      const slack = drawn(40, 2, (x, y) =>
        y === 1 || x < 20 ? [38, (x % 2) + 135 + y, 98] : [255, 255, 255],
      );
      expect(
        findColorPairs(
          slack,
          picture([
            [box(5, 5, 20, 1), OURS],
            [box(5, 6, 40, 1), OURS],
          ]),
        ),
      ).toMatchObject([{ slack: "#268862", length: 40, y: 6 }]);
    });

    it("keeps two fills apart that are more than a step from each other", () => {
      const slack = drawn(40, 2, (x, y) => [38, (x % 2 ? 136 : 135) + y * 2, 98]);
      expect(findColorPairs(slack, ours(40, 2)).map(colorPairKey)).toEqual([
        "#268762>#177e56",
        "#268962>#177e56",
      ]);
    });

    it("doesn't add up the bands of a slow gradient, also where it turns", () => {
      const slope = drawn(50, 1, (x) => {
        const shade = 200 + Math.floor(x / 8);
        return [shade, shade, shade];
      });
      expect(findColorPairs(slope, picture())).toEqual([]);
      const turn = drawn(27, 1, (x) => (x >= 9 && x < 18 ? [201, 201, 201] : [200, 200, 200]));
      expect(findColorPairs(turn, picture())).toEqual([]);
    });

    it("starts after a pixel two steps from one of its colors", () => {
      const after = (first: number) =>
        findColorPairs(
          drawn(30, 1, (x) => [38, x === 0 ? first : x % 2 ? 136 : 135, 98]),
          ours(30, 1),
        );
      // 134 and 136 are two apart, and so are 137 and the 135 after the next pixel.
      expect(after(134)).toMatchObject([{ slack: "#268762", length: 29, x: 6 }]);
      expect(after(137)).toMatchObject([{ slack: "#268762", length: 28, x: 7 }]);
    });

    it("doesn't take colors two steps apart for one fill", () => {
      const slack = drawn(40, 1, (x) => [38, x % 2 ? 137 : 135, 98]);
      expect(findColorPairs(slack, ours(40, 1))).toEqual([]);
    });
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
