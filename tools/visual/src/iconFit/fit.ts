/**
 * Finds the numbers of an icon of ours from the pixels of the recordings.
 *
 *   bun tools/visual/src/iconFit/fit.ts chevron-down [--update]
 *
 * Slack's icon is only looked at as a picture: this takes screenshots of the box it sits in and never
 * reads the drawing in it. Our own construction (`shapes.ts`) leaves some numbers open. The search
 * starts from random values for them, anywhere in the icon's box, and not from the numbers we have. It
 * draws the icons in the same browser, at the same place and in the same colors, and keeps those whose
 * pixels are closest to Slack's, three times from different random values. `--update` writes the best
 * into `fits.json`.
 *
 * CI compares what Chromium draws on Linux, so run it in the Playwright image CI uses.
 */
import { join } from "node:path";
import pixelmatch from "pixelmatch";
import { type Browser, chromium, type Page } from "playwright";
import { PNG } from "pngjs";
import { LAUNCH_OPTIONS } from "../launch";
import { loadReference } from "../loadReference";
import { readReference, referencePath } from "../referenceFile";
import { DOWN, DRAWN, type Drawn } from "./drawn";
import { type Recording, type Shape, SHAPES } from "./shapes";

const FIXTURES = join(import.meta.dir, "../../../../fixtures");
export const FITS = join(import.meta.dir, "fits.json");

/** Device pixels to a CSS pixel: an ordinary screen, as CI compares, and a sharp one. */
const SCALES = [1, 2];
/** How many drawings take part in the search, and how many of the best the others move toward. */
const DRAWINGS_PER_NUMBER = 20;
const KEPT = 15;
const MOST_ROUNDS = 400;
/** How near each other all drawings must be before the last steps, which `NUDGE` the best one. */
const CLOSE = 0.1;
const NUDGE = 0.05;
const MOST_STEPS = 15;
/** For the two decimals: how many drawings are tried at once, how many hundredths a number moves, and
 * how often none may be better before the search ends. */
const AT_ONCE = 400;
const REACH = 4;
const ROUNDS_WITHOUT = 12;
/** The same while the best one still has too many in some picture. */
const LONGER = 25;
const PARENTS = 40;
/** A pixel with every channel at most this many steps of 255 off doesn't count as different. */
const SAME = 3;
const COLUMNS = 20;

/** One recorded icon: its box, where that starts on the pixel grid, its colors and its pixels. */
export interface Sample {
  name: string;
  scale: number;
  size: number;
  left: number;
  top: number;
  color: string;
  background: string;
  /** The gray of each device pixel. */
  pixels: number[];
  /** The picture itself. */
  picture: PNG;
  /** The number that says how far down our CSS moves the icon. */
  down?: string;
  /** Whether smoothed edges count in the comparison's own score. */
  edges?: boolean;
}

/**
 * What is off in one picture, both 0 at more than one device pixel to a CSS pixel: the pixels more
 * than `SAME` steps off, and the ones the comparison's own score counts.
 */
export interface InPicture {
  differ: number;
  scored: number;
}

/** What a search ends with. */
export interface Fit {
  numbers: Record<string, number>;
  /** The squares of how far the pixels are apart, added up; 1 is one pixel fully wrong. */
  distance: number;
  /** The pixel that is furthest off, in steps of 255. */
  steps: number;
  /** The pixels with a channel more than `SAME` steps off, at one device pixel to a CSS pixel, as CI compares. */
  differ: number;
  /** The same in each picture. */
  each: InPicture[];
  /** How far each pixel is off, as a part of the contrast between the icon and what it's on. */
  off: number[];
}

function grays(png: PNG, left: number, top: number, side: number): number[] {
  const out: number[] = [];
  for (let y = top; y < top + side; y++)
    for (let x = left; x < left + side; x++) {
      const i = (y * png.width + x) * 4;
      out.push((png.data[i]! + png.data[i + 1]! + png.data[i + 2]!) / 3);
    }
  return out;
}

/** The pixels a box touches on each side, which starts at a fraction of one. */
const cellOf = ({ size, left, top }: Pick<Sample, "size" | "left" | "top">) =>
  Math.ceil(size + Math.max(left, top));

