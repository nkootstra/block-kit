// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { type Browser, chromium, type Page } from "playwright";
import { followLabelFonts } from "./labelHeights";
import { launchOptions } from "./launch";

let browser: Browser;
let page: Page;
beforeAll(async () => {
  browser = await chromium.launch(launchOptions());
  page = await browser.newPage();
});
afterAll(() => browser.close());

/** A button as snapshot.js freezes one, its label `height` high. */
const button = (label: string, height: number, css = "line-height:normal") =>
  `<button style="display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box;width:120px;height:40px;padding:0;border:1px solid;font:700 13px sans-serif"><div style="display:block;height:${height}px;${css}">${label}</div></button>`;

const sizes = () =>
  page.evaluate(() => {
    const box = document.querySelector("button, p")!.getBoundingClientRect();
    const label = document.querySelector("div")!.getBoundingClientRect();
    return {
      box: [box.width, box.height],
      label: label.height,
      middle: label.y + label.height / 2,
    };
  });
/** The height the font gives the label by itself. */
const ownHeight = async (html: string) => {
  await page.setContent(html.replace(/(display:block;)height:[\d.]+px;/, "$1"));
  return (await sizes()).label;
};
const replay = async (html: string) => {
  await page.setContent(html);
  const before = await sizes();
  const released = await page.evaluate(followLabelFonts);
  return { before, released, after: await sizes() };
};

describe("followLabelFonts", () => {
  // extra/section/rtl-text, extra/section/cjk-text
  for (const label of ["مراجعة", "確認する"]) {
    it(`gives "${label}" the height of the font that draws it here`, async () => {
      const html = button(label, 30.5);
      const own = await ownHeight(html);
      const { before, released, after } = await replay(html);
      expect(before.label).toBe(30.5);
      expect(released).toBe(1);
      expect(after.label).toBe(own);
      expect(after.box).toEqual([120, 40]);
      expect(after.middle).toBeCloseTo(before.middle, 0);
    });
  }

  for (const [what, html] of [
    ["a label the recorded font draws", button("Approve", 30.5)],
    ["a label with a line height of its own", button("مراجعة", 30.5, "line-height:20px")],
    ["text outside a button", `<p>${button("مراجعة", 30.5).replace(/<\/?button[^>]*>/g, "")}</p>`],
  ] as const) {
    it(`keeps the recorded height of ${what}`, async () => {
      const { released, after } = await replay(html);
      expect(released).toBe(0);
      expect(after.label).toBe(30.5);
    });
  }
});
