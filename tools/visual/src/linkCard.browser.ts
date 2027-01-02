// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// Placing a frozen link card by where its link is on a screen with one device pixel to a CSS pixel.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { placeLinkCard } from "./linkCard";
import { ROOT } from "./paths";

let browser: Browser;
let page: Page;
let lato: string;
beforeAll(async () => {
  browser = await chromium.launch();
  page = await browser.newPage();
  // The package's own font, so that the height of a line's text is the same on every system.
  const file = join(ROOT, "packages/block-kit/fonts/block-kit-text-latin-regular.woff2");
  lato = Buffer.from(await Bun.file(file).arrayBuffer()).toString("base64");
});
afterAll(() => browser.close());

/** A message with a link in a line of text `line` px down, and a 90.5px high card recorded at `top`. */
async function place({ font, line, top }: { font: string; line: number; top: number }) {
  await page.setContent(
    `<style>@font-face{font-family:Lato;src:url(data:font/woff2;base64,${lato})}</style>
    <body style="margin:0;padding-top:${Math.max(0, -top)}px"><div id="sbk-reference" style="position:relative;width:512px;height:300px">
      <div style="position:absolute;top:${line}px;font:${font} Lato">See <a data-ref="6">the changelog</a></div>
      <div data-sbk-layer="popover" style="position:absolute;left:17px;top:${top}px"><div style="width:280px;height:90.5px"></div></div>
    </div></body>`,
  );
  await page.evaluate(() => document.fonts.load("13px Lato"));
  const placed = await page.evaluate(placeLinkCard, '[data-ref="6"]');
  const style = await page.evaluate(() => ({
    top: document.querySelector<HTMLElement>("[data-sbk-layer]")!.style.top,
    padding: document.body.style.paddingTop,
    zoom: document.documentElement.style.zoom,
  }));
  return { placed, ...style };
}
const SMALL = "13px/19.5px";
const NORMAL = "15px/22.5px";

describe("placeLinkCard", () => {
  // extra/fidelity/plan/link-details@link-card: the link is at 84px on the capture's screen, and at
  // 83.5px on the comparison's.
  it("moves the card up with a link that is half a pixel higher on this screen", async () => {
    expect(await place({ font: SMALL, line: 82.5, top: -18 })).toEqual({
      placed: -19,
      top: "-19px",
      padding: "19px",
      zoom: "",
    });
  });

  // catalog/agents/task-card@link-card: 48.5px there and 48px here, which round to the same pixel.
  it("leaves a card that is on the same pixel on both screens", async () => {
    expect(await place({ font: SMALL, line: 47, top: -54 })).toMatchObject({
      placed: null,
      top: "-54px",
    });
  });

  it.each([-17, -19])("leaves a card at %ipx, where the rule doesn't put it", async (top) => {
    expect(await place({ font: SMALL, line: 82.5, top })).toMatchObject({
      placed: null,
      top: `${top}px`,
    });
  });

  // The link is at 84.5px on both screens, so its card belongs at -18px on both.
  it.each([-17, -18, -19])("leaves a card at %ipx over a link that doesn't move", async (top) => {
    expect(await place({ font: NORMAL, line: 82.5, top })).toMatchObject({
      placed: null,
      top: `${top}px`,
    });
  });
});
