// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// The browser compare.ts renders references and our rendering in.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { type Browser, chromium, type Page } from "playwright";
import { LAUNCH_OPTIONS } from "./launch";

let browser: Browser;
let page: Page;
beforeAll(async () => {
  browser = await chromium.launch(LAUNCH_OPTIONS);
  page = await browser.newPage();
});
afterAll(() => browser.close());

const TEXT = `font: 15px/22px sans-serif; color: #1d1c1d; background: #fff; padding: 4px; width: 300px`;

describe("LAUNCH_OPTIONS", () => {
  // Chromium on Linux draws text with subpixel antialiasing unless the text sits in its own
  // compositing layer (a transform, an animation, will-change), where it falls back to greyscale.
  // Slack's markup and ours don't promote the same elements, so their text came out differently.
  it("draws text in a compositing layer as it draws it outside one", async () => {
    await page.setContent(`<body style="margin: 0; background: #fff">
      <div id="flat" style="${TEXT}">Are you sure? This sentence wraps.</div>
      <div id="layer" style="${TEXT}; will-change: transform">Are you sure? This sentence wraps.</div>
    </body>`);

    const flat = await page.locator("#flat").screenshot();
    const layer = await page.locator("#layer").screenshot();

    expect(Buffer.compare(flat, layer)).toBe(0);
  });

  // Chromium redraws only the part of a tile that changed, and a slanted or curved edge cut off
  // there came out slightly different than one drawn whole.
  it("draws a shape the same after a repaint of part of it", async () => {
    await page.setContent(`<!doctype html><body style="margin: 0; background: #fff">
      <svg width="300" height="300" style="display: block">
        <path d="M150 150 L150 20 A130 130 0 0 1 265 211 Z" fill="#d56a37"/>
        <path d="M150 150 L265 211 A130 130 0 1 1 150 20 Z" fill="#3b7dd8"/>
      </svg>
      <div id="box" style="position: absolute; left: 30px; top: 190px; width: 20px; height: 20px"></div>
    </body>`);
    const paintBox = (color: string) =>
      page.locator("#box").evaluate((box, color) => {
        box.style.background = color;
      }, color);

    const before = await page.screenshot();
    await paintBox("#0a0");
    const covered = await page.screenshot();
    await paintBox("");
    const after = await page.screenshot();

    expect(Buffer.compare(before, covered)).not.toBe(0);
    expect(Buffer.compare(before, after)).toBe(0);
  });
});
