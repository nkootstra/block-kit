// Interaction tests, run in the engines SBK_ENGINES names: see helpers.ts.
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { join } from "node:path";
import type { Browser, Page } from "playwright";
import { FIXTURES, PACKAGE } from "../paths";
import { inlineFonts } from "../render/fonts";
import { bundle } from "../render/renderer";
import { routeSamples } from "../samples";
import { ENGINES } from "./harness";
import { becomes, inEachEngine } from "./helpers";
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
          // A pie needs no measured width.
          const { width } = box.querySelector<SVGSVGElement>(".sbk-chart__svg")!.viewBox.baseVal;
          return !width || Math.abs(width - room) < 1;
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

  describe("server-rendered blocks on a page that forbids inline styles", () => {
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

  // Slack's charts are 360px tall at any width. The server doesn't know the width, so it draws for
  // Slack's usual 406px; until the page hydrates, that drawing has to stand in for the real one.
  describe("a server-rendered chart before it hydrates", () => {
    /** Each chart of the page: its box, the scale of its drawing, and where that starts. */
    const charts = (page: Page) =>
      page.evaluate(() =>
        [...document.querySelectorAll(".sbk-chart")].map((chart) => {
          const svg = chart.querySelector(".sbk-chart__svg")!;
          const box = svg.getBoundingClientRect();
          const mark = chart.querySelector<SVGGraphicsElement>(
            ".sbk-chart__tick, .sbk-chart__slice",
          )!;
          // How the browser draws the mark's own units: a text with a letter as wide as it is tall.
          const { a, b, c, d } = mark.getScreenCTM()!;
          const round = (n: number) => Math.round(n * 100) / 100;
          return {
            size: [round(box.width), round(box.height)],
            scale: [round(a), round(b), round(c), round(d)],
          };
        }),
      );
    const chart = (type: string) => ({
      type: "data_visualization",
      title: "Sales",
      chart:
        type === "pie"
          ? {
              type,
              segments: [
                { label: "Free", value: 1 },
                { label: "Paid", value: 1 },
              ],
            }
          : {
              type,
              series: [
                {
                  name: "2026",
                  data: ["Mon", "Tue", "Wed"].map((label, i) => ({ label, value: i + 1 })),
                },
              ],
            },
    });
    const TYPES = ["bar", "line", "area", "pie"];
    const home = { type: "home", blocks: TYPES.map(chart) } as unknown as ServerPayload;
    const cards = (page: Page) =>
      page.evaluate(() => ({
        tops: [...document.querySelectorAll(".sbk-dataviz")].map((el) =>
          Math.round(el.getBoundingClientRect().top),
        ),
        height: document.documentElement.scrollHeight,
      }));

    // Content of 374px (the narrowest card), 406px (a desktop message), 436px and wider.
    it.each([[374], [406], [436], [700]])(
      "is as tall at %dpx wide as after it, with nothing stretched",
      async (width) => {
        const page = await open(home);
        try {
          await page.setViewportSize({ width: 1000, height: 700 });
          await page.addStyleTag({
            content: `.sbk-dataviz-scroll { width: ${width + 26}px; max-width: none; }`,
          });
          // A drawing for 406px shrinks as a whole into less, and is as large as it will be in more.
          const scale = Math.round(Math.min(1, width / 406) * 100) / 100;
          const found = { size: [width, 360], scale: [scale, 0, 0, scale] };
          const whole = { size: [width, 360], scale: [1, 0, 0, 1] };
          expect(await charts(page)).toEqual([found, found, found, whole]);
          const before = await cards(page);
          expect(await page.evaluate((p) => window.hydrate(p), home)).toEqual([]);
          await becomes(() => charts(page), [whole, whole, whole, whole]);
          expect(await cards(page)).toEqual(before);
        } finally {
          await page.close();
        }
      },
    );

    it("has a pie in the middle, as large as after it", async () => {
      const page = await open(home);
      try {
        await page.addStyleTag({ content: ".sbk-dataviz-scroll { width: 400px }" });
        const pie = await page.evaluate(() => {
          const svg = document.querySelector(".sbk-chart__svg--pie")!.getBoundingClientRect();
          const [right, left] = [
            ...document.querySelectorAll<SVGPathElement>(".sbk-chart__slice"),
          ].map((slice) => {
            const { x, width } = slice.getBBox();
            const at = slice.getScreenCTM()!;
            return [x * at.a + at.e - svg.x, (x + width) * at.a + at.e - svg.x].map(Math.round);
          });
          return { left, right };
        });
        // Radius 144 around the middle of 374px.
        expect(pie).toEqual({ left: [43, 187], right: [187, 331] });
      } finally {
        await page.close();
      }
    });
  });
});
