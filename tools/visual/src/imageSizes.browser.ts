// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { type Browser, chromium, type Page } from "playwright";
import { giveSizesOwnImages, withoutSize } from "./imageSizes";
import { launchOptions } from "./launch";
import { waitForImages } from "./remoteImages";
import { SAMPLES } from "./samples";

const PHOTO = "https://files.slack.com/files-pri/T0000001-F0000001/file";
const FILE = join(SAMPLES, "beagle.e3711bc4.jpg");

let browser: Browser;
let page: Page;
let requested: string[];
beforeAll(async () => {
  browser = await chromium.launch(launchOptions());
});
afterAll(() => browser.close());
beforeEach(async () => {
  requested = [];
  page = await browser.newPage();
  await page.route(/^https:/, async (route) => {
    requested.push(route.request().url());
    // A changed URL answers late, so a picture taken without waiting for it shows no image.
    if (route.request().url() !== PHOTO) await Bun.sleep(200);
    await route.fulfill({ path: FILE, contentType: "image/jpeg" });
  });
});

const SMALL = `<div id="small" style="position: absolute; left: 0; top: 0; width: 20px; height: 20px;
  background: url(${PHOTO}) 50% 50% / cover"></div>`;
const LARGE = `<img id="large" src="${PHOTO}" style="position: absolute; left: 0; top: 60px;
  width: 36px; height: 36px">`;

// Leaving the page first drops the sizes it has kept of an image.
const show = async (html: string) => {
  await page.goto("about:blank");
  await page.setContent(`<body style="margin: 0; background: #fff">${html}</body>`);
};
const settle = async () => {
  await giveSizesOwnImages(page, 5_000);
  await waitForImages(page, "our", 5_000, new Map());
};
const drawn = async (id: string) => (await page.locator(`#${id}`).screenshot()).toString("base64");

describe("giveSizesOwnImages", () => {
  it("draws a small image the same after a larger one of the same file", async () => {
    await show(SMALL);
    await settle();
    const alone = await drawn("small");

    // Loaded with the page, but drawn once the larger one has been.
    await show(`<style>.later { visibility: hidden }</style>
      <div id="group" class="later">${SMALL}</div>${LARGE}`);
    await settle();
    await drawn("large");
    await page.locator("#group").evaluate((el) => el.classList.remove("later"));

    expect(await drawn("small")).toBe(alone);
  });

  it("waits for a background image it changed", async () => {
    await show(SMALL);
    await settle();
    const alone = await drawn("small");

    await show(SMALL + LARGE);
    await giveSizesOwnImages(page, 5_000);

    expect(await drawn("small")).toBe(alone);
  });

  it("leaves an image shown at one size alone", async () => {
    await show(SMALL + SMALL);

    await settle();

    expect(new Set(requested)).toEqual(new Set([PHOTO]));
  });

  it("keeps the rest of a URL, and changes nothing the second time", async () => {
    const photo = `${PHOTO}?c=1&url=x#top`;
    await show(
      `<img src="${photo}" width="20" height="20"><img src="${photo}" width="36" height="36">`,
    );
    const urls = () => page.evaluate(() => [...document.images].map((img) => img.src));

    await settle();
    const changed = await urls();
    await settle();

    expect(changed.map(withoutSize)).toEqual([photo, photo]);
    expect(new Set(changed).size).toBe(2);
    expect(await urls()).toEqual(changed);
  });
});
