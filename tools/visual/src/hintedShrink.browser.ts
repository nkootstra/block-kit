// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// A row of columns a reference froze after they shrank to fit, drawn with font hinting on
// (compare.ts --hinting).
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { collectTextRuns } from "./collectTextRuns";
import { shrunkColumns } from "./hintedShrink";
import { contentSizes, releaseSizes } from "./hintedSizes";
import { launchOptions } from "./launch";
import { loadReference } from "./loadReference";
import { compareTextRuns } from "./textRuns";

setDefaultTimeout(30_000);

const SNAPSHOT = await Bun.file(join(import.meta.dir, "snapshot.js")).text();
const PREVIEW = ".p-bkb_preview__message";

let browser: Browser;
let hinted: Page;
let plain: Page;
beforeAll(async () => {
  browser = await chromium.launch(launchOptions());
  [hinted, plain] = await Promise.all([browser.newPage(), browser.newPage()]);
});
afterAll(() => browser.close());

// Hinting changes text widths on Linux only. Here letter spacing does, so these run anywhere.
const wider = (html: string) =>
  html.replace("<body", "<style>*{letter-spacing:0.3px}</style><body");
const preview = (body: string) =>
  `<!doctype html><body style="margin:0;background:#fff"><style>*{box-sizing:border-box}</style><div class="${PREVIEW.slice(1)}" style="width:432px;font:15px/22px sans-serif">${body}</div></body>`;

/** Slack's `slack`, frozen as snapshot.js does and loaded in both pages. */
async function loadFrozen(slack: string): Promise<void> {
  await loadReference(plain, preview(slack));
  await plain.addScriptTag({ content: `window.sbkSnapshot = ${SNAPSHOT}` });
  const reference = await plain.evaluate(() =>
    (window as unknown as { sbkSnapshot: () => Promise<string> }).sbkSnapshot(),
  );
  await loadReference(plain, reference);
  await loadReference(hinted, wider(reference));
}

/** The columns `shrunkColumns` frees in `slack`. */
async function freed(slack: string) {
  await loadFrozen(slack);
  return plain.evaluate(shrunkColumns, await plain.evaluate(contentSizes));
}

const look = async (area: string) => ({
  runs: await hinted.evaluate(collectTextRuns, area),
  pixels: await hinted.locator(area).screenshot(),
});

/** What the comparison reports for `ours` against Slack's `slack`, with hinting on. */
async function differences(slack: string, ours: string) {
  await loadFrozen(slack);
  const sizes = await plain.evaluate(contentSizes);
  await releaseSizes(hinted, [...sizes, ...(await plain.evaluate(shrunkColumns, sizes))]);
  const theirs = await look("#sbk-reference > *");
  await loadReference(hinted, wider(preview(ours)));
  const here = await look(PREVIEW);
  return {
    findings: compareTextRuns(theirs.runs, here.runs).findings,
    samePixels: here.pixels.equals(theirs.pixels),
  };
}

const HEADER = "Fallback demo";
const SECTION =
  "Your client does not recognize this block, so it is showing the fallback instead of dropping the content.";
const CONTEXT = "Rendered via the fallback convention";
/** The row of catalog/reference/fallback-canary: two columns as wide as the row, one as its text. */
const row = ({ css = "", header = "width:100%", section = "width:100%", context = "" } = {}) =>
  `<div style="display:flex;${css}"><div style="${header}">${HEADER}</div><div style="${section}">${SECTION}</div><div style="${context}"><div>${CONTEXT}</div></div></div>`;

describe("columns that shrank to fit their row, with font hinting on", () => {
  it("shrink again by the width their text has there", async () => {
    expect(await differences(row(), row())).toEqual({ findings: [], samePixels: true });
  });

  it("leaves the page without hinting as it was", async () => {
    await loadFrozen(row());
    const before = await plain.content();
    const sizes = await plain.evaluate(contentSizes);
    expect(await plain.evaluate(shrunkColumns, sizes)).toHaveLength(3);
    expect(await plain.content()).toBe(before);
  });
});

describe("a difference in ours, on columns that shrank", () => {
  for (const [what, ours] of [
    ["a column with a width of its own", row({ header: "flex:none;width:160px" })],
    ["a column that starts narrower than the row", row({ header: "width:95%" })],
    ["a column that doesn't shrink", row({ context: "flex:none" })],
    ["columns that share the row evenly", row({ context: "width:100%" })],
    ["a least width Slack's column doesn't have", row({ context: "min-width:120px" })],
    ["padding in a column", row({ context: "padding-left:2px" })],
    ["a gap between the columns", row({ css: "gap:2px" })],
    ["a row that starts 1px later", row({ css: "margin-left:1px" })],
  ] as const) {
    it(`reports ${what}`, async () => {
      const { findings, samePixels } = await differences(row(), ours);
      expect(findings).not.toEqual([]);
      expect(samePixels).toBe(false);
    });
  }
});

describe("columns that keep their recorded widths", () => {
  const short = (css: string) => `<div style="${css}">Your App</div>`;
  for (const [what, slack] of [
    [
      "widths Slack gave them",
      row({
        header: "flex:none;width:170px",
        section: "flex:none;width:170px",
        context: "flex:none;width:92px",
      }),
    ],
    ["a row with room to spare", `<div style="display:flex">${short("").repeat(3)}</div>`],
    ["one that doesn't shrink", row({ header: "flex:none;width:120px" })],
    ["one a least width stopped", row({ context: "min-width:120px" })],
    [
      "a text beside a select, which is as narrow as it goes",
      `<div style="display:flex;width:320px"><div style="flex:1 1 0">${CONTEXT}</div><div style="flex:none"><i style="display:block;width:190px;height:20px"></i></div></div>`,
    ],
    [
      "one as wide as what it holds, where shrinking gives that width too",
      // 320 * 320 / (320 + 2 * 109.47) is 190 as well.
      `<div style="display:flex;width:320px"><div style="flex:1 1 0">${`<i style="display:inline-block;width:109.47px;height:20px"></i>`.repeat(2)}</div><div style="flex:none"><i style="display:block;width:190px;height:20px"></i></div></div>`,
    ],
    [
      "one text that fills what a fixed box leaves",
      `<div style="display:flex">${short("flex:none;width:100px")}<div style="flex:1 1 0">${CONTEXT} as Slack draws it</div></div>`,
    ],
    [
      "two that share the row evenly",
      `<div style="display:flex">${`<div style="flex:1 1 0">${CONTEXT}</div>`.repeat(2)}</div>`,
    ],
  ] as const) {
    it(`${what}`, async () => {
      expect(await freed(slack)).toEqual([]);
    });
  }
});
