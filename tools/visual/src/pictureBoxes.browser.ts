// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { type Browser, chromium, type Page } from "playwright";
import { launchOptions } from "./launch";
import { pictureBoxes } from "./pictureBoxes";

setDefaultTimeout(30_000);

let browser: Browser;
let page: Page;
beforeAll(async () => {
  browser = await chromium.launch(launchOptions());
  page = await browser.newPage();
});
afterAll(() => browser.close());

const PIXEL = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const at = (x: number, y: number) =>
  `position:absolute;left:${x}px;top:${y}px;width:20px;height:20px;`;
const boxes = async (body: string, selector = "#root") => {
  await page.setContent(
    `<body style="margin:0"><div id="root" style="position:absolute;left:10px;top:30px;width:200px;height:100px">${body}</div></body>`,
  );
  return page.evaluate(pictureBoxes, selector);
};
const box = (x: number, y: number, width = 20, height = 20) => ({ x, y, width, height });

describe("pictureBoxes", () => {
  it("finds emoji and images, from the corner of the first root", async () => {
    expect(await boxes(`<img src="${PIXEL}" style="${at(5, 6)}">`)).toEqual([box(5, 6)]);
    expect(await boxes(`<div style="${at(5, 6)}background-image:url(${PIXEL})"></div>`)).toEqual([
      box(5, 6),
    ]);
    expect(
      await boxes(
        `<svg style="${at(5, 6)}" viewBox="0 0 20 20"><image href="${PIXEL}" width="10" height="10"/></svg>`,
      ),
    ).toEqual([box(5, 6, 10, 10)]);
  });

  it("leaves out icons and plain boxes, whose lines and fills the check is for", async () => {
    expect(
      await boxes(
        `<svg style="${at(5, 6)}"><path d="M0 0h9"/></svg><div style="${at(40, 6)}background:red url('data:image/svg+xml,<svg/>')"></div><div style="${at(80, 6)}background-image:linear-gradient(red,blue)"></div>`,
      ),
    ).toEqual([]);
  });

  it("leaves out an image's own border and padding", async () => {
    expect(
      await boxes(
        `<img src="${PIXEL}" style="${at(5, 6)}border:1px solid red;padding:2px;box-sizing:content-box">`,
      ),
    ).toEqual([box(8, 9)]);
  });

  it("takes only the part a scroller shows", async () => {
    const scroller = (left: number) =>
      `<div style="${at(0, 0)}overflow:hidden"><img src="${PIXEL}" style="${at(left, 0)}"></div>`;
    expect(await boxes(scroller(12))).toEqual([box(12, 0, 8, 20)]);
    expect(await boxes(scroller(40))).toEqual([]);
  });

  it("leaves out an image that isn't drawn", async () => {
    expect(
      await boxes(
        `<img src="${PIXEL}" style="${at(0, 0)}visibility:hidden"><img src="${PIXEL}" style="display:none">`,
      ),
    ).toEqual([]);
  });

  it("reads every root, and an image in two of them once", async () => {
    expect(
      await boxes(
        `<p class="menu" style="${at(50, 0)}margin:0"><img src="${PIXEL}" style="${at(0, 0)}"></p>`,
        "#root, .menu",
      ),
    ).toEqual([box(50, 0)]);
  });
});
