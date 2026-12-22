// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// Text a reference froze on one line, drawn with font hinting on (compare.ts --hinting).
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { collectTextRuns } from "./collectTextRuns";
import { keepLines } from "./hintedLines";
import { launchOptions } from "./launch";
import { loadReference } from "./loadReference";
import { FIXTURES, ROOT } from "./paths";
import { readReference } from "./referenceFile";
import { compareTextRuns } from "./textRuns";

setDefaultTimeout(30_000);

// The package's Lato, inlined: the reference pages come without a server or network.
const FONTS = join(ROOT, "packages/block-kit/fonts");
const css = await Bun.file(join(FONTS, "fonts.css")).text();
const files = [
  ...new Set([...css.matchAll(/url\(["']?([^"')]+\.woff2)["']?\)/g)].map((m) => m[1]!)),
];
let faces = css;
for (const file of files) {
  const data = Buffer.from(await Bun.file(join(FONTS, file)).arrayBuffer()).toString("base64");
  faces = faces.replaceAll(file, `data:font/woff2;base64,${data}`);
}

let hintedBrowser: Browser;
let plainBrowser: Browser;
let hinted: Page;
let plain: Page;
beforeAll(async () => {
  [hintedBrowser, plainBrowser] = await Promise.all([
    chromium.launch(launchOptions({ hinting: true })),
    chromium.launch(launchOptions()),
  ]);
  [hinted, plain] = await Promise.all([hintedBrowser.newPage(), plainBrowser.newPage()]);
  for (const page of [hinted, plain]) await page.route(/^https?:/, (route) => route.abort());
});
afterAll(() => Promise.all([hintedBrowser.close(), plainBrowser.close()]));

async function load(page: Page, html: string): Promise<void> {
  // Slack's own files can't load here, and a failed face would shadow the package's.
  await loadReference(page, html.replace(/@font-face \{[^}]*\}/g, ""));
  await page.addStyleTag({ content: faces });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

const texts = async (page: Page) =>
  (await page.evaluate(collectTextRuns, "#sbk-reference > *")).map((run) => run.text);

const TAG = "extra/fidelity/rich-text-tag/default@mobile";

describe("a reference with font hinting on", () => {
  // The premise. macOS lays text out the same either way, so only Linux can show it.
  it.skipIf(process.platform !== "linux")(
    "wraps text Slack drew on one line, in the width macOS gave it, until keepLines",
    async () => {
      const html = await readReference(FIXTURES, TAG);
      await Promise.all([load(plain, html), load(hinted, html)]);
      const slack = await texts(plain);
      expect(slack).toEqual(["Your App", "APP", "12:00 PM", "See", "In progress"]);
      expect(await texts(hinted)).toEqual(
        expect.arrayContaining(["Your", "App", "In", "progress"]),
      );

      await keepLines(hinted, plain);
      expect(await texts(hinted)).toEqual(slack);
    },
  );
});

// Hinting widens text on Linux only. Here letter spacing does, so these run anywhere.
const frozen = (body: string) =>
  `<!doctype html><body style="margin:0"><div id="sbk-reference"><div style="font:15px/22px sans-serif;width:300px">${body}</div></div></body>`;
const wider = (html: string) =>
  html.replace("<body", "<style>body{letter-spacing:0.3px}</style><body");

/** The width `text` takes on one line without hinting: what a snapshot freezes its box at. */
async function widthOf(text: string): Promise<number> {
  await loadReference(plain, frozen(`<span id="text" style="white-space:nowrap">${text}</span>`));
  return plain.$eval("#text", (el) => Math.ceil(el.getBoundingClientRect().width * 64) / 64);
}

async function loadBoth(body: string): Promise<void> {
  await loadReference(plain, frozen(body));
  await loadReference(hinted, wider(frozen(body)));
}

describe("keepLines", () => {
  it("keeps a label on the line its frozen box was sized for", async () => {
    await loadBoth(`<div style="width:${await widthOf("Your App")}px">Your App</div>`);
    expect(await texts(hinted)).toEqual(["Your", "App"]);

    expect(await keepLines(hinted, plain)).toBe(1);
    expect(await texts(hinted)).toEqual(["Your App"]);
  });

  it("keeps a word whole that its frozen box would break", async () => {
    await loadBoth(
      `<div style="overflow-wrap:break-word;width:${await widthOf("Label")}px"><b style="font-weight:400">Label</b></div>`,
    );
    expect(await texts(hinted)).toEqual(["Labe", "l"]);

    expect(await keepLines(hinted, plain)).toBe(1);
    expect(await texts(hinted)).toEqual(["Label"]);
  });

  it("leaves text Slack wrapped on the lines it wrapped to", async () => {
    // A narrow note inside a line of text: neither its lines nor the text around it may change.
    await loadBoth(
      `<div style="width:60px">Select options</div><div>See <span style="display:inline-block;width:60px">Pick some</span></div>`,
    );
    const slack = await texts(plain);
    expect(slack).toEqual(["Select", "options", "See", "Pick", "some"]);

    expect(await keepLines(hinted, plain)).toBe(0);
    expect(await texts(hinted)).toEqual(slack);
  });

  it("still leaves text that wraps in ours and not in Slack's to be reported", async () => {
    const body = (width: number) => `<div style="width:${width}px">Your App</div>`;
    await loadBoth(body(await widthOf("Your App")));
    await keepLines(hinted, plain);
    const slack = await hinted.evaluate(collectTextRuns, "#sbk-reference > *");

    const against = async (width: number) => {
      await loadReference(hinted, wider(frozen(body(width))));
      return compareTextRuns(slack, await hinted.evaluate(collectTextRuns, "#sbk-reference > *"))
        .findings;
    };
    expect(await against(200)).toEqual([]);
    expect(await against(50)).toEqual(["missing|Your App|0", "extra|Your|0", "extra|App|0"]);
  });
});
