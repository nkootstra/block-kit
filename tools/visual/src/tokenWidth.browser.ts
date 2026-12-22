// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// A picked member's or channel's token in a reference, once its real name became a placeholder.
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { collectTextRuns } from "./collectTextRuns";
import { releaseNameWidths } from "./redact";
import { compareTextRuns } from "./textRuns";

setDefaultTimeout(30_000);

const SNAPSHOT = await Bun.file(join(import.meta.dir, "snapshot.js")).text();
const ROOT = ".p-bkb_preview__message";

let browser: Browser;
let page: Page;
beforeAll(async () => {
  browser = await chromium.launch();
  page = await browser.newPage({ viewport: { width: 600, height: 200 } });
});
afterAll(() => browser.close());

// Slack's token in a multi-select: an icon, the name and the remove cross, then the field's input.
// `gap` is the space before the cross.
const field = (name: string, gap = 4) =>
  `<!doctype html><body style="margin:0"><div class="p-bkb_preview__message" style="width:400px;font:15px sans-serif;color:#111;background:#fff">` +
  `<div style="display:flex;flex-wrap:wrap;width:400px"><span class="c-token" style="display:flex;padding:0 4px;background:#eee">` +
  `<span class="c-token__content" style="display:flex"><span style="display:block;width:18px"></span>` +
  `<span class="c-channel_entity__name" style="display:block;overflow:hidden">${name}</span></span>` +
  `<span id="remove" style="display:block;margin-left:${gap}px">x</span></span>` +
  `<span id="after">Pick more</span></div></div></body>`;

/** The field as a capture froze it around `real`, with the name then swapped for the placeholder. */
async function redactedReference(real: string, placeholder: string): Promise<string> {
  await page.setContent(field(real));
  await page.addScriptTag({ content: `window.sbkSnapshot = ${SNAPSHOT};` });
  const html = await page.evaluate(() =>
    (window as unknown as { sbkSnapshot: (win: Window) => Promise<string> }).sbkSnapshot(window),
  );
  return html.replace(`>${real}<`, `>${placeholder}<`);
}

/** What the comparison sees of a page: its text runs and its pixels. */
async function look(html: string) {
  await page.setContent(html);
  return {
    runs: await page.evaluate(collectTextRuns, ROOT),
    pixels: await page.locator(ROOT).screenshot(),
  };
}

const moved = (slack: Awaited<ReturnType<typeof look>>, ours: Awaited<ReturnType<typeof look>>) =>
  compareTextRuns(slack.runs, ours.runs)
    .differences.filter((d) => d.property === "x")
    .map((d) => d.text);

describe("releaseNameWidths, on a picked token", () => {
  for (const [length, real] of [
    ["longer", "a-much-longer-channel-name"],
    ["shorter", "ada"],
  ] as const) {
    it(`draws the token around the placeholder when the real name was ${length}`, async () => {
      const reference = await redactedReference(real, "channel-one");
      const ours = await look(field("channel-one"));
      // As frozen, the cross and the input stay where the real name put them.
      expect(moved(await look(reference), ours)).toEqual(["x", "Pick more"]);

      const slack = await look(releaseNameWidths(reference));
      expect(moved(slack, ours)).toEqual([]);
      expect(slack.pixels.equals(ours.pixels)).toBe(true);
    });
  }

  it("still leaves a cross that sits a pixel off to be reported", async () => {
    const slack = await look(
      releaseNameWidths(await redactedReference("a-much-longer-channel-name", "channel-one")),
    );
    const ours = await look(field("channel-one", 5));
    expect(moved(slack, ours)).toEqual(["x", "Pick more"]);
    expect(slack.pixels.equals(ours.pixels)).toBe(false);
  });

  it("keeps the frozen width of a token that shows no placeholder name", async () => {
    const reference = await redactedReference("Urgent", "Red");
    expect(releaseNameWidths(reference)).toBe(reference);
  });
});
