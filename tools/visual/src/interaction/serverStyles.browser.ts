// Interaction tests, run in the engines SBK_ENGINES names: see helpers.ts.
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { join } from "node:path";
import type { Browser, Page } from "playwright";
import { FIXTURES, PACKAGE } from "../paths";
import { inlineFonts } from "../render/fonts";
import { bundle } from "../render/renderer";
import { routeSamples } from "../samples";
import { ENGINES } from "./harness";
import { inEachEngine } from "./helpers";
import type { ServerPayload } from "./serverPage";

setDefaultTimeout(30_000);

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
  describe("server-rendered blocks on a page that forbids inline styles", () => {
    let browser: Browser;
    /** The site: a server's HTML in its page, and the package in files of its own. */
    let site: ReturnType<typeof Bun.serve>;
    const pages = new Map<string, { html: string; policy?: string }>();
    /** Where a server's HTML comes from: a page without a message of its own. */
    let server: Page;
    beforeAll(async () => {
      const [script, style] = await Promise.all([
        bundle(join(import.meta.dir, "serverPage.tsx"), PACKAGE, { grammars: false }),
        bundle(join(import.meta.dir, "../render/page.css"), PACKAGE).then(inlineFonts),
      ]);
      const file = (body: string, type: string) =>
        new Response(body, { headers: { "content-type": type } });
      site = Bun.serve({
        port: 0,
        hostname: "127.0.0.1",
        fetch(request) {
          const { pathname } = new URL(request.url);
          if (pathname === "/block-kit.js") return file(script, "text/javascript");
          if (pathname === "/block-kit.css") return file(style, "text/css");
          const page = pages.get(pathname);
          if (!page) return new Response(null, { status: 404 });
          const response = file(
            `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/block-kit.css"><div id="root">${page.html}</div><script src="/block-kit.js"></script>`,
            "text/html",
          );
          if (page.policy) response.headers.set("content-security-policy", page.policy);
          return response;
        },
      });
      browser = await ENGINES[engine].launch();
      server = await visit("");
    });
    afterAll(async () => {
      await browser?.close();
      await site?.stop(true);
    });

    /** Opens a page of the site with this HTML in it. */
    async function visit(html: string, policy?: string): Promise<Page> {
      const page = await browser.newPage({
        viewport: { width: 600, height: 700 },
        locale: "en-US",
      });
      // Nothing comes from the network but the site itself; a sample image is its committed copy.
      await page.route(
        (url) => url.origin !== site.url.origin,
        (route) => route.fulfill({ status: 404, body: "" }),
      );
      await routeSamples(page);
      const path = `/${pages.size}`;
      pages.set(path, { html, policy });
      await page.goto(new URL(path, site.url).href);
      return page;
    }

    /** Every element of the message with its box and the styles above, once all has been drawn. */
    async function drawn(page: Page): Promise<string[]> {
      await page.waitForFunction(() => [...document.images].every((img) => img.complete));
      // A chart is drawn 406px wide until it has measured its box, which can take longer than the still
      // frames below on a busy machine.
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll(".sbk-chart")].every((box) => {
            const { paddingLeft, paddingRight } = getComputedStyle(box);
            const room = box.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
            const width = Number(box.querySelector(".sbk-chart__svg")?.getAttribute("width"));
            return Math.abs(width - room) < 1;
          }),
        undefined,
        { timeout: 10_000 },
      );
      return page.evaluate(async (properties) => {
        const read = () =>
          [...document.querySelectorAll("#root *")].map((el) => {
            const { x, y, width, height } = el.getBoundingClientRect();
            const box = [x, y, width, height].map((side) => side.toFixed(2)).join(" ");
            const style = getComputedStyle(el);
            const values = properties.map((name) => `${name}: ${style.getPropertyValue(name)}`);
            return `<${el.tagName.toLowerCase()} ${el.getAttribute("class")}> ${box} ${values.join("; ")}`;
          });
        // Images are sized in renders that follow the first: wait until nothing changes.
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

    /** A page with the payload as a server sends it, before anything has hydrated it. */
    async function open(payload: ServerPayload, policy?: string) {
      const html = await server.evaluate((p) => window.serverHtml(p), payload);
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
      ["the color bar of an attachment", "extra/fidelity/message-attachments/default"],
      ["a modal", "extra/modal/common-blocks"],
      ["a Home tab", "extra/home/common-blocks"],
    ])("draws %s once hydrated, as without the policy", async (_what, name) => {
      const payload: ServerPayload = await Bun.file(join(FIXTURES, `${name}.json`)).json();
      const [free, strict] = await Promise.all([open(payload), open(payload, POLICY)]);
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
          [free, strict].map((page) => page.evaluate((p) => window.hydrate(p), payload)),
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
