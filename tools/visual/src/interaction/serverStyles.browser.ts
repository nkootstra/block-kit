// Interaction tests, run in the engines SBK_ENGINES names: see helpers.ts.
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { join } from "node:path";
import type { Browser, Page } from "playwright";
import { PACKAGE } from "../paths";
import { inlineFonts } from "../render/fonts";
import { bundle } from "../render/renderer";
import { routeSamples } from "../samples";
import { ENGINES } from "./harness";
import { fixture, inEachEngine } from "./helpers";

setDefaultTimeout(30_000);

const SITE = "https://app.invalid/";
/** Styles from the site's own files only: a browser then ignores every `style` attribute. */
const POLICY = "style-src 'self'";

/** What the package sets in `style`, and what it moves on the page. */
const PROPERTIES = [
  "background-color",
  "background-image",
  "fill",
  "grid-template-columns",
  "list-style-type",
  "max-height",
  "stroke",
  "text-align",
  "transform",
  "white-space",
];

inEachEngine((engine) => {
  describe("a server-rendered message on a page that forbids inline styles", () => {
    let browser: Browser;
    let script: string;
    let style: string;
    /** Where a server's HTML comes from: a page without a message of its own. */
    let server: Page;
    beforeAll(async () => {
      [script, style] = await Promise.all([
        bundle(join(import.meta.dir, "serverPage.tsx"), PACKAGE, { grammars: false }),
        bundle(join(import.meta.dir, "../render/page.css"), PACKAGE).then(inlineFonts),
      ]);
      browser = await ENGINES[engine].launch();
      server = await visit("");
    });
    afterAll(() => browser?.close());

    /** The site, with a server's HTML in its page and the package in files of its own. */
    async function visit(html: string, policy?: string): Promise<Page> {
      const page = await browser.newPage({
        viewport: { width: 600, height: 700 },
        locale: "en-US",
      });
      await page.route(/^https?:/, (route) => route.fulfill({ status: 404, body: "" }));
      await routeSamples(page);
      await page.route(`${SITE}**`, (route) => {
        const file = new URL(route.request().url()).pathname;
        if (file === "/block-kit.js")
          return route.fulfill({ contentType: "text/javascript", body: script });
        if (file === "/block-kit.css")
          return route.fulfill({ contentType: "text/css", body: style });
        return route.fulfill({
          contentType: "text/html",
          headers: policy ? { "content-security-policy": policy } : {},
          body: `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/block-kit.css"><div id="root">${html}</div><script src="/block-kit.js"></script>`,
        });
      });
      await page.goto(SITE);
      return page;
    }

    /** Every element of the message with its box and the styles above, once all has been drawn. */
    async function drawn(page: Page): Promise<string[]> {
      await page.waitForFunction(() => [...document.images].every((img) => img.complete));
      return page.evaluate(async (properties) => {
        const read = () =>
          [...document.querySelectorAll("#root *")].map((el) => {
            const { x, y, width, height } = el.getBoundingClientRect();
            const box = [x, y, width, height].map((side) => side.toFixed(2)).join(" ");
            const style = getComputedStyle(el);
            const values = properties.map((name) => `${name}: ${style.getPropertyValue(name)}`);
            return `<${el.tagName.toLowerCase()} ${el.getAttribute("class")}> ${box} ${values.join("; ")}`;
          });
        // Images and charts are sized in renders that follow the first: wait until nothing changes.
        let last = read();
        for (let still = 0; still < 5;) {
          await new Promise((frame) => requestAnimationFrame(frame));
          const now = read();
          still = now.join() === last.join() ? still + 1 : 0;
          last = now;
        }
        return last;
      }, PROPERTIES);
    }

    /** A page with the message as a server sends it, before anything has hydrated it. */
    async function open(blocks: unknown[], policy?: string) {
      const html = await server.evaluate((b) => window.serverHtml(b), blocks);
      return visit(html, policy);
    }

    it.each([
      ["the photo of an image block", "catalog/image/no-title"],
      ["emoji", "catalog/rich-text/emoji"],
      ["the columns of a data table", "catalog/table/paginated-data-table"],
      ["the alignment of a table", "extra/fidelity/table/mixed"],
      ["the alignment of a Markdown table", "extra/fidelity/markdown/long-content"],
      ["the colors of an area chart", "catalog/data-visualization/area-multi-series"],
      ["the colors of a bar chart", "catalog/data-visualization/bar-multi-series"],
      ["the colors of a pie chart", "catalog/data-visualization/pie-dominant-segment"],
      ["the cards beside a carousel's first", "catalog/card-and-carousel/carousel"],
      ["the color of a callout", "catalog/callout/callout"],
      ["the numbering of nested lists", "extra/fidelity/rich-text-rich-text-list/many-items"],
      ["the height of a rich text field", "extra/fidelity/rich-text-input/initial-value"],
      ["the swatch of a color", "extra/rich-text/mentions-and-styles"],
    ])("draws %s once hydrated, as without the policy", async (_what, name) => {
      const { blocks = [] } = await fixture(name);
      const [free, strict] = await Promise.all([open(blocks), open(blocks, POLICY)]);
      try {
        // The policy does its work: the server's HTML alone lacks the styles.
        const lost = await strict.evaluate(
          () =>
            [...document.querySelectorAll<HTMLElement>("#root [style]")].filter(
              (el) => el.style.length === 0,
            ).length,
        );
        expect(lost).toBeGreaterThan(0);
        const errors = await Promise.all(
          [free, strict].map((page) => page.evaluate((b) => window.hydrate(b), blocks)),
        );
        const [expected, actual] = await Promise.all([drawn(free), drawn(strict)]);
        expect(errors).toEqual([[], []]);
        const differences = actual.flatMap((line, i) =>
          line === expected[i] ? [] : [{ expected: expected[i], actual: line }],
        );
        expect(differences.slice(0, 3)).toEqual([]);
        expect(actual).toHaveLength(expected.length);
      } finally {
        await Promise.all([free.close(), strict.close()]);
      }
    });
  });
});
