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
    for (const off of [-1.5, 1.5]) {
      it(`gives "${label}" the height of the font that draws it here, ${off}px off`, async () => {
        const own = await ownHeight(button(label, 0));
        const { before, released, after } = await replay(button(label, own + off));
        expect(before.label).toBe(own + off);
        expect(released).toBe(1);
        expect(after.label).toBe(own);
        expect(after.box).toEqual([120, 40]);
        expect(after.middle).toBeCloseTo(before.middle, 0);
      });
    }

    for (const off of [-2, 2]) {
      it(`keeps a height of "${label}" that no font explains, ${off}px off`, async () => {
        const own = await ownHeight(button(label, 0));
        const { released, after } = await replay(button(label, own + off));
        expect(released).toBe(0);
        expect(after.label).toBe(own + off);
      });
    }
  }

  for (const [what, html] of [
    ["a label the recorded font draws", (height: number) => button("Approve", height)],
    [
      "a label with a line height of its own",
      (height: number) => button("مراجعة", height, "line-height:20px"),
    ],
    [
      "text outside a button",
      (height: number) => `<p>${button("مراجعة", height).replace(/<\/?button[^>]*>/g, "")}</p>`,
    ],
  ] as const) {
    it(`keeps the recorded height of ${what}`, async () => {
      const own = await ownHeight(html(0));
      const { released, after } = await replay(html(own + 1));
      expect(released).toBe(0);
      expect(after.label).toBe(own + 1);
    });
  }
});
