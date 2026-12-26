// What the interaction tests (*.browser.ts, next to this file) share.
//
// They check how controls look while they're hovered, pressed, focused or animating, in Chromium,
// Firefox and WebKit (`bunx playwright install chromium firefox webkit`). jsdom doesn't load the
// stylesheet, so this is where interaction styles get tested. Expected values are Slack's, from its
// Block Kit stylesheet; where an engine legitimately paints something differently, the case says
// so. SBK_ENGINES=firefox,webkit runs only those engines, so CI can run each in its own job.
//
// Each file is one component's tests. Four processes share the files; every file gets fresh globals,
// modules and environment variables, and browsers of its own. A new file needs no listing:
// package.json's scripts run every *.browser.ts here.
import { afterAll, afterEach, beforeAll, describe, expect } from "bun:test";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { FIXTURES } from "../paths";
import { createHarness, ENGINES, type Engine, type Harness, type Mount } from "./harness";

export const fixture = async (name: string): Promise<Mount> =>
  JSON.parse(await Bun.file(join(FIXTURES, `${name}.json`)).text());

export const BLUE = "rgb(18, 100, 163)"; // #1264a3, Slack's focus ring and checked blue
export const TEXT = "rgb(29, 28, 29)"; // #1d1c1d
export const CONTENT_TER = "rgb(94, 93, 96)"; // #5e5d60, Slack's `content-ter`
export const CONTENT_SEC = "rgb(69, 68, 71)"; // #454447, Slack's `content-sec`
export const SLACK_CURVE = "cubic-bezier(0.36, 0.19, 0.29, 1)";

// Shorthands for payloads.
export const plain = (text: string) => ({ type: "plain_text", text });
export const option = (value: string) => ({ text: plain(value), value });

const PROPERTIES = [
  "backgroundColor",
  "backgroundImage",
  "borderTopColor",
  "borderTopWidth",
  "boxShadow",
  "color",
  "opacity",
  "outlineColor",
  "outlineOffset",
  "outlineStyle",
  "outlineWidth",
  "textDecorationLine",
  "transitionDuration",
  "transitionProperty",
  "transitionTimingFunction",
] as const;
export type Style = Record<(typeof PROPERTIES)[number], string>;

/** The computed values this suite reads, copied out of the page. */
export async function style(page: Page, selector: string): Promise<Style> {
  return page
    .locator(selector)
    .first()
    .evaluate(
      (el, properties) => {
        const s = getComputedStyle(el) as unknown as Record<string, string>;
        return Object.fromEntries(properties.map((p) => [p, s[p]!]));
      },
      [...PROPERTIES],
    ) as Promise<Style>;
}
export const list = (value: string) => value.split(/,\s*/);

/**
 * Expects what `read` finds in the page to become `expected`. The page can be a moment behind the
 * pointer, the focus or an image: React draws in a task of its own, and WebKit scrolls to a focused
 * element later than it focuses it. A page that never gets there fails with what it last showed.
 */
export async function becomes<T>(read: () => Promise<T>, expected: T): Promise<void> {
  const end = Date.now() + 5_000;
  let found = await read();
  while (!Bun.deepEquals(found, expected) && Date.now() < end) found = await read();
  expect<unknown>(found).toEqual(expected);
}

/** The text of the focused element: a calendar day's number. */
export const focused = (page: Page) => page.evaluate(() => document.activeElement?.textContent);

