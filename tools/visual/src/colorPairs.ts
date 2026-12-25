/**
 * Finds the lines, borders and fills the pixel diff doesn't count: pixelmatch at its threshold takes
 * two grays for equal up to about 26 of 255 steps apart, and a line of a pixel is less than the
 * tolerance of a whole picture. A run of LEAST_RUN or more pixels in a row or a column that all have
 * one color in Slack and one other color in ours is a difference in what is drawn there. Text,
 * photos and smoothed edges change color from pixel to pixel, so they hardly ever make one.
 *
 * A fill can also change by one step from pixel to pixel: the browser draws Slack's hovered confirm
 * button in dark as #268762 and #268862 by turns (extra/confirm/long-primary-label). Such a run counts
 * as one color too, see AlternatingRuns.
 */
import type { PNG } from "pngjs";
import type { Box } from "./layout";

/** How many pixels in a row or a column make a run. */
const LEAST_RUN = 12;
/** How many steps of 255 apart, in any channel, two colors have to be. */
const LEAST_STEPS = 4;
/**
 * The pattern in which the browser spreads two colors a step apart repeats every 8 pixels, so a row or
 * column of it goes up and down at least once in 8. An alternating run has to show the pattern twice.
 */
const PATTERN = 8;
const LEAST_ALTERNATING_RUN = 2 * PATTERN;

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

  /** Keeps a run that ends at pixel `i`, if it's the longest of its two colors. */
  const keepIn =
    (runs: Map<string, ColorPair>) =>
    (p: number, q: number, i: number, length: number, direction: ColorPair["direction"]) => {
      const pair = { slack: hex(p), ours: hex(q), length, direction };
      const key = `${pair.slack}>${pair.ours}`;
      if (length <= (runs.get(key)?.length ?? 0)) return;
      const x = i % width;
      const y = Math.floor(i / width);
      runs.set(
        key,
        direction === "across"
          ? { ...pair, x: x - length + 1, y }
          : { ...pair, x, y: y - length + 1 },
      );
    };
  const found = new Map<string, ColorPair>();
  const record = keepIn(found);
  const alternating = new Map<string, ColorPair>();
  const recordAlternating = keepIn(alternating);
  const rowRun = new AlternatingRuns(1, (...run) => recordAlternating(...run, "across"));
  const columnRuns = new AlternatingRuns(width, (...run) => recordAlternating(...run, "down"));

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
        rowRun.end(0, i - 1);
        columnRuns.end(x, i - width);
        continue;
      }
      rowRun.add(0, p, q, i - 1);
      columnRuns.add(x, p, q, i - width);
      across = across > 0 && a[i - 1] === p && b[i - 1] === q ? across + 1 : 1;
      if (across >= LEAST_RUN && (x + 1 === width || a[i + 1] !== p || b[i + 1] !== q))
        record(p, q, i, across, "across");
      const above = down[x]!;
      const length = above > 0 && a[i - width] === p && b[i - width] === q ? above + 1 : 1;
      down[x] = length;
      const below = i + width;
      if (length >= LEAST_RUN && (y + 1 === height || a[below] !== p || b[below] !== q))
        record(p, q, i, length, "down");
    }
    rowRun.end(0, (y + 1) * width - 1);
  }
  for (let x = 0; x < width; x++) columnRuns.end(x, (height - 1) * width + x);

  // A fill's rows can name it by colors a step apart, and one of them may be a run of one color. It's
  // reported once: as the run of one color, or as its longest.
  const pairs = [...found.values()];
  for (const pair of [...alternating.values()].sort((p, q) => q.length - p.length))
    if (!pairs.some((other) => sameFill(pair, other))) pairs.push(pair);
  return pairs.sort((p, q) => (colorPairKey(p) < colorPairKey(q) ? -1 : 1));
}

/**
 * Finds runs whose colors go up and down by one step, on either side. No two pixels of such a run are
 * more than a step apart in a channel, and one channel has to change twice in every PATTERN pixels: a
 * slow gradient changes once, or twice where it turns, so its bands don't add up to a run.
 * Follows several lines at once, one per slot: a row, or every column of a picture.
 */
class AlternatingRuns {
  private readonly length: Uint32Array;
  /** The lowest and highest value of each channel so far, Slack's three channels and then ours. */
  private readonly low: Uint8Array;
  private readonly high: Uint8Array;
  private readonly last: Uint8Array;
  /** How often each channel has changed. */
  private readonly changes: Uint32Array;

  constructor(
    slots: number,
    /** Gets the lowest value of each channel on both sides, the last pixel and the length. */
    private readonly report: (slack: number, ours: number, i: number, length: number) => void,
  ) {
    this.length = new Uint32Array(slots);
    this.low = new Uint8Array(slots * CHANNELS);
    this.high = new Uint8Array(slots * CHANNELS);
    this.last = new Uint8Array(slots * CHANNELS);
    this.changes = new Uint32Array(slots * CHANNELS);
  }

  /** Adds a pixel to the slot's run, or ends the run at pixel `before` and starts one with it. */
  add(slot: number, slack: number, ours: number, before: number): void {
    const at = slot * CHANNELS;
    if (this.length[slot]! > 0 && !this.fits(at, slack, ours)) this.end(slot, before);
    const first = !this.length[slot];
    for (let c = 0; c < CHANNELS; c++) {
      const value = channel(slack, ours, c);
      if (first) {
        this.low[at + c] = this.high[at + c] = value;
        this.changes[at + c] = 0;
      } else if (value !== this.last[at + c]) {
        this.low[at + c] = Math.min(this.low[at + c]!, value);
        this.high[at + c] = Math.max(this.high[at + c]!, value);
        this.changes[at + c]!++;
      }
      this.last[at + c] = value;
    }
    this.length[slot]!++;
  }

  /** Ends the slot's run, of which pixel `i` was the last. */
  end(slot: number, i: number): void {
    const length = this.length[slot]!;
    this.length[slot] = 0;
    if (length < LEAST_ALTERNATING_RUN) return;
    const at = slot * CHANNELS;
    const least = 2 * Math.floor(length / PATTERN);
    if (!this.changes.subarray(at, at + CHANNELS).some((times) => times >= least)) return;
    const color = (from: number) =>
      this.low[from]! | (this.low[from + 1]! << 8) | (this.low[from + 2]! << 16);
    this.report(color(at), color(at + 3), i, length);
  }

  private fits(at: number, slack: number, ours: number): boolean {
    for (let c = 0; c < CHANNELS; c++) {
      const value = channel(slack, ours, c);
      if (value > this.low[at + c]! + 1 || value < this.high[at + c]! - 1) return false;
    }
    return true;
  }
}

/** Red, green and blue of both sides. */
const CHANNELS = 6;
const channel = (slack: number, ours: number, c: number) =>
  c < 3 ? (slack >> (8 * c)) & 255 : (ours >> (8 * (c - 3))) & 255;

/** Whether two pairs are at most a step apart on both sides. */
const sameFill = (p: ColorPair, q: ColorPair) =>
  steps(parse(p.slack), parse(q.slack)) <= 1 && steps(parse(p.ours), parse(q.ours)) <= 1;

/** The number `hex` writes, with its channels in the other order, which `steps` doesn't mind. */
const parse = (color: string) => Number.parseInt(color.slice(1), 16);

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