/** The icon as a recording shows it, in both themes and on both screens. */
export async function record(browser: Browser, recordings: Recording[]): Promise<Sample[]> {
  const samples: Sample[] = [];
  const scales = new Set([...SCALES, ...recordings.flatMap((one) => one.scale ?? [])]);
  for (const scale of scales) {
    const page = await browser.newPage({
      deviceScaleFactor: scale,
      viewport: { width: 1280, height: 900 },
    });
    for (const one of recordings) {
      const { reference, selector, leastScale = one.scale ?? 1, mostScale = one.scale ?? 2 } = one;
      if (scale < leastScale || scale > mostScale) continue;
      for (const name of [reference, `${reference}${reference.includes("@") ? "+" : "@"}dark`]) {
        // Not every state is recorded in dark.
        if (name !== reference && !(await Bun.file(referencePath(FIXTURES, name)).exists()))
          continue;
        await loadReference(page, await readReference(FIXTURES, name));
        await page.evaluate(() => document.fonts.ready);
        const icon = page.locator(selector).first();
        const { x, y, size, color } = await icon.evaluate((el) => {
          const box = el.getBoundingClientRect();
          // A character of Slack's icon font sits in the middle of a taller line.
          const y = box.y + (box.height - box.width) / 2;
          return { x: box.x, y, size: box.width, color: getComputedStyle(el).color };
        });
        const box = { size, left: x - Math.floor(x), top: y - Math.floor(y) };
        const cell = cellOf(box);
        const clip = { x: Math.floor(x), y: Math.floor(y), width: cell, height: cell };
        const png = PNG.sync.read(await page.screenshot({ clip, fullPage: true }));
        const background = `rgb(${[...png.data.subarray(0, 3)].join(", ")})`;
        const pixels = grays(png, 0, 0, cell * scale);
        samples.push({
          name,
          scale,
          ...box,
          color,
          background,
          pixels,
          picture: png,
          down: one.down,
          edges: one.edges,
        });
      }
    }
    await page.close();
  }
  return samples;
}

/** What is off in the drawing at `left`, `top` of a screenshot. */
export function inPicture(
  sample: Pick<Sample, "picture" | "edges">,
  drawings: PNG,
  left: number,
  top: number,
): InPicture {
  const { width, height, data } = sample.picture;
  const drawing = new PNG({ width, height });
  PNG.bitblt(drawings, drawing, left, top, width, height, 0, 0);
  let differ = 0;
  for (let i = 0; i < data.length; i += 4)
    if ([0, 1, 2].some((c) => Math.abs(data[i + c]! - drawing.data[i + c]!) > SAME)) differ++;
  const scored = pixelmatch(data, drawing.data, undefined, width, height, {
    threshold: 0.1,
    includeAA: sample.edges,
  });
  return { differ, scored };
}

const gray = (rgb: string) =>
  rgb
    .match(/\d+/g)!
    .slice(0, 3)
    .reduce((sum, v) => sum + Number(v) / 3, 0);

/** How far the pixels of each drawing are from the sample's. */
export async function compare(
  page: Page,
  sample: Sample,
  units: number,
  drawings: string[],
): Promise<(Omit<Fit, "numbers" | "each"> & InPicture)[]> {
  const { size, left, top, color, background, scale } = sample;
  const cell = cellOf(sample);
  const cells = drawings.map((drawing, i) => {
    const x = (i % COLUMNS) * cell + left;
    const y = Math.floor(i / COLUMNS) * cell + top;
    return `<svg viewBox="0 0 ${units} ${units}" fill="none" style="position:absolute;left:${x}px;top:${y}px;width:${size}px;height:${size}px">${drawing}</svg>`;
  });
  await page.setContent(
    `<body style="margin:0;color:${color};background:${background};--background:${background}">${cells.join("")}`,
  );
  const rows = Math.ceil(drawings.length / COLUMNS);
  const clip = { x: 0, y: 0, width: COLUMNS * cell, height: rows * cell };
  const png = PNG.sync.read(await page.screenshot({ clip }));
  const contrast = Math.abs(gray(color) - gray(background));
  return drawings.map((_, i) => {
    const x = (i % COLUMNS) * cell * scale;
    const y = Math.floor(i / COLUMNS) * cell * scale;
    const off = grays(png, x, y, cell * scale).map((v, k) => v - sample.pixels[k]!);
    const steps = off.map(Math.abs);
    return {
      off: off.map((v) => v / contrast),
      distance: off.reduce((sum, v) => sum + (v / contrast) ** 2, 0),
      steps: Math.max(...steps),
      ...(scale === 1 ? inPicture(sample, png, x, y) : { differ: 0, scored: 0 }),
    };
  });
}

/** The same row of values from 0 to 1 every run. */
function randomFrom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

