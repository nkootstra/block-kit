// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// Moving our root onto the reference root's fraction of a pixel, as compare.ts does.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { type Browser, chromium, type Page } from "playwright";
import { moveRoot, rootOrigin, subpixelShift } from "./subpixel";

let browser: Browser;
let page: Page;
beforeAll(async () => {
  browser = await chromium.launch();
  page = await browser.newPage({ viewport: { width: 200, height: 200 } });
});
afterAll(() => browser.close());

// A root at `top`: a 22.5px line, as Slack's labels now are, then a bordered 28px field, which
// lands on a half pixel, so where it snaps depends on the root's own fraction.
const root = (top: number, position = "absolute") =>
  `<body style="margin:0"><div id="root" style="position:${position};top:${top}px;left:10px;width:120px">` +
  `<div style="height:22.5px"></div><div style="height:26px;border:1px solid #000"></div></div></body>`;

async function shot(top: number, align?: number) {
  await page.setContent(root(top));
  if (align !== undefined) {
    const ours = await page.evaluate(rootOrigin, "#root");
    const dy = subpixelShift(align, ours.y);
    await page.evaluate(moveRoot, ["#root", 0, dy] as [string, number, number]);
  }
  return page.locator("#root").screenshot();
}

describe("moveRoot", () => {
  it("draws our root with the reference's pixels once it starts at the reference's fraction", async () => {
    const reference = await shot(40);
    expect((await shot(60.75)).equals(reference)).toBe(false);
    expect((await shot(60.75, 40)).equals(reference)).toBe(true);
  });

  it("moves the root without moving anything inside it relative to it", async () => {
    await page.setContent(root(60.75));
    const before = await page.$eval("#root > :last-child", (el) => el.getBoundingClientRect().y);
    expect(await page.evaluate(moveRoot, ["#root", 0, 0.25] as [string, number, number])).toEqual({
      x: 10,
      y: 61,
    });
    const after = await page.$eval("#root > :last-child", (el) => el.getBoundingClientRect().y);
    expect(after - before).toBe(0.25);
  });

  it("positions a root that isn't positioned, leaving the layout around it alone", async () => {
    await page.setContent(
      `<body style="margin:0"><div style="height:10.5px"></div><div id="root" style="height:20px"></div><p id="after" style="margin:0">after</p></body>`,
    );
    const below = await page.$eval("#after", (el) => el.getBoundingClientRect().y);
    expect(await page.evaluate(moveRoot, ["#root", 0, 0.5] as [string, number, number])).toEqual({
      x: 0,
      y: 11,
    });
    expect(await page.$eval("#root", (el) => getComputedStyle(el).position)).toBe("relative");
    expect(await page.$eval("#after", (el) => el.getBoundingClientRect().y)).toBe(below);
  });
});
