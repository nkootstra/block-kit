// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// Taking back the width snapshot.js adds to a wrapping row, where the row isn't packed from its start.
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { collectTextRuns } from "./collectTextRuns";
import { undoRowAllowance } from "./rowAllowance";
import { compareTextRuns } from "./textRuns";

setDefaultTimeout(30_000);

const SNAPSHOT = await Bun.file(join(import.meta.dir, "snapshot.js")).text();
const ROOT = ".p-bkb_preview__message";

let browser: Browser;
let page: Page;
beforeAll(async () => {
  browser = await chromium.launch();
  page = await browser.newPage({ viewport: { width: 600, height: 300 } });
});
afterAll(() => browser.close());

// catalog's pie-twelve-segments: twelve entries centered over several lines in a 406px chart.
// `left` moves the whole legend, as a real layout difference would.
const legend = (justify = "center", left = 0) =>
  `<!doctype html><body style="margin:0"><div class="p-bkb_preview__message" style="width:406px;font:13px sans-serif">` +
  `<div style="display:flex;width:406px"><div id="row" style="display:flex;flex-wrap:wrap;gap:4px 12px;justify-content:${justify};width:100%;position:relative;left:${left}px">` +
  Array.from({ length: 12 }, (_, i) => `<span class="entry">Segment ${i + 1}</span>`).join("") +
  `</div></div></div></body>`;

const entries = () =>
  page.$$eval(".entry", (els) =>
    els.map((el) => {
      const { x, y } = el.getBoundingClientRect();
      return { x, y };
    }),
  );
const rowWidth = () => page.$eval("#row", (el) => el.getBoundingClientRect().width);

/** Lays the legend out live, then replaces it with its replayed snapshot. */
async function freeze(justify?: string) {
  await page.setContent(legend(justify));
  const live = await entries();
  await page.addScriptTag({ content: `window.sbkSnapshot = ${SNAPSHOT};` });
  const html = await page.evaluate(() =>
    (window as unknown as { sbkSnapshot: (win: Window) => Promise<string> }).sbkSnapshot(window),
  );
  await page.setContent(html);
  return live;
}

/** A frozen row in a 100px parent, as snapshot.js writes one: `width` includes any allowance. */
const frozenRow = (width: number, itemWidth: number) =>
  `<div style="display:flex;width:100px"><div id="row" style="display:flex;flex-wrap:wrap;justify-content:center;width:${width}px;flex:0 0 ${width}px">` +
  `<i class="entry" style="flex:0 0 ${itemWidth}px;height:10px"></i>`.repeat(2) +
  `</div></div>`;

describe("undoRowAllowance", () => {
  for (const justify of ["center", "flex-end"]) {
    it(`puts a legend packed to ${justify} back where it was laid out live`, async () => {
      const live = await freeze(justify);
      // Twelve entries, twelve 64ths: the frozen row sticks out of its 406px parent.
      expect(await rowWidth()).toBe(406.1875);
      expect(await entries()).not.toEqual(live);

      expect(await page.evaluate(undoRowAllowance)).toBe(1);
      expect(await rowWidth()).toBe(406);
      expect(await entries()).toEqual(live);
    });
  }

  it("leaves a row packed from its start as it was frozen", async () => {
    const live = await freeze("flex-start");
    expect(await page.evaluate(undoRowAllowance)).toBe(0);
    expect(await rowWidth()).toBe(406.1875);
    expect(await entries()).toEqual(live);
  });

  // The allowance exists so a full row doesn't drop its last item to a second line on replay.
  it("keeps the width of a row that would wrap without it", async () => {
    await page.setContent(frozenRow(100.03125, 50.015625));
    expect(await page.evaluate(undoRowAllowance)).toBe(0);
    expect(await rowWidth()).toBe(100.03125);
    const [first, second] = await entries();
    expect(second!.y).toBe(first!.y);
  });

  it("leaves a row that overflows its parent by anything but the allowance", async () => {
    await page.setContent(frozenRow(101, 20));
    expect(await page.evaluate(undoRowAllowance)).toBe(0);
    expect(await rowWidth()).toBe(101);
  });

  it("still leaves a legend that really sits a pixel off to be reported", async () => {
    await freeze();
    await page.evaluate(undoRowAllowance);
    const slack = await page.evaluate(collectTextRuns, ROOT);
    const slackPixels = await page.locator(ROOT).screenshot();

    const against = async (left: number) => {
      await page.setContent(legend("center", left));
      const ours = await page.evaluate(collectTextRuns, ROOT);
      return {
        moved: compareTextRuns(slack, ours).differences.filter((d) => d.property === "x").length,
        samePixels: (await page.locator(ROOT).screenshot()).equals(slackPixels),
      };
    };
    expect(await against(0)).toEqual({ moved: 0, samePixels: true });
    expect(await against(1)).toEqual({ moved: 12, samePixels: false });
  });
});