/** Compares drawings with all samples: the distances added up, and the pixel furthest off in any. */
export async function scorer(browser: Browser, shape: Shape, samples: Sample[]) {
  // Each in a page of its own, so they are drawn at the same time.
  const pages = await Promise.all(
    samples.map(({ scale }) =>
      browser.newPage({ deviceScaleFactor: scale, viewport: { width: 640, height: 800 } }),
    ),
  );
  return {
    async score(all: Record<string, number>[]): Promise<Fit[]> {
      const fits = all.map((numbers): Fit => ({
        numbers,
        distance: 0,
        steps: 0,
        differ: 0,
        each: [],
        off: [],
      }));
      const found = await Promise.all(
        samples.map((sample, i) => {
          const drawings = all.map((numbers) => {
            const down = numbers[sample.down ?? ""];
            if (!down) return shape.draw(numbers);
            return `<g transform="translate(0 ${(down * shape.units) / sample.size})">${shape.draw(numbers)}</g>`;
          });
          return compare(pages[i]!, sample, shape.units, drawings);
        }),
      );
      found.forEach((one) =>
        one.forEach(({ distance, steps, differ, scored, off }, i) => {
          fits[i]!.distance += distance;
          fits[i]!.differ += differ;
          fits[i]!.each.push({ differ, scored });
          fits[i]!.off.push(...off);
          fits[i]!.steps = Math.max(fits[i]!.steps, steps);
        }),
      );
      return fits;
    },
    async close() {
      await Promise.all(pages.map((page) => page.close()));
    },
  };
}

const dot = (a: number[], b: number[]) => a.reduce((sum, value, i) => sum + value * b[i]!, 0);

/** The numbers `x` for which `matrix` times `x` is `vector`. */
function solve(matrix: number[][], vector: number[]): number[] {
  const rows = matrix.map((row, i) => [...row, vector[i]!]);
  rows.forEach((_, i) => {
    const top = rows.slice(i).reduce((a, b) => (Math.abs(b[i]!) > Math.abs(a[i]!) ? b : a));
    rows.splice(rows.indexOf(top), 1);
    rows.splice(i, 0, top);
    rows.forEach((row, k) => {
      if (k === i) return;
      const times = row[i]! / top[i]!;
      row.forEach((value, j) => (row[j] = value - times * top[j]!));
    });
  });
  return rows.map((row, i) => row.at(-1)! / row[i]!);
}

/**
 * Goes from a drawing that is nearly right to the closest one. It moves each number a little to see
 * which pixels change, and takes the step that would make up for what's left (least squares, with
 * shorter and longer steps tried at once).
 */
async function settle(
  start: Fit,
  score: (all: Record<string, number>[]) => Promise<Fit[]>,
  inside: (name: string, value: number) => number,
): Promise<Fit> {
  const names = Object.keys(start.numbers);
  let best = start;
  for (let step = 0; step < MOST_STEPS; step++) {
    const { numbers, off } = best;
    const moved = await score(
      names.map((name) => ({ ...numbers, [name]: numbers[name]! + NUDGE })),
    );
    const slopes = moved.map((fit) => fit.off.map((value, i) => (value - off[i]!) / NUDGE));
    const squares = slopes.map((a) => slopes.map((b) => dot(a, b)));
    const wanted = slopes.map((a) => -dot(a, off));
    const tries = [0.001, 0.01, 0.1, 1, 10].map((held) => {
      const by = solve(
        squares.map((row, i) => row.map((v, j) => (i === j ? v * (1 + held) + 1e-6 : v))),
        wanted,
      );
      return Object.fromEntries(
        names.map((name, i) => [name, inside(name, numbers[name]! + by[i]!)]),
      );
    });
    const [next] = (await score(tries)).toSorted((a, b) => a.distance - b.distance);
    if (next!.distance > best.distance * 0.999) break;
    best = next!;
  }
  return best;
}

