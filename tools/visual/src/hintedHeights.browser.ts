// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// Text a reference froze at a number of lines, taking another with font hinting on
// (compare.ts --hinting).
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { collectTextRuns } from "./collectTextRuns";
import { contentHeights, fitHeights, lineCounts } from "./hintedHeights";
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
const spaced = (html: string, spacing: string) =>
  html.replace("<body", `<style>*{letter-spacing:${spacing}}</style><body`);
const preview = (body: string) =>
  `<!doctype html><body style="margin:0;background:#fff"><style>*{box-sizing:border-box}</style><div class="${PREVIEW.slice(1)}" style="width:320px;font:15px/22px sans-serif">${body}</div></body>`;

/** What snapshot.js makes of `body`: every box at the size it has without hinting. */
async function freeze(body: string): Promise<string> {
  await loadReference(plain, preview(body));
  await plain.addScriptTag({ content: `window.sbkSnapshot = ${SNAPSHOT}` });
  return plain.evaluate(() =>
    (window as unknown as { sbkSnapshot: () => Promise<string> }).sbkSnapshot(),
  );
}

const WIDER = "0.5px";
const NARROWER = "-0.5px";

/** Text that takes three lines of a label, and `lines` with letters `spacing` wider. */
async function threeLines(spacing: string, lines: number): Promise<string> {
  await loadReference(plain, preview(`<p style="margin:0"></p>`));
  return plain.locator("p").evaluate(
    (p, [wide, wanted]) => {
      const takes = (letterSpacing: string) => {
        p.style.letterSpacing = letterSpacing;
        return p.clientHeight / 22;
      };
      for (let words = 1; words < 200; words++) {
        p.textContent = "to ".repeat(words).trim();
        if (takes("0px") === 3 && takes(wide) === wanted) return p.textContent;
      }
      throw new Error(`no text goes from 3 lines to ${wanted}`);
    },
    [spacing, lines] as const,
  );
}
let WORDS: string;
beforeAll(async () => {
  WORDS = await threeLines(WIDER, 4);
});

/** An input block: a label over a field, in a column as a message's blocks are. */
const input = ({ label = "", field = "", text = WORDS } = {}) =>
  `<div style="display:flex;flex-direction:column"><div style="display:flex"><label style="flex:none;width:320px;padding-bottom:8px;${label}"><span>${text}</span></label></div><div style="height:36px;padding:6px 12px;border:1px solid #888;${field}">Pick some</div></div>`;

const look = async (area: string) => ({
  runs: await hinted.evaluate(collectTextRuns, area),
  pixels: await hinted.locator(area).screenshot(),
});

/** What the comparison reports for `ours` against Slack's `slack` where text is `spacing` wider. */
async function differences(slack: string, ours: string, { spacing = WIDER, fit = true } = {}) {
  const reference = await freeze(slack);
  await loadReference(plain, reference);
  await loadReference(hinted, spaced(reference, spacing));
  if (fit) await fitHeights(hinted, plain);
  const theirs = await look("#sbk-reference > *");
  await loadReference(hinted, spaced(preview(ours), spacing));
  const here = await look(PREVIEW);
  return {
    findings: compareTextRuns(theirs.runs, here.runs).findings,
    samePixels: here.pixels.equals(theirs.pixels),
  };
}
const SAME = { findings: [], samePixels: true };

describe("a label that takes another number of lines with font hinting on", () => {
  for (const [what, spacing, lines] of [
    ["one more", WIDER, 4],
    ["one fewer", NARROWER, 2],
  ] as const) {
    it(`has the field under it where ours has, at ${what}`, async () => {
      const block = input({ text: await threeLines(spacing, lines) });
      // Frozen, the same markup doesn't match itself.
      const frozen = await differences(block, block, { spacing, fit: false });
      expect(frozen.findings).toEqual(["y|Pick some|0"]);

      expect(await differences(block, block, { spacing })).toEqual(SAME);
    });
  }

  for (const [what, ours] of [
    ["padding", { label: "padding-bottom:9px" }],
    ["line height", { label: "line-height:23px" }],
    ["a margin over the field", { field: "margin-top:1px" }],
  ] as const) {
    it(`still reports ${what} of ours`, async () => {
      const { findings, samePixels } = await differences(input(), input(ours));
      expect(findings).toContain("y|Pick some|0");
      expect(samePixels).toBe(false);
    });
  }

  it("still reports a field of ours that is 1px taller", async () => {
    const { samePixels } = await differences(input(), input({ field: "height:37px" }));
    expect(samePixels).toBe(false);
  });

  it("still reports a label of ours that breaks a line sooner", async () => {
    const { findings } = await differences(input(), input({ label: "padding-right:60px" }));
    expect(findings).not.toEqual([]);
  });

  it("keeps a height Slack gave its box", async () => {
    // 1px more than its three lines and padding: the fourth runs over the field, which stays put.
    const slack = input({ label: "height:75px" });
    expect(await differences(slack, slack)).toEqual(SAME);
    expect((await differences(slack, input())).findings).toContain("y|Pick some|0");
  });
});

describe("the boxes fitHeights looks at", () => {
  it("are none where every text takes the lines it took", async () => {
    const reference = await freeze(input({ text: "Pick a color" }));
    await loadReference(plain, reference);
    await loadReference(hinted, spaced(reference, WIDER));
    const before = await hinted.content();
    expect(await fitHeights(hinted, plain)).toBe(0);
    expect(await hinted.content()).toBe(before);
  });

  // A layer's place was measured along with its height: snapshot.js puts a popover in the reference
  // and a dialog beside it.
  for (const [kind, before, after] of [
    ["popover", `<div id="sbk-reference"><div data-sbk-layer="popover">`, "</div></div>"],
    ["dialog", `<div data-sbk-layer="dialog" style="width:max-content">`, "</div>"],
  ] as const) {
    it(`are none in a ${kind}`, async () => {
      const message = await freeze(input());
      const root = `<div id="sbk-reference">`;
      const end = message.lastIndexOf("</div>");
      const start = message.indexOf(root);
      const reference =
        message.slice(0, start) +
        before +
        message.slice(start + root.length, end) +
        after +
        message.slice(end + "</div>".length);
      await loadReference(plain, reference);
      await loadReference(hinted, spaced(reference, WIDER));
      const layer = await hinted.content();
      // The label does take another line.
      expect(await fitHeights(hinted, plain)).toBe(1);
      expect(await hinted.content()).toBe(layer);
    });
  }

  it("are left as they were in the page without hinting", async () => {
    await loadReference(plain, await freeze(input()));
    const before = await plain.content();
    const label = (await plain.evaluate(lineCounts))[0]![0];
    expect((await plain.evaluate(contentHeights, [label])).length).toBeGreaterThan(1);
    expect(await plain.content()).toBe(before);
  });
});
