// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// Text a reference froze on one line, drawn with font hinting on (compare.ts --hinting).
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { collectTextRuns } from "./collectTextRuns";
import { fitTitles, keepLines } from "./hintedLines";
import { contentSizes, releaseSizes } from "./hintedSizes";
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
const CHART = "catalog/data-visualization/line-negative-values@mobile";

/** The layout width and turning point of the page's rotated title. */
const title = (page: Page) =>
  page.evaluate(() => {
    const el = [...document.querySelectorAll("span")].find(
      (span) => getComputedStyle(span).rotate === "-90deg",
    )!;
    const { width, transformOrigin } = getComputedStyle(el);
    return { width: Number.parseFloat(width), pivot: Number.parseFloat(transformOrigin) };
  });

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

  it.skipIf(process.platform !== "linux")(
    "turns a chart's axis title around the middle macOS gave it, until fitTitles",
    async () => {
      const html = await readReference(FIXTURES, CHART);
      await Promise.all([load(plain, html), load(hinted, html)]);
      const frozen = { width: 49.25, pivot: 24.625 };
      expect(await title(hinted)).toEqual(frozen);

      expect(await fitTitles(hinted, plain)).toBe(1);
      // Hinted letters are whole pixels wide.
      const { width, pivot } = await title(hinted);
      expect(width % 1).toBe(0);
      expect(pivot).toBe(width / 2);
      expect(await title(plain)).toEqual(frozen);
    },
  );

  it.skipIf(process.platform !== "linux")(
    "keeps a name in the width macOS gave it, until releaseSizes",
    async () => {
      const html = await readReference(FIXTURES, TAG);
      await Promise.all([load(plain, html), load(hinted, html)]);
      const name = (page: Page) =>
        page.locator("[data-ref='1']").evaluate((el) => el.getBoundingClientRect().width);
      expect([await name(plain), await name(hinted)]).toEqual([62.0625, 62.0625]);

      await releaseSizes(hinted, await plain.evaluate(contentSizes));
      // Hinted letters are whole pixels wide.
      expect([await name(plain), await name(hinted)]).toEqual([62.0625, 63]);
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

/** A chart's axis title as Slack lays it out: turned around its middle, centered along the axis. */
const axis = (style: string) =>
  `<div style="position:relative;width:200px;height:200px"><div style="display:flex;align-items:center;justify-content:center;position:absolute;left:20px;top:0;width:18px;height:200px;font:700 13px/18px sans-serif"><span style="display:block;flex-shrink:0;rotate:-90deg;${style}">People (delta)</span></div></div>`;
const OURS = "white-space:nowrap;";
const sized = (width: number, pivot = width / 2) =>
  `${OURS}height:18px;width:${width}px;flex-basis:${width}px;transform-origin:${pivot}px 9px;`;

/** The width the title takes without hinting. */
async function titleWidth(): Promise<number> {
  await loadReference(plain, frozen(axis(OURS)));
  return plain.evaluate(() => {
    const span = document.querySelector("span")!;
    span.style.rotate = "none";
    return span.getBoundingClientRect().width;
  });
}

describe("fitTitles", () => {
  it("gives a title the size and turning point of its own text", async () => {
    await loadReference(hinted, wider(frozen(axis(OURS))));
    const ours = await title(hinted);
    const width = await titleWidth();
    expect(ours.width).toBeGreaterThan(width + 3);

    await loadBoth(axis(sized(width)));
    const before = await plain.content();
    expect(await fitTitles(hinted, plain)).toBe(1);
    expect(await title(hinted)).toEqual(ours);
    expect(await plain.content()).toBe(before);
  });

  it("leaves a title that takes its frozen width with hinting too", async () => {
    const body = axis(sized(await titleWidth()));
    await loadReference(plain, frozen(body));
    await loadReference(hinted, frozen(body));
    const before = await hinted.content();
    expect(await fitTitles(hinted, plain)).toBe(0);
    expect(await hinted.content()).toBe(before);
  });

  // What Slack itself sized or placed differently is a difference to report.
  for (const [what, style] of [
    ["a title Slack gave another width than its text", (width: number) => sized(width + 1)],
    ["a title Slack turned around another point", (width: number) => sized(width, width / 2 + 1)],
    ["a title that isn't turned", (width: number) => `${sized(width)}rotate:none;`],
  ] as const) {
    it(`leaves ${what}`, async () => {
      await loadBoth(axis(style(await titleWidth())));
      const before = await hinted.content();
      expect(await fitTitles(hinted, plain)).toBe(0);
      expect(await hinted.content()).toBe(before);
    });
  }

  it("still leaves a title of ours that is really off to be reported", async () => {
    await loadBoth(axis(sized(await titleWidth())));
    await fitTitles(hinted, plain);
    const area = "#sbk-reference > *";
    const slack = await hinted.evaluate(collectTextRuns, area);
    const slackPixels = await hinted.locator(area).screenshot();

    const against = async (style: string) => {
      await loadReference(hinted, wider(frozen(axis(OURS + style))));
      const ours = await hinted.evaluate(collectTextRuns, area);
      return {
        findings: compareTextRuns(slack, ours).findings,
        samePixels: (await hinted.locator(area).screenshot()).equals(slackPixels),
      };
    };
    expect(await against("")).toEqual({ findings: [], samePixels: true });
    // A turned title is read letter by letter.
    const letters = "P|0 e|0 o|0 p|0 l|0 e|1 (|0 d|0 e|2 l|1 t|0 a|0 )|0".split(" ");
    expect(await against("position:relative;left:1px")).toEqual({
      findings: letters.map((letter) => `x|${letter}`),
      samePixels: false,
    });
    expect(await against("position:relative;top:1px")).toEqual({
      findings: letters.map((letter) => `y|${letter}`),
      samePixels: false,
    });
    expect(await against("font-size:14px")).toEqual({
      findings: expect.arrayContaining(letters.map((letter) => `font-size|${letter}`)),
      samePixels: false,
    });
    // Turned the other way, or onto two lines, every letter is somewhere else.
    const misplaced = {
      findings: letters.flatMap((letter) => [`x|${letter}`, `y|${letter}`]),
      samePixels: false,
    };
    expect(await against("rotate:90deg")).toEqual(misplaced);
    expect(await against("white-space:normal;width:50px")).toEqual(misplaced);
  });
});
