// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// The width a chart measures for its labels, with font hinting on (compare.ts --hinting).
import { afterAll, beforeAll, expect, it, setDefaultTimeout } from "bun:test";
import { join } from "node:path";
import { type Browser, chromium } from "playwright";
import { measureWithoutHinting } from "./hintedCanvas";
import { launchOptions } from "./launch";
import { ROOT } from "./paths";

setDefaultTimeout(30_000);

const LATO = Buffer.from(
  await Bun.file(
    join(ROOT, "packages/block-kit/fonts/block-kit-text-latin-regular.woff2"),
  ).arrayBuffer(),
).toString("base64");

let hinted: Browser;
let plain: Browser;
beforeAll(async () => {
  [hinted, plain] = await Promise.all([
    chromium.launch(launchOptions({ hinting: true })),
    chromium.launch(launchOptions()),
  ]);
});
afterAll(() => Promise.all([hinted?.close(), plain?.close()]));

async function labelWidths(browser: Browser, unhinted: boolean): Promise<number[]> {
  const context = await browser.newContext();
  if (unhinted) await measureWithoutHinting(context);
  const page = await context.newPage();
  const widths = await page.evaluate(async (font) => {
    document.fonts.add(await new FontFace("Label", `url(data:font/woff2;base64,${font})`).load());
    const canvas = new OffscreenCanvas(0, 0).getContext("2d")!;
    canvas.font = "400 13px Label";
    return ["Thu", "Week 12", "1,250"].map((label) => canvas.measureText(label).width);
  }, LATO);
  await context.close();
  return widths;
}

it("measures a chart's labels as wide as without hinting", async () => {
  expect(await labelWidths(hinted, true)).toEqual(await labelWidths(plain, false));
});

// Only Linux hints: elsewhere the test above passes whatever the page measures.
it.skipIf(process.platform !== "linux")("differs from what a hinted page measures", async () => {
  expect(await labelWidths(hinted, false)).not.toEqual(await labelWidths(plain, false));
});
