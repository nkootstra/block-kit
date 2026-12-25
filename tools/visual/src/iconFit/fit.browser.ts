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
  const { data } = PNG.sync.read(await page.screenshot({ clip }));
  await page.close();
  const pixels = Array.from(
    { length: data.length / 4 },
    (_, i) => (data[i * 4]! + data[i * 4 + 1]! + data[i * 4 + 2]!) / 3,
  );
  return { name: "drawn", scale, size: 20, left: 0, top: 0.5, color, background, pixels };
}

describe("search", () => {
  it("finds the numbers of an arrow from its picture alone", async () => {
    const { draw } = SHAPES["chevron-down"]!;
    const picture = await pictureOf(draw({ middle: 9, half: 5, ends: 6, point: 13, line: 2 }), 2);
    const { numbers } = await search(browser, SHAPES["chevron-down"]!, [picture], 1);
    expect(numbers.middle).toBeCloseTo(9, 1);
    expect(numbers.half).toBeCloseTo(5, 1);
    expect(numbers.ends).toBeCloseTo(6, 1);
    expect(numbers.point).toBeCloseTo(13, 1);
    expect(numbers.line).toBeCloseTo(2, 1);
  });
});

describe("round", () => {
  it("ends at two decimals whose picture is the same", async () => {
    const picture = await pictureOf(DOT.draw({ x: 9.37, y: 11.24, radius: 4.15 }));
    const near = { x: 9.4312, y: 11.1874, radius: 4.1031 };
    const fit = await round(
      browser,
      DOT,
      [picture],
      { numbers: near, distance: 1, steps: 99, differ: 9 },
      1,
    );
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
});
