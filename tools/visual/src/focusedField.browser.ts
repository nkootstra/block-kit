// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// Cutting off the text of a frozen field that had focus in Slack.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { type Browser, chromium, type Page } from "playwright";
import { cutFocusedField } from "./focusedField";

let browser: Browser;
let page: Page;
beforeAll(async () => {
  browser = await chromium.launch();
  page = await browser.newPage();
});
afterAll(() => browser.close());

const LONG = "Pick one of the options in this list, which has a long name";
const field = (attributes = "", style = "") =>
  `<input ${attributes} placeholder="${LONG}" style="width:120px;border:0;outline:none;caret-color:transparent;text-overflow:ellipsis;${style}">`;

const overflows = () =>
  page.$$eval("input", (els) => els.map((el) => getComputedStyle(el).textOverflow));
const drawn = async () => (await page.locator("input").first().screenshot()).toString("base64");

describe("cutFocusedField", () => {
  it("cuts off the recorded field's text and leaves every other field its …", async () => {
    await page.setContent(
      `<div data-ref="1">${field()}</div><div data-ref="2">${field()}</div>${field()}`,
    );
    expect(await page.evaluate(cutFocusedField, "2")).toBe(true);
    expect(await overflows()).toEqual(["ellipsis", "clip", "ellipsis"]);
  });

  it("finds the field when the recorded control is the field itself", async () => {
    await page.setContent(field('data-ref="7"'));
    expect(await page.evaluate(cutFocusedField, "7")).toBe(true);
    expect(await overflows()).toEqual(["clip"]);
  });

  it("leaves an open, ringed field its … when no focus is recorded for it", async () => {
    await page.setContent(
      `<div data-ref="1">${field('role="combobox" aria-expanded="true"', "box-shadow:0 0 0 1px blue")}</div><button data-ref="2">Go</button>`,
    );
    expect(await page.evaluate(cutFocusedField, undefined)).toBe(false);
    expect(await page.evaluate(cutFocusedField, "2")).toBe(false);
    expect(await page.evaluate(cutFocusedField, "99")).toBe(false);
    expect(await overflows()).toEqual(["ellipsis"]);
  });

  it("leaves a control with two fields alone, as the record doesn't say which had focus", async () => {
    await page.setContent(`<div data-ref="1">${field()}${field()}</div>`);
    expect(await page.evaluate(cutFocusedField, "1")).toBe(false);
    expect(await overflows()).toEqual(["ellipsis", "ellipsis"]);
  });

  // The premise, for a placeholder and for a value: Chromium draws no … in a field that has focus.
  // So the cut reference equals a field of ours with focus, and one without focus still differs.
  for (const [what, attributes] of [
    ["placeholder", 'data-ref="1"'],
    ["value", `data-ref="1" value="${LONG}"`],
  ] as const) {
    it(`matches a focused field's ${what}, and not one without focus`, async () => {
      await page.setContent(field(attributes));
      const unfocused = await drawn();
      await page.focus("input");
      const focused = await drawn();
      await page.setContent(field(attributes));
      await page.evaluate(cutFocusedField, "1");
      const reference = await drawn();
      expect([reference === focused, reference === unfocused]).toEqual([true, false]);
    });
  }
});