/** A solid green 72 x 36 image, served inline: the harness answers every network request 404. */
export const WIDE_GREEN_ICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="72" height="36"><rect width="72" height="36" fill="#00c800"/></svg>',
)}`;

/** How far the green image paints along the element's middle row and middle column, at 1x. */
export async function greenExtent(page: Page, selector: string) {
  const { PNG } = await import("pngjs");
  const png = PNG.sync.read(
    await page.locator(selector).first().screenshot({ animations: "disabled" }),
  );
  const green = (x: number, y: number) => {
    const i = (y * png.width + x) * 4;
    return png.data[i]! < 60 && png.data[i + 1]! > 160 && png.data[i + 2]! < 60;
  };
  const midX = Math.floor(png.width / 2);
  const midY = Math.floor(png.height / 2);
  let width = 0;
  let height = 0;
  for (let x = 0; x < png.width; x++) if (green(x, midY)) width++;
  for (let y = 0; y < png.height; y++) if (green(midX, y)) height++;
  return { width, height };
}

const engines = (process.env.SBK_ENGINES?.split(",") ?? Object.keys(ENGINES)) as Engine[];
for (const engine of engines) {
  if (!(engine in ENGINES)) throw new Error(`SBK_ENGINES: no engine "${engine}"`);
}

/** Takes an icon font's rule out of the page, and puts it back with another source if given. */
export const replaceFont = (page: Page, family: string, source: "none" | "same" | "slow") =>
  page.evaluate(
    async ([family, source]) => {
      for (const sheet of document.styleSheets) {
        const at = [...sheet.cssRules].findIndex(
          (rule) => rule instanceof CSSFontFaceRule && rule.cssText.includes(family),
        );
        if (at < 0) continue;
        const rule = sheet.cssRules[at]!.cssText;
        sheet.deleteRule(at);
        if (source === "same") sheet.insertRule(rule, at);
        if (source === "slow") {
          const url = "https://fonts.invalid/icon.woff2";
          sheet.insertRule(`@font-face { font-family: "${family}"; src: url("${url}"); }`, at);
        }
        // Lay the text out, so the browser asks for the font.
        document.body.getBoundingClientRect();
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        return;
      }
      throw new Error(`the page has no ${family} font`);
    },
    [family, source] as const,
  );

/**
 * Where the middle of the ink of a field's icon is, from the field's upper left corner, on a screen of
 * `scale` pixels to a CSS pixel.
 */
export async function middle(field: Locator, scale: number) {
  const { x, y, height } = (await field.boundingBox())!;
  // The icon alone, without the field's border and its text.
  const clip = { x: x + 5, y: Math.floor(y) + 3, width: 22, height: Math.floor(height) - 5 };
  const { PNG } = await import("pngjs");
  const png = PNG.sync.read(await field.page().screenshot({ clip, fullPage: true }));
  let [ink, across, down] = [0, 0, 0];
  for (let row = 0; row < png.height; row++)
    for (let column = 0; column < png.width; column++) {
      // Green, the middle color of a pixel: Chromium on Linux gives a character colored edges, so its
      // red is a part of a pixel to one side.
      const dark = png.data[1]! - png.data[(row * png.width + column) * 4 + 1]!;
      ink += dark;
      across += dark * (column + 0.5);
      down += dark * (row + 0.5);
    }
  return { across: clip.x + across / ink / scale - x, down: clip.y + down / ink / scale - y };
}

/**
 * Draws what a page shows again on a screen of two pixels to a CSS pixel, with the field `part` of a
 * pixel down it. Chromium only rounds to the screen's own pixels when it is started for such a screen.
 */
export async function onSharpScreen(
  engine: Engine,
  shown: Page,
  selector: string,
  part: 0 | 0.5,
  look: (field: Locator) => Promise<void>,
) {
  // Only what is drawn.
  await shown.evaluate(() => document.querySelectorAll("script").forEach((el) => el.remove()));
  const html = await shown.content();
  const real = engine === "chromium";
  const browser = await ENGINES[engine].launch(
    real ? { args: ["--force-device-scale-factor=2"] } : {},
  );
  try {
    const page = await browser.newPage(real ? { viewport: null } : { deviceScaleFactor: 2 });
    await page.route(/^https?:/, (route) => route.fulfill({ status: 404, body: "" }));
    await page.setContent(html);
    expect(await page.evaluate(() => devicePixelRatio)).toBe(2);
    const field = page.locator(selector).first();
    await field.evaluate((el, part) => {
      document.body.style.margin = "0";
      const { x, y } = el.getBoundingClientRect();
      document.body.style.marginLeft = `${20 - (x % 1)}px`;
      document.body.style.marginTop = `${20 + part - (y % 1)}px`;
      return document.fonts.ready.then(() => undefined);
    }, part);
    expect((await field.boundingBox())!.y % 1).toBe(part);
    await look(field);
  } finally {
    await browser.close();
  }
}

/** Declares the tests once per engine, with a browser that opens for them and closes after. */
export function inEachEngine(
  tests: (engine: Engine, harness: Pick<Harness, "open">) => void,
): void {
  describe.each(engines)("%s", (engine) => {
    let harness: Harness;
    beforeAll(async () => {
      harness = await createHarness(engine);
    }, 120_000);
    // Optional chaining: when the browser fails to launch, the launch error is the one to report.
    afterEach(() => harness?.closePages());
    afterAll(() => harness?.close());

    tests(engine, { open: (...args) => harness.open(...args) });
  });
}

/**
 * How an element that loops looks at rest, as a comparison draws it (its animation taken off), and
 * a quarter through its cycle, where capture.js holds Slack's while it takes a reference.
 */
export const restAndQuarter = (page: Page, selector: string, property: "color" | "transform") =>
  page.locator(selector).evaluateAll(
    (els, property) =>
      els.map((el) => {
        const [loop] = el.getAnimations();
        const read = () => getComputedStyle(el)[property];
        loop!.pause();
        loop!.currentTime = (loop!.effect!.getTiming().duration as number) / 4;
        const quarter = read();
        loop!.cancel();
        return { rest: read(), quarter };
      }),
    property,
  );
