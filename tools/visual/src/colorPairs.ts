/**
 * Finds the lines, borders and fills the pixel diff doesn't count: pixelmatch at its threshold takes
 * two grays for equal up to about 26 of 255 steps apart, and a line of a pixel is less than the
 * tolerance of a whole picture. A run of LEAST_RUN or more pixels in a row or a column that all have
 * one color in Slack and one other color in ours is a difference in what is drawn there. Text,
 * photos and smoothed edges change color from pixel to pixel, so they hardly ever make one.
 */
import type { PNG } from "pngjs";
import type { Box } from "./layout";

/** How many pixels in a row or a column make a run. */
const LEAST_RUN = 12;
/** How many steps of 255 apart, in any channel, two colors have to be. */
const LEAST_STEPS = 4;

/** One color of Slack's drawn in another by ours, where its run is longest. */
export interface ColorPair {
  /** `#rrggbb`. */
  slack: string;
  ours: string;
  length: number;
  direction: "across" | "down";
  /** The run's first pixel in the picture. */
  x: number;
  y: number;
}

/** What the baseline records of a pair: `#eaeaea>#ffffff`, Slack's color first. */
export const colorPairKey = (pair: ColorPair) => `${pair.slack}>${pair.ours}`;

/** The boxes of emoji and images on each side, in the picture (pictureBoxes.ts). */
export interface Pictures {
  slack: readonly Box[];
  ours: readonly Box[];
}

/**
 * The color pairs of two pictures of the same size, sorted by their key. Skips what lies in an emoji
 * or image on both sides: the sides draw it from other files, resampled. One that only one side has
 * is still found, as is a line across one that goes on beside it.
 */
export function findColorPairs(
  slack: PNG,
  ours: PNG,
  pictures: Pictures = { slack: [], ours: [] },
): ColorPair[] {
  const { width, height } = slack;
  const a = pixels(slack);
  const b = pixels(ours);
  // Without what lies in a picture, whose pixels are set equal.
  skipPictures(a, b, width, height, pictures);

  const found = new Map<string, ColorPair>();
  const record = (i: number, length: number, direction: ColorPair["direction"]) => {
    const pair = { slack: hex(a[i]!), ours: hex(b[i]!), length, direction };
    const key = `${pair.slack}>${pair.ours}`;
    if (length <= (found.get(key)?.length ?? 0)) return;
    const x = i % width;
    const y = Math.floor(i / width);
    found.set(
      key,
      direction === "across"
        ? { ...pair, x: x - length + 1, y }
        : { ...pair, x, y: y - length + 1 },
    );
  };

  /** Each column's run so far. */
  const down = new Uint32Array(width);
  for (let y = 0, i = 0; y < height; y++) {
    let across = 0;
    for (let x = 0; x < width; x++, i++) {
      const p = a[i]!;
      const q = b[i]!;
      if (p === q || steps(p, q) < LEAST_STEPS) {
        across = 0;
        down[x] = 0;
        continue;
      }
      across = across > 0 && a[i - 1] === p && b[i - 1] === q ? across + 1 : 1;
      if (across >= LEAST_RUN && (x + 1 === width || a[i + 1] !== p || b[i + 1] !== q))
        record(i, across, "across");
      const above = down[x]!;
      const length = above > 0 && a[i - width] === p && b[i - width] === q ? above + 1 : 1;
      down[x] = length;
      const below = i + width;
      if (length >= LEAST_RUN && (y + 1 === height || a[below] !== p || b[below] !== q))
        record(i, length, "down");
    }
  }
  return [...found.values()].sort((p, q) => (colorPairKey(p) < colorPairKey(q) ? -1 : 1));
}

/** A picture's pixels as one number each, in a copy. */
function pixels(png: PNG): Uint32Array {
  return new Uint32Array(new Uint8Array(png.data).buffer);
}

/** Sets the pixels both sides have in an emoji or image to one color, so they count as equal. */
function skipPictures(
  a: Uint32Array,
  b: Uint32Array,
  width: number,
  height: number,
  { slack, ours }: Pictures,
): void {
  if (slack.length === 0 || ours.length === 0) return;
  const inPicture = new Uint8Array(width * height);
  const mark = (boxes: readonly Box[], side: number) => {
    for (const box of boxes) {
      const left = Math.max(0, Math.floor(box.x));
      const right = Math.min(width, Math.ceil(box.x + box.width));
      const bottom = Math.min(height, Math.ceil(box.y + box.height));
      for (let y = Math.max(0, Math.floor(box.y)); y < bottom; y++)
        for (let i = y * width + left; i < y * width + right; i++) inPicture[i]! |= side;
    }
  };
  mark(slack, 1);
  mark(ours, 2);
  for (let i = 0; i < inPicture.length; i++) if (inPicture[i] === 3) b[i] = a[i]!;
}

/** How far apart two pixels are in the channel that differs most. */
function steps(p: number, q: number): number {
  return Math.max(
    Math.abs((p & 255) - (q & 255)),
    Math.abs(((p >> 8) & 255) - ((q >> 8) & 255)),
    Math.abs(((p >> 16) & 255) - ((q >> 16) & 255)),
  );
}

/** A pixel's color; its first byte, the lowest, is red. */
const hex = (pixel: number) =>
  `#${[pixel, pixel >> 8, pixel >> 16].map((c) => (c & 255).toString(16).padStart(2, "0")).join("")}`;
