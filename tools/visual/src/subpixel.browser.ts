// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// Moving our root onto the reference root's fraction of a pixel, as compare.ts does.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { type Browser, chromium, type Page } from "playwright";
import { alignRoot, moveRoot, rootOrigin, subpixelShift } from "./subpixel";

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

// A dialog our overlay centred on a half pixel (452.5 in a 1425px window), and its list, which our
// popover put on a whole pixel 12.5px in; Slack's dialog starts on a whole pixel with its list 12px
// in (contexts/multi_static_select/accessory@open-hover-option-1).
const dialogAndList = (left: number) =>
  `<body style="margin:0"><div id="dialog" style="position:absolute;top:20px;left:${left}px;width:120px;height:40px;border:1px solid #000"></div>` +
  `<div id="list" style="position:absolute;top:70px;left:${Math.round(left + 12)}px;width:90px;height:20px;border:1px solid #000"></div></body>`;
const boxes = () =>
  page.evaluate(() =>
    ["#dialog", "#list"].map((s) => document.querySelector(s)!.getBoundingClientRect().x),
  );

describe("alignRoot", () => {
  it("moves only the root onto the reference's fraction, bringing a whole-pixel list back to its offset", async () => {
    await page.setContent(dialogAndList(40.5));
    expect(await boxes()).toEqual([40.5, 53]);
    expect(await alignRoot(page, "#dialog, #list", { x: 0, y: 0 })).toEqual({ dx: 0.5, dy: 0 });
    expect(await boxes()).toEqual([41, 53]);
  });

  it("leaves a root that already starts at the reference's fraction", async () => {
    await page.setContent(dialogAndList(40));
    expect(await alignRoot(page, "#dialog, #list", { x: 7, y: 20 })).toEqual({ dx: 0, dy: 0 });
    expect(await boxes()).toEqual([40, 52]);
  });
});
