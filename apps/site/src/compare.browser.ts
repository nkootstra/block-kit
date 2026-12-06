// Needs Chromium, Firefox and WebKit (`bunx playwright install chromium firefox webkit`) and a built
// site; run with `bun run --cwd apps/site test:browser`, which builds it first.
//
// The "Check it against Slack" comparison: its divider must land exactly where the reader clicks
// or drags, and move with the arrow keys.
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Browser, chromium, firefox, type Page, webkit } from "playwright";

setDefaultTimeout(60_000);

const DIST = resolve(import.meta.dir, "../dist");
let server: ReturnType<typeof Bun.serve>;

beforeAll(() => {
  if (!existsSync(join(DIST, "index.html"))) throw new Error("Build the site first: bun run build");
  server = Bun.serve({
    port: 0,
    async fetch(request) {
      const path = decodeURIComponent(new URL(request.url).pathname);
      const file = Bun.file(join(DIST, path.endsWith("/") ? `${path}index.html` : path));
      return (await file.exists())
        ? new Response(file)
        : new Response("Not found", { status: 404 });
    },
  });
});
afterAll(() => server?.stop(true));

/** The divider line's centre, in page pixels. */
async function lineCentre(page: Page): Promise<number> {
  const line = (await page.locator(".compare__line").boundingBox())!;
  return line.x + line.width / 2;
}

/** The divider line's centre, after setting the split through the slider. */
async function dividerAt(page: Page, value: number): Promise<number> {
  await page.locator("[data-compare-range]").evaluate((el, v) => {
    const input = el as HTMLInputElement;
    input.value = String(v);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);
  return lineCentre(page);
}

const ENGINES = { chromium, firefox, webkit } as const;
const WIDTHS = [1280, 390] as const;
const FRACTIONS = [0.1, 0.3, 0.5, 0.7, 0.9] as const;

for (const [name, engine] of Object.entries(ENGINES)) {
  describe(name, () => {
    let browser: Browser;
    beforeAll(async () => {
      browser = await engine.launch();
    });
    afterAll(() => browser?.close());

    for (const width of WIDTHS) {
      it(`puts the divider where the reader clicks and drags at ${width}px`, async () => {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        await page.goto(`${server.url}`);
        await page.locator("#compare").scrollIntoViewIfNeeded();
        const box = (await page.locator("[data-compare]").boundingBox())!;
        const y = box.y + box.height / 4;
        const offsets: number[] = [];
        for (const f of FRACTIONS) {
          const x = Math.round(box.x + box.width * f);
          await page.mouse.click(x, y);
          offsets.push(Math.round(((await lineCentre(page)) - x) * 10) / 10);
        }
        // A drag follows the pointer and ends where it's let go.
        const from = Math.round(box.x + box.width * 0.2);
        const to = Math.round(box.x + box.width * 0.8);
        await page.mouse.move(from, y);
        await page.mouse.down();
        await page.mouse.move(to, y, { steps: 5 });
        await page.mouse.up();
        offsets.push(Math.round(((await lineCentre(page)) - to) * 10) / 10);
        console.log(`${name} ${width}px divider − pointer: ${offsets.join(", ")}`);
        expect(Math.max(...offsets.map(Math.abs))).toBeLessThanOrEqual(1);
        await page.close();
      });

      it(`moves the divider with the arrow keys at ${width}px`, async () => {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        await page.goto(`${server.url}`);
        await page.locator("#compare").scrollIntoViewIfNeeded();
        await dividerAt(page, 50);
        await page.locator("[data-compare-range]").focus();
        await page.keyboard.press("ArrowRight");
        await page.keyboard.press("ArrowRight");
        const state = await page.locator("[data-compare]").evaluate((el) => ({
          split: (document.querySelector("[data-compare-range]") as HTMLInputElement).value,
          line: getComputedStyle(el).getPropertyValue("--split").trim(),
        }));
        expect(state).toEqual({ split: "52", line: "52%" });
        await page.close();
      });

      for (const pageTheme of ["light", "dark"] as const) {
        it(`shows one Slack theme at a time on a ${pageTheme} page at ${width}px`, async () => {
          const page = await browser.newPage({ viewport: { width, height: 900 } });
          await page.addInitScript((t) => localStorage.setItem("theme", t), pageTheme);
          await page.goto(`${server.url}`);
          await page.locator("#compare").scrollIntoViewIfNeeded();
          /** The Slack themes whose captures and caption are on screen. */
          const shown = () =>
            page.evaluate(() => {
              const visible = (selector: string) =>
                [...document.querySelectorAll<HTMLElement>(selector)]
                  .filter((el) => el.getClientRects().length > 0)
                  .map((el) => el.dataset.compareTheme);
              return {
                captures: visible(".compare__set[data-compare-theme]"),
                caption: visible(".compare__caption [data-compare-theme]"),
              };
            });
          // Until the reader picks one, the captures follow the page.
          expect(await shown()).toEqual({ captures: [pageTheme], caption: [pageTheme] });
          for (const theme of ["light", "dark", "light"] as const) {
            await page.locator(`[data-slack-theme-option="${theme}"]`).click();
            expect(await shown()).toEqual({ captures: [theme], caption: [theme] });
          }
          await page.close();
        });
      }

      it(`fits the page at ${width}px`, async () => {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        await page.goto(`${server.url}`);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - window.innerWidth,
        );
        expect(overflow).toBeLessThanOrEqual(0);
        await page.close();
      });
    }
  });
}
