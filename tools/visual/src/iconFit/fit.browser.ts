// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { type Browser, chromium } from "playwright";
import { PNG } from "pngjs";
import { LAUNCH_OPTIONS } from "../launch";
import { compare, record, round, type Sample, search } from "./fit";
import { type Shape, SHAPES } from "./shapes";

// A search draws thousands of icons.
setDefaultTimeout(60_000);

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch(LAUNCH_OPTIONS);
});
afterAll(() => browser.close());

/** A dot of any size at any place: a shape with few numbers. */
const DOT: Shape = {
  known: ["its construction"],
  units: 20,
  numbers: { x: [0, 20], y: [0, 20], radius: [0.5, 8] },
  draw: ({ x, y, radius }) => `<circle cx="${x}" cy="${y}" r="${radius}" fill="currentColor"/>`,
  recordings: [],
};

/** A picture of a drawing, as `record` takes one of Slack's icon. */
async function pictureOf(drawing: string, scale = 1): Promise<Sample> {
  const [color, background] = ["rgb(29, 28, 29)", "rgb(255, 255, 255)"];
  const page = await browser.newPage({ deviceScaleFactor: scale });
  await page.setContent(
    `<body style="margin:0;color:${color};background:${background}"><svg viewBox="0 0 20 20" fill="none" style="position:absolute;left:0;top:0.5px;width:20px;height:20px">${drawing}</svg>`,
  );
  const clip = { x: 0, y: 0, width: 21, height: 21 };
  const picture = PNG.sync.read(await page.screenshot({ clip }));
  const { data } = picture;
  await page.close();
  const pixels = Array.from(
    { length: data.length / 4 },
    (_, i) => (data[i * 4]! + data[i * 4 + 1]! + data[i * 4 + 2]!) / 3,
  );
  return { name: "drawn", scale, size: 20, left: 0, top: 0.5, color, background, pixels, picture };
}

describe("search", () => {
  it("finds the numbers of an arrow from its picture alone", async () => {
    const { draw } = SHAPES["chevron-down"]!;
    const picture = await pictureOf(draw({ middle: 9, half: 5, ends: 6, point: 13, line: 2 }), 2);
    const { numbers } = await search(browser, SHAPES["chevron-down"]!, [picture], 1);
    expect(Math.abs(numbers.middle! - 9)).toBeLessThan(0.01);
    expect(Math.abs(numbers.half! - 5)).toBeLessThan(0.01);
    expect(Math.abs(numbers.ends! - 6)).toBeLessThan(0.01);
    expect(Math.abs(numbers.point! - 13)).toBeLessThan(0.01);
    expect(Math.abs(numbers.line! - 2)).toBeLessThan(0.01);
  });
});

describe("search, with numbers our icon doesn't take over", () => {
  // Without a place of its own, the dot isn't drawn at all.
  it("finds those as well", async () => {
    const { radius, ...aside } = DOT.numbers;
    const picture = await pictureOf(DOT.draw({ x: 7, y: 12, radius: 4 }), 2);
    const { numbers } = await search(
      browser,
      { ...DOT, numbers: { radius: radius! }, aside },
      [picture],
      1,
    );
    expect(Math.abs(numbers.x! - 7)).toBeLessThan(0.02);
    expect(Math.abs(numbers.y! - 12)).toBeLessThan(0.02);
    expect(Math.abs(numbers.radius! - 4)).toBeLessThan(0.02);
  });
});

describe("round", () => {
  it("ends at two decimals whose picture is the same", async () => {
    const picture = await pictureOf(DOT.draw({ x: 9.37, y: 11.24, radius: 4.15 }));
    const near = { x: 9.4312, y: 11.1874, radius: 4.1031 };
    const fit = await round(browser, DOT, [picture], { numbers: near }, 1);
    expect(fit.differ).toBe(0);
    for (const value of Object.values(fit.numbers)) expect(value).toBe(Number(value.toFixed(2)));
  });
});

const square = (x: number) => `<rect x="${x}" y="2" width="4" height="4" fill="currentColor"/>`;

/** How many pixels differ from a square on this screen: in the same one, and in one moved by 1px. */
async function differ(scale: number) {
  const page = await browser.newPage({ deviceScaleFactor: scale });
  const found = await compare(page, await pictureOf(square(2), scale), 20, [square(2), square(3)]);
  await page.close();
  return found.map((fit) => fit.differ);
}

describe("round, with a limit", () => {
  // One dot can't be both: without a limit it ends between them.
  it("lets no more be off in a picture than may be", async () => {
    const pictures = [
      await pictureOf(DOT.draw({ x: 10, y: 10, radius: 4 })),
      await pictureOf(DOT.draw({ x: 10, y: 10, radius: 4.4 })),
    ];
    const [none, any] = [
      { differ: 0, scored: 0 },
      { differ: 99, scored: 99 },
    ];
    const between = { numbers: { x: 10, y: 10, radius: 4.2 } };
    const limited = await round(browser, DOT, pictures, between, 1, [none, any]);
    expect(limited.each[0]!.differ).toBe(0);
    const other = await round(browser, DOT, pictures, between, 1, [any, none]);
    expect(other.each[1]!.differ).toBe(0);
  });
});

describe("compare", () => {
  it("counts the pixels that differ on an ordinary screen only", async () => {
    // Moved by one pixel, a square of 4 leaves a column of 4 and takes another.
    expect(await differ(1)).toEqual([0, 8]);
    expect(await differ(2)).toEqual([0, 0]);
  });
});

describe("record", () => {
  it("takes the icon in both themes, without the screens left out", async () => {
    const samples = await record(browser, SHAPES["chevron-down"]!.recordings.slice(1));
    expect(samples.map(({ name, scale, size, color }) => [name, scale, size, color])).toEqual([
      ["extra/fidelity/static-select/no-search", 2, 13, "rgb(29, 28, 29)"],
      ["extra/fidelity/static-select/no-search@dark", 2, 13, "rgb(248, 248, 248)"],
    ]);
    expect(samples.map(({ pixels }) => pixels.length)).toEqual([26 * 26, 26 * 26]);
  });

  // The calendar is a character in a line of 36px. Its box alone starts 10.5px too high.
  it("takes a character from the middle of its line, on the screen asked for", async () => {
    const [light] = await record(browser, SHAPES["calendar-corner"]!.recordings);
    const { scale, size, pixels } = light!;
    expect([scale, size, pixels.length]).toEqual([8, 15, 120 * 120]);
    const dark = pixels.flatMap((gray, i) => (gray < 128 ? [Math.floor(i / 120)] : []));
    // The frame's upper and lower edge, in CSS pixels.
    expect(Math.min(...dark) / 8).toBeCloseTo(1, 0);
    expect(Math.max(...dark) / 8).toBeCloseTo(14, 0);
  });
});
