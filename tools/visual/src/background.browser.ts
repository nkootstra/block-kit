// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// Our render page takes the background of the reference it's compared with, as compare.ts gives it.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { PNG } from "pngjs";
import { type Browser, chromium, type Page } from "playwright";
import { useReferenceBackground } from "./background";

let browser: Browser;
let page: Page;
beforeAll(async () => {
  browser = await chromium.launch();
  page = await browser.newPage({ viewport: { width: 512, height: 40 } });
});
afterAll(() => browser.close());

// The render page: the playground's grey body, and a message 36px narrower than the Builder's
// preview, which keeps that gutter free for its block menus.
const RENDER = `<!doctype html><html><head><style>html,body{margin:0;background:#f8f8f8}</style></head>
  <body><div id="sbk-render" style="width:476px;height:40px;background:#fff"></div></body></html>`;
const reference = (background: string) =>
  `<!doctype html><html><head><style>\nhtml,body{margin:0;padding:0;background:${background}}\n</style></head><body></body></html>`;

async function gutter(background: string) {
  await page.setContent(RENDER);
  await useReferenceBackground(page, reference(background));
  const png = PNG.sync.read(await page.screenshot());
  const i = (20 * png.width + 500) * 4;
  return [...png.data.subarray(i, i + 3)];
}

describe("useReferenceBackground", () => {
  it("draws the gutter right of a light message white, as Slack's preview is", async () => {
    expect(await gutter("rgb(255, 255, 255)")).toEqual([255, 255, 255]);
  });

  it("draws it in Slack's dark page colour for a dark reference", async () => {
    expect(await gutter("rgb(26, 29, 33)")).toEqual([26, 29, 33]);
  });
});