/** Searches for the numbers whose drawing is closest to all samples together. */
export async function search(
  browser: Browser,
  shape: Shape,
  samples: Sample[],
  seed: number,
): Promise<Fit> {
  const random = randomFrom(seed);
  const ranges = { ...shape.numbers, ...shape.aside };
  const names = Object.keys(ranges);
  const { score, close } = await scorer(browser, shape, samples);
  const inside = (name: string, value: number) => {
    const [low, high] = ranges[name]!;
    return Math.min(high, Math.max(low, value));
  };
  let all = await score(
    Array.from({ length: Math.max(100, DRAWINGS_PER_NUMBER * names.length) }, () =>
      Object.fromEntries(
        names.map((name) => {
          const [low, high] = ranges[name]!;
          return [name, low + random() * (high - low)];
        }),
      ),
    ),
  );
  // Each drawing gets a rival: itself, moved toward one of the best, with a part of the difference of
  // two others added. The closer one stays. The steps get smaller as the drawings get closer together,
  // and one that is stuck far from the others is pulled away from there.
  for (let made = 0; made < MOST_ROUNDS; made++) {
    all.sort((a, b) => a.distance - b.distance);
    const apart = names.map((name) => {
      const values = all.map(({ numbers }) => numbers[name]!);
      return Math.max(...values) - Math.min(...values);
    });
    if (Math.max(...apart) < CLOSE) break;
    const any = (count: number) => all[Math.floor(random() * count)]!.numbers;
    const rivals = await score(
      all.map(({ numbers }) => {
        const [best, a, b, part] = [
          any(KEPT),
          any(all.length),
          any(all.length),
          0.4 + random() * 0.5,
        ];
        const always = names[Math.floor(random() * names.length)];
        return Object.fromEntries(
          names.map((name) => {
            const own = numbers[name]!;
            if (name !== always && random() > 0.9) return [name, own];
            return [name, inside(name, own + part * (best[name]! - own + a[name]! - b[name]!))];
          }),
        );
      }),
    );
    all = all.map((fit, i) => (rivals[i]!.distance < fit.distance ? rivals[i]! : fit));
  }
  const [best] = all.toSorted((a, b) => a.distance - b.distance);
  const found = await settle(best!, score, inside);
  await close();
  return found;
}

/** How many more pixels are off in a picture than may be. */
const over = (is: InPicture, most: InPicture) =>
  Math.max(0, is.differ - most.differ) + Math.max(0, is.scored - most.scored);

/**
 * What counts for the two decimals: the pixels that differ on an ordinary screen, as CI counts them,
 * and the distance in all pictures, sharp screens included, where 1/30 weighs as much as one such
 * pixel. By the count alone, a drawing with one pixel fewer would win from one that is far closer on
 * every screen. A picture in which more is off than may be outweighs both.
 */
const badness = ({ differ, distance, each }: Fit, most?: InPicture[], weight = 1000) =>
  differ +
  distance * 30 +
  each.reduce((sum, is, i) => sum + (most ? over(is, most[i]!) : 0), 0) * weight;

/**
 * The best drawing whose numbers have two decimals, as ours do. Rounding each number by itself isn't
 * that: the browser snaps the edges it paints to a fine grid, so a hundredth can change a pixel by
 * many steps. This moves the numbers a few hundredths at random, all together, and goes on from the
 * best few until no better one turns up. `most` is what may be off in each picture.
 */
export async function round(
  browser: Browser,
  shape: Shape,
  samples: Sample[],
  found: Pick<Fit, "numbers">,
  seed: number,
  most?: InPicture[],
): Promise<Fit> {
  const random = randomFrom(seed);
  const { score, close } = await scorer(browser, shape, samples);
  const near = (numbers: Record<string, number>) =>
    Object.fromEntries(
      Object.entries(numbers).map(([name, value]) => {
        const by = random() < 0.5 ? 0 : Math.floor(random() * (2 * REACH + 1)) - REACH;
        return [name, Number((value + by / 100).toFixed(2))];
      }),
    );
  const tried = new Map<string, Fit>();
  let parents = [found.numbers];
  let best: Fit | undefined;
  const tooMuch = (fit?: Fit) => most && fit?.each.some((is, i) => over(is, most[i]!) > 0);
  for (let without = 0; without < (tooMuch(best) ? LONGER : ROUNDS_WITHOUT); without++) {
    const tries = Array.from({ length: AT_ONCE }, () =>
      near(parents[Math.floor(random() * parents.length)]!),
    );
    const fresh = [...new Map(tries.map((t) => [JSON.stringify(t), t]))].filter(
      ([key]) => !tried.has(key),
    );
    if (!fresh.length) continue;
    // Without its pixels: there are thousands of them.
    (await score(fresh.map(([, numbers]) => numbers))).forEach((fit, i) =>
      tried.set(fresh[i]![0], { ...fit, off: [] }),
    );
    // Half go on from drawings that are a little over in some picture: the way to a better one that
    // isn't can lead through those.
    const top = (weight?: number) =>
      [...tried.values()]
        .map((fit) => ({ fit, bad: badness(fit, most, weight) }))
        .toSorted((x, y) => x.bad - y.bad)
        .slice(0, PARENTS / 2)
        .map(({ fit }) => fit);
    const [first, ...others] = top();
    parents = [first!, ...others, ...top(3)].map(({ numbers }) => numbers);
    if (first !== best) without = -1;
    best = first;
  }
  await close();
  return best!;
}

