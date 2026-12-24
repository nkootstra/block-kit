// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// Which of the package's font files a page downloads, and what text drawn from two of them measures.
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { join } from "node:path";
import { type Browser, chromium } from "playwright";
import { launchOptions } from "./launch";
import { ROOT } from "./paths";

setDefaultTimeout(30_000);

const FONTS = join(ROOT, "packages/block-kit/fonts");
const SITE = "https://fonts.test";

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch(launchOptions());
});
afterAll(() => browser.close());

/** The font files a page asks for to draw `html`, without their common prefix and extension. */
async function requested(html: string): Promise<string[]> {
  const page = await browser.newPage();
  try {
    const files: string[] = [];
    await page.route(/^https?:/, async (route) => {
      const { pathname } = new URL(route.request().url());
      if (pathname === "/") {
        return route.fulfill({
          contentType: "text/html; charset=utf-8",
          body: `<!doctype html><link rel="stylesheet" href="/fonts.css"><body style="font: 15px 'Slack-Lato'">${html}`,
        });
      }
      const file = pathname.slice(1);
      if (file.endsWith(".woff2")) files.push(/^block-kit-text-(.+)\.woff2$/.exec(file)![1]!);
      return route.fulfill({
        contentType: file.endsWith(".css") ? "text/css" : "font/woff2",
        body: Buffer.from(await Bun.file(join(FONTS, file)).arrayBuffer()),
      });
    });
    await page.goto(`${SITE}/`);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    return files.toSorted();
  } finally {
    await page.close();
  }
}

describe("the font files a page downloads", () => {
  it("are only the Latin ones for text in English, French, German or Spanish", async () => {
    expect(
      await requested("Deploy finished: “€5 – 10” • 7 × 2 ↑ <b>Größe, façade, ¿señor?</b>"),
    ).toEqual(["latin-bold", "latin-regular"]);
  });

  it("add no symbol file for an emoji or a symbol the files don't have", async () => {
    expect(await requested("✅ ⚠️ ❤ ▶ ★ ⇒ ✓")).toEqual(["latin-regular"]);
  });

  it("add one file, in the style it's drawn in, for an arrow or a math sign", async () => {
    expect(await requested("main → production, 5 ≤ 10")).toEqual([
      "latin-regular",
      "symbols-regular",
    ]);
    // The page's own style also loads: it sets the height of the line.
    expect(await requested("<b>main → production</b>")).toEqual([
      "latin-bold",
      "latin-regular",
      "symbols-bold",
    ]);
  });

  it("add the Vietnamese file for Vietnamese, beside the Latin ones its other letters are in", async () => {
    expect(await requested("Việc kiểm tra đã kết thúc")).toEqual([
      "latin-ext-regular",
      "latin-regular",
      "vietnamese-regular",
    ]);
  });

  it.each([
    ["Cyrillic", "Сборка готова, усі перевірки пройшли", "cyrillic-regular"],
    ["Greek", "Η έκδοση είναι έτοιμη", "greek-regular"],
  ])("add one file for %s", async (_script, text, file) => {
    expect(await requested(text)).toEqual([file, "latin-regular"]);
  });

  it("add one other file for a superscript, a fraction or a circled number", async () => {
    expect(await requested("x⁵ ⅓ №5 ①")).toEqual(["latin-regular", "symbols-ext-regular"]);
  });
});
