// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// A reference's table, scrolled sideways, drawn with font hinting on (compare.ts --hinting).
import { afterAll, beforeAll, beforeEach, describe, expect, it, setDefaultTimeout } from "bun:test";
import { type Browser, chromium, type Page } from "playwright";
import { collectTextRuns } from "./collectTextRuns";
import { contentSizes, releaseSizes } from "./hintedSizes";
import { launchOptions } from "./launch";
import { loadReference } from "./loadReference";
import { restoreScroll, type Scroller, scrollOursToEnd } from "./scrollers";
import { compareTextRuns } from "./textRuns";

setDefaultTimeout(30_000);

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

const COLUMNS = ["Region", "First quarter", "Second quarter", "Total"];
const table = (padding = 8, lastPadding = padding) =>
  `<div data-ref="1" style="width:200px;overflow-x:auto;scrollbar-width:none"><table style="border-collapse:collapse"><tr>${COLUMNS.map(
    (text, i) =>
      `<td style="white-space:nowrap;padding:4px ${i === COLUMNS.length - 1 ? lastPadding : padding}px;border:1px solid #888">${text}</td>`,
  ).join("")}</tr></table></div>`;
const body = (root: string, content: string) =>
  `<!doctype html><body style="margin:0;background:#fff"><style>*{box-sizing:border-box}</style><div id="${root}"><div style="width:220px;font:15px/22px sans-serif">${content}</div></div></body>`;

/** Slack's table with its widths frozen, and its scroller as the snapshot records it at `offset`. */
let reference: string;
let recorded: (offset: "end" | number) => Scroller[];
beforeEach(async () => {
  await loadReference(plain, body("sbk-reference", table()));
  const { html, scroller } = await plain.evaluate(() => {
    const el = document.querySelector("[data-ref]")!;
    const measured = { scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
    const parts = [...el.querySelectorAll<HTMLElement>("*")];
    const sizes = parts.map((part) => part.getBoundingClientRect().width);
    parts.forEach((part, i) => (part.style.width = `${sizes[i]}px`));
    return { html: document.documentElement.outerHTML, scroller: measured };
  });
  reference = `<!doctype html>${html}`;
  const end = scroller.scrollWidth - scroller.clientWidth;
  recorded = (offset) => [
    { ref: "1", ...scroller, scrollLeft: offset === "end" ? end : end - offset },
  ];
});

const left = () => hinted.locator("[data-ref]").evaluate((el) => el.scrollLeft);

/** Draws the reference in the hinted page as the comparison does. */
async function drawReference(scrollers: Scroller[], hinting = true): Promise<void> {
  await loadReference(plain, reference);
  await loadReference(hinted, wider(reference));
  await releaseSizes(hinted, await plain.evaluate(contentSizes));
  await restoreScroll(hinted, scrollers, hinting);
}

/** What the comparison finds between Slack's table and `ours`, both scrolled to their end. */
async function differences(ours: string, hinting = true): Promise<string[]> {
  await drawReference(recorded("end"), hinting);
  const theirs = await hinted.evaluate(collectTextRuns, "#sbk-reference > *");
  await loadReference(hinted, wider(body("sbk-render", ours)));
  await scrollOursToEnd(hinted);
  return compareTextRuns(theirs, await hinted.evaluate(collectTextRuns, "#sbk-render > *"))
    .findings;
}

describe("a table Slack scrolled to its end, with font hinting on", () => {
  it("stands at its end, where the same table of ours does", async () => {
    // At the recorded offset, the same markup doesn't match itself.
    expect(await differences(table(), false)).toContain("x|Total|0");
    expect(await differences(table())).toEqual([]);
  });

  it("still reports a cell of ours with other padding", async () => {
    expect(await differences(table(9))).toContain("x|Second quarter|0");
    expect(await differences(table(8, 9))).toContain("x|Total|0");
  });

  for (const short of [1, 2, 20])
    it(`replays an offset ${short}px short of the end as recorded`, async () => {
      const [scroller] = recorded(short);
      await drawReference([scroller!]);
      expect(await left()).toBe(scroller!.scrollLeft);
    });
});

describe("a table Slack scrolled to its end, without font hinting", () => {
  it("stands at the recorded offset", async () => {
    const [scroller] = recorded("end");
    await drawReference([scroller!], false);
    expect(await left()).toBe(scroller!.scrollLeft);
  });
});