/** What is off in each picture. */
const inPictures = (each: InPicture[]) =>
  each.map(({ differ, scored }) => `${differ}/${scored}`).join(" ");

/** What may be off in each picture on an ordinary screen, by the picture's name. */
type Limits = Record<string, InPicture>;

const nameOf = ({ name, size, scale }: Sample) => `${name}, ${size}px at ${scale}x`;

/** The limits a record has for these pictures; none for a picture that wasn't in it. */
export const limitsFor = (samples: Sample[], most: Limits = {}): (InPicture | undefined)[] =>
  samples.map((sample) => (sample.scale === 1 ? most[nameOf(sample)] : { differ: 0, scored: 0 }));

const scaled = ({ units, content }: Drawn, to: number) =>
  `<g transform="scale(${to / units})">${content}</g>`;

if (import.meta.main) {
  const [icon, update] = process.argv.slice(2);
  const shape = SHAPES[icon ?? ""];
  if (!shape) throw new Error(`usage: fit.ts <${Object.keys(SHAPES).join("|")}> [--update]`);
  const browser = await chromium.launch(LAUNCH_OPTIONS);
  const samples = await record(browser, shape.recordings);
  for (const s of samples)
    console.log(`${s.name}, ${s.size}px at ${s.scale}x, from ${s.left}, ${s.top}, in ${s.color}`);
  const show = ({ numbers, distance, steps, differ, each }: Fit) =>
    console.log(
      Object.entries(numbers)
        .map(([name, value]) => `${name} ${value.toFixed(3)}`)
        .join("  "),
      ` distance ${distance.toFixed(4)}, ${differ} pixels differ, at most ${steps.toFixed(1)} steps ${inPictures(each)}`,
    );
  const compared = await scorer(browser, shape, samples);
  const fits: Fit[] = [];
  for (const seed of [1, 2, 3]) {
    // Light and dark are the same drawing, so the search needs only one of them.
    const light = samples.filter(({ name }) => !name.endsWith("dark"));
    const { numbers } = await search(browser, shape, light, seed);
    fits.push(...(await compared.score([numbers])));
    show(fits.at(-1)!);
  }
  // The icon in the package is only compared with the pictures: a new one may not be worse in any of
  // them. The record keeps what was off then, so that a later run has the same limits.
  const all: Record<string, { most: Limits }> = await Bun.file(FITS).json();
  const recorded = limitsFor(samples, all[icon!]?.most);
  const limits: InPicture[] = [];
  for (const [i, sample] of samples.entries()) {
    const draw = () => scaled(DRAWN[icon!]!, shape.units);
    const ours = await scorer(browser, { ...shape, draw }, [sample]);
    limits.push(recorded[i] ?? (await ours.score([DOWN[icon!] ?? {}]))[0]!.each[0]!);
    await ours.close();
  }
  console.log(`may be off: ${inPictures(limits)}`);
  const rounded: Fit[] = [];
  for (const seed of [1, 2, 3]) {
    rounded.push(await round(browser, shape, samples, fits[seed - 1]!, seed, limits));
    show(rounded.at(-1)!);
  }
  await compared.close();
  await browser.close();
  if (update === "--update") {
    const { numbers, distance, steps, differ } = rounded.toSorted(
      (a, b) => badness(a, limits) - badness(b, limits),
    )[0]!;
    const names = Object.keys(shape.numbers);
    const record = {
      known: shape.known,
      note: shape.note,
      numbers: Object.fromEntries(names.map((name) => [name, numbers[name]!])),
      distance: Number(distance.toFixed(4)),
      steps: Number(steps.toFixed(1)),
      differ,
      searches: fits.map((fit) => names.map((name) => Number(fit.numbers[name]!.toFixed(3)))),
      from: samples.map(nameOf),
      most: Object.fromEntries(
        samples.flatMap((s, i) => (s.scale === 1 ? [[nameOf(s), limits[i]!]] : [])),
      ),
    };
    await Bun.write(FITS, `${JSON.stringify({ ...all, [icon!]: record }, null, 2)}\n`);
  }
}
