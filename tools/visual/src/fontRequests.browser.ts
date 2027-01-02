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

/**
 * Draws `html` at 15px and gives the font files the page asked for, without their common prefix and
 * extension, and the width of each element in it.
 */
async function drawn(html: string): Promise<{ files: string[]; widths: number[] }> {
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
    const widths = await page.evaluate(() =>
      [...document.body.querySelectorAll("*")].map((el) => el.getBoundingClientRect().width),
    );
    return { files: files.toSorted(), widths };
  } finally {
    await page.close();
  }
}

const requested = async (html: string) => (await drawn(html)).files;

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

  // One file, so each letter is kerned against the one beside it, as in Slack.
  it.each([
    ["Vietnamese", "Việc kiểm tra đã kết thúc, người dùng ở Mỹ, 250.000₫"],
    ["Romanian", "Echipa își pregătește lansarea, ŞEDINŢĂ"],
  ])("are only the Latin ones for %s", async (_language, text) => {
    expect(await requested(text)).toEqual(["latin-regular"]);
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

// A browser kerns letters only within one file, so a word whose letters come from two is wider than
// in Slack.
describe("text with letters past plain Latin", () => {
  const width = async (tag: string, text: string) => {
    const { widths } = await drawn(`<${tag} style="white-space: nowrap">${text}</${tag}>`);
    expect(widths).toHaveLength(1);
    return widths[0]!;
  };

  // The widths extra/fidelity/font/vietnamese records.
  it.each([
    ["b", "Việc kiểm tra kết thúc lúc 9 giờ sáng", 240.05],
    ["i", "Người dùng ở Huế và Đà Nẵng đều truy cập được", 307.05],
    ["span", "Ẩn ẫ ậ ắ ằ ẳ ẵ ặ ẹ ẻ ẽ ể ễ ỉ ị ọ ỏ ổ ỗ ộ ớ ở ỡ ợ ụ ủ ứ ừ ử ữ ự", 372.66],
  ])("is as wide in <%s> as in Slack in Vietnamese: %s", async (tag, text, slack) => {
    expect(await width(tag, text)).toBeCloseTo(slack, 1);
  });

  // The widths Chromium gives the text in Slack's own font files: no fixture has Romanian. Older
  // Romanian text has a cedilla (ş, ţ) where today's has a comma (ș, ț).
  it.each([
    ["span", "Ță", 14.81],
    ["b", "Ță", 15.2],
    ["span", "VIAȚĂ ÎN ȚARĂ, FAȚĂ", 143.23],
    ["b", "ȘTIRE: ȘEDINȚA ÎNCEPE LA ȘASE, ÎN ȚARĂ", 290.73],
    ["span", "Țara așteaptă: echipa își pregătește lansarea și notița", 342.97],
    ["span", "Ţă", 14.81],
    ["b", "ŞTIRE: ŞEDINŢA ÎNCEPE LA ŞASE, ÎN ŢARĂ", 290.73],
  ])("is as wide in <%s> as in Slack in Romanian: %s", async (tag, text, slack) => {
    expect(await width(tag, text)).toBeCloseTo(slack, 1);
  });
});
