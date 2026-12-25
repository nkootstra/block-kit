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
import { type Browser, chromium, type Page } from "playwright";
import { PNG } from "pngjs";
import { LAUNCH_OPTIONS } from "../launch";
import { loadReference } from "../loadReference";
import { readReference } from "../referenceFile";
import { type Recording, type Shape, SHAPES } from "./shapes";

const FIXTURES = join(import.meta.dir, "../../../../fixtures");
export const FITS = join(import.meta.dir, "fits.json");

/** Device pixels to a CSS pixel: an ordinary screen, as CI compares, and a sharp one. */
const SCALES = [1, 2];
/** How many drawings take part in the search, and how many of the best the others move toward. */
const DRAWINGS = 100;
const KEPT = 15;
const MOST_ROUNDS = 150;
/** For the two decimals: how many drawings are tried at once, how many hundredths a number moves, and
 * how often none may be better before the search ends. */
const AT_ONCE = 400;
const REACH = 4;
const ROUNDS_WITHOUT = 12;
/** A pixel this many steps of 255 off isn't seen as different. */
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
}

/** What a search ends with. */
export interface Fit {
  numbers: Record<string, number>;
  /** The squares of how far the pixels are apart, added up; 1 is one pixel fully wrong. */
  distance: number;
  /** The pixel that is furthest off, in steps of 255. */
  steps: number;
  /** The pixels more than `SAME` steps off, at one device pixel to a CSS pixel, as CI compares. */
  differ: number;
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
  for (const scale of SCALES) {
    const page = await browser.newPage({
      deviceScaleFactor: scale,
      viewport: { width: 1280, height: 900 },
    });
    for (const { reference, selector, leastScale = 1, mostScale = 2 } of recordings) {
      if (scale < leastScale || scale > mostScale) continue;
      for (const name of [reference, `${reference}@dark`]) {
        await loadReference(page, await readReference(FIXTURES, name));
        await page.evaluate(() => document.fonts.ready);
        const icon = page.locator(selector).first();
        const { x, y, size, color } = await icon.evaluate((el) => {
          const box = el.getBoundingClientRect();
          return { x: box.x, y: box.y, size: box.width, color: getComputedStyle(el).color };
        });
        const box = { size, left: x - Math.floor(x), top: y - Math.floor(y) };
        const cell = cellOf(box);
        const clip = { x: Math.floor(x), y: Math.floor(y), width: cell, height: cell };
        const png = PNG.sync.read(await page.screenshot({ clip }));
        const background = `rgb(${[...png.data.subarray(0, 3)].join(", ")})`;
        const pixels = grays(png, 0, 0, cell * scale);
        samples.push({ name, scale, ...box, color, background, pixels });
      }
    }
    await page.close();
  }
  return samples;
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
): Promise<Omit<Fit, "numbers">[]> {
  const { size, left, top, color, background, scale } = sample;
  const cell = cellOf(sample);
  const cells = drawings.map((drawing, i) => {
    const x = (i % COLUMNS) * cell + left;
    const y = Math.floor(i / COLUMNS) * cell + top;
    return `<svg viewBox="0 0 ${units} ${units}" fill="none" style="position:absolute;left:${x}px;top:${y}px;width:${size}px;height:${size}px">${drawing}</svg>`;
  });
  await page.setContent(
    `<body style="margin:0;color:${color};background:${background}">${cells.join("")}`,
  );
  const rows = Math.ceil(drawings.length / COLUMNS);
  const clip = { x: 0, y: 0, width: COLUMNS * cell, height: rows * cell };
  const png = PNG.sync.read(await page.screenshot({ clip }));
  const contrast = Math.abs(gray(color) - gray(background));
  return drawings.map((_, i) => {
    const x = (i % COLUMNS) * cell * scale;
    const y = Math.floor(i / COLUMNS) * cell * scale;
    const off = grays(png, x, y, cell * scale).map((v, k) => Math.abs(v - sample.pixels[k]!));
    return {
      distance: off.reduce((sum, steps) => sum + (steps / contrast) ** 2, 0),
      steps: Math.max(...off),
      differ: scale === 1 ? off.filter((steps) => steps > SAME).length : 0,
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
  const pages = new Map<number, Page>();
  for (const { scale } of samples)
    if (!pages.has(scale))
      pages.set(
        scale,
        await browser.newPage({
          deviceScaleFactor: scale,
          viewport: { width: 640, height: 800 },
        }),
      );
  return {
    async score(all: Record<string, number>[]): Promise<Fit[]> {
      const fits = all.map((numbers): Fit => ({ numbers, distance: 0, steps: 0, differ: 0 }));
      const drawings = all.map((numbers) => shape.draw(numbers));
      for (const sample of samples) {
        const page = pages.get(sample.scale)!;
        const found = await compare(page, sample, shape.units, drawings);
        found.forEach(({ distance, steps, differ }, i) => {
          fits[i]!.distance += distance;
          fits[i]!.differ += differ;
          fits[i]!.steps = Math.max(fits[i]!.steps, steps);
        });
      }
      return fits;
    },
    async close() {
      for (const page of pages.values()) await page.close();
    },
  };
}

/** Searches for the numbers whose drawing is closest to all samples together. */
export async function search(
  browser: Browser,
  shape: Shape,
  samples: Sample[],
  seed: number,
): Promise<Fit> {
  const random = randomFrom(seed);
  const names = Object.keys(shape.numbers);
  const { score, close } = await scorer(browser, shape, samples);
  const inside = (name: string, value: number) => {
    const [low, high] = shape.numbers[name]!;
    return Math.min(high, Math.max(low, value));
  };
  let all = await score(
    Array.from({ length: DRAWINGS }, () =>
      Object.fromEntries(
        names.map((name) => {
          const [low, high] = shape.numbers[name]!;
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
    if (Math.max(...apart) < 0.02) break;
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
  all.sort((a, b) => a.distance - b.distance);
  await close();
  return all[0]!;
}

/** Fewer pixels that differ on an ordinary screen come first, as CI counts them, then the distance. */
const closer = (a: Fit, b: Fit) => a.differ - b.differ || a.distance - b.distance;

/**
 * The best drawing whose numbers have two decimals, as ours do. Rounding each number by itself isn't
 * that: the browser snaps the edges it paints to a fine grid, so a hundredth can change a pixel by
 * many steps. This moves the numbers a few hundredths at random, all together, and goes on from the
 * best until no better one turns up.
 */
export async function round(
  browser: Browser,
  shape: Shape,
  samples: Sample[],
  found: Fit,
  seed: number,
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
  let best: Fit | undefined;
  for (let without = 0; without < ROUNDS_WITHOUT; without++) {
    const from = best?.numbers ?? found.numbers;
    const [first] = (await score(Array.from({ length: AT_ONCE }, () => near(from)))).toSorted(
      closer,
    );
    if (best && closer(first!, best) >= 0) continue;
    best = first!;
    without = -1;
  }
  await close();
  return best!;
}

if (import.meta.main) {
  const [icon, update] = process.argv.slice(2);
  const shape = SHAPES[icon ?? ""];
  if (!shape) throw new Error(`usage: fit.ts <${Object.keys(SHAPES).join("|")}> [--update]`);
  const browser = await chromium.launch(LAUNCH_OPTIONS);
  const samples = await record(browser, shape.recordings);
  for (const s of samples)
    console.log(`${s.name}, ${s.size}px at ${s.scale}x, from ${s.left}, ${s.top}, in ${s.color}`);
  const show = ({ numbers, distance, steps, differ }: Fit) =>
    console.log(
      Object.entries(numbers)
        .map(([name, value]) => `${name} ${value.toFixed(3)}`)
        .join("  "),
      ` distance ${distance.toFixed(4)}, ${differ} pixels differ, at most ${steps.toFixed(1)} steps`,
    );
  const fits: Fit[] = [];
  for (const seed of [1, 2, 3]) {
    fits.push(await search(browser, shape, samples, seed));
    show(fits.at(-1)!);
  }
  const [closest] = fits.toSorted((a, b) => a.distance - b.distance);
  const rounded: Fit[] = [];
  for (const seed of [1, 2, 3]) {
    rounded.push(await round(browser, shape, samples, closest!, seed));
    show(rounded.at(-1)!);
  }
  await browser.close();
  if (update === "--update") {
    const { numbers, distance, steps, differ } = rounded.toSorted(closer)[0]!;
    const all = await Bun.file(FITS)
      .json()
      .catch(() => ({}));
    all[icon!] = {
      numbers,
      distance: Number(distance.toFixed(4)),
      steps: Number(steps.toFixed(1)),
      differ,
      searches: fits.map((fit) =>
        Object.values(fit.numbers).map((value) => Number(value.toFixed(3))),
      ),
      from: samples.map((s) => `${s.name}, ${s.size}px at ${s.scale}x`),
    };
    await Bun.write(FITS, `${JSON.stringify(all, null, 2)}\n`);
  }
}
