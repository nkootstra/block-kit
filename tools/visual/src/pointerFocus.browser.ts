// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// Taking the auto outline off a frozen control that a click had focused.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { type Browser, chromium, type Page } from "playwright";
import { unringPointerFocus } from "./pointerFocus";

let browser: Browser;
let page: Page;
beforeAll(async () => {
  browser = await chromium.launch();
  page = await browser.newPage();
});
afterAll(() => browser.close());

// As snapshot.js freezes catalog/actions/radio-buttons@pick: the clicked radio carries its `:focus`
// rule's `outline-style: auto` inline, and no focus.
const radios = `<div id="sbk-reference">
  <input type="radio" data-ref="4" style="outline-style:auto">
  <input type="radio" data-ref="6" checked style="outline-style:auto;outline-color:rgb(0, 0, 0)">
  <label data-ref="8"><input type="radio" style="outline-style:auto"> Three</label>
</div>`;

const outlines = () =>
  page.$$eval("#sbk-reference input", (els) => els.map((el) => getComputedStyle(el).outlineStyle));

describe("unringPointerFocus", () => {
  it("takes the auto outline off the control the click focused, and only that one", async () => {
    await page.setContent(radios);
    expect(await page.evaluate(unringPointerFocus, "6")).toBe(1);
    expect(await outlines()).toEqual(["auto", "none", "auto"]);
  });

  it("takes it off a focused element inside the target", async () => {
    await page.setContent(radios);
    expect(await page.evaluate(unringPointerFocus, "8")).toBe(1);
    expect(await outlines()).toEqual(["auto", "auto", "none"]);
  });

  it("leaves a solid outline, which Chromium draws on a clicked control too", async () => {
    await page.setContent(
      `<div id="sbk-reference"><button data-ref="2" style="outline:2px solid rgb(0, 0, 255)">Go</button></div>`,
    );
    expect(await page.evaluate(unringPointerFocus, "2")).toBe(0);
    expect(await page.$eval("button", (el) => getComputedStyle(el).outlineStyle)).toBe("solid");
  });

  it("does nothing without a pointer-focused control", async () => {
    await page.setContent(radios);
    expect(await page.evaluate(unringPointerFocus, undefined)).toBe(0);
    expect(await page.evaluate(unringPointerFocus, "99")).toBe(0);
    expect(await outlines()).toEqual(["auto", "auto", "auto"]);
  });

  // The premise: Slack's screen showed no ring on the clicked radio. Chromium skips an auto outline
  // on a control a click focused, and draws it on the same control without focus.
  it("matches what Chromium draws on a clicked control", async () => {
    await page.setContent(
      `<style>input:focus{outline-style:auto}</style><div style="padding:20px"><input type="radio" id="r" checked></div>`,
    );
    const box = (await page.locator("#r").boundingBox())!;
    const clip = { x: box.x - 6, y: box.y - 6, width: box.width + 12, height: box.height + 12 };
    const unfocused = await page.screenshot({ clip });
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.move(0, 0);
    const clicked = await page.screenshot({ clip });
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.$eval("#r", (el) => ((el as HTMLElement).style.outlineStyle = "auto"));
    const frozen = await page.screenshot({ clip });
    expect([clicked.equals(unfocused), frozen.equals(unfocused)]).toEqual([true, false]);
  });
});
