// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// Text a reference froze on one line, drawn with font hinting on (compare.ts --hinting).
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { collectTextRuns } from "./collectTextRuns";
import { launchOptions } from "./launch";
import { loadReference } from "./loadReference";
import { FIXTURES, ROOT } from "./paths";
import { readReference } from "./referenceFile";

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

describe("a reference with font hinting on", () => {
  // The premise. macOS lays text out the same either way, so only Linux can show it.
  it.skipIf(process.platform !== "linux")(
    "wraps text Slack drew on one line, in the width macOS gave it",
    async () => {
      const html = await readReference(FIXTURES, "extra/fidelity/rich-text-tag/default@mobile");
      await Promise.all([load(plain, html), load(hinted, html)]);
      expect(await texts(plain)).toEqual(expect.arrayContaining(["Your App", "In progress"]));
      expect(await texts(hinted)).toEqual(
        expect.arrayContaining(["Your", "App", "In", "progress"]),
      );
    },
  );
});
