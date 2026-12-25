// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// A frozen radio's focus ring and hover, drawn by the browser as on the live control.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { type Browser, chromium, type Page } from "playwright";
import { drawNativeControl } from "./nativeControl";

let browser: Browser;
let page: Page;
beforeAll(async () => {
  browser = await chromium.launch();
  page = await browser.newPage();
});
afterAll(() => browser.close());
beforeEach(() => page.mouse.move(0, 0));

const LIVE = "margin:0;width:13px;height:13px";
const AUTO = "outline-style:auto;outline-width:1px;outline-offset:2px";
const WHITE = ["top", "right", "bottom", "left"]
  .map((side) => `border-${side}-color:rgb(255, 255, 255)`)
  .join(";");
// As snapshot.js freezes a focused radio on a Mac, in each theme.
const RINGS = {
  light: `${AUTO};outline-color:rgb(0, 95, 204)`,
  dark: `color:rgb(255, 255, 255);${WHITE};${AUTO};outline-color:rgb(153, 200, 255)`,
};

const draw = async (style: string, theme = "light", type = "radio") => {
  // With a doctype, as without one a bare `:hover` matches only links.
  await page.setContent(
    `<!doctype html><body style="margin:0;color-scheme:${theme};background:${theme === "dark" ? "#1a1d21" : "#fff"}">
      <input type="${type}" data-ref="4" style="${LIVE};position:absolute;left:20px;top:20px;${style}">`,
  );
};
const shot = () => page.screenshot({ clip: { x: 10, y: 10, width: 33, height: 33 } });

describe("drawNativeControl", () => {
  for (const theme of ["light", "dark"] as const) {
    it(`draws the focus ring of a live ${theme} radio`, async () => {
      await draw(theme === "dark" ? "color:rgb(255, 255, 255)" : "", theme);
      await page.keyboard.press("Tab");
      const live = await shot();
      await draw(RINGS[theme], theme);
      await drawNativeControl(page, { focused: "4" });
      expect((await shot()).equals(live)).toBe(true);
    });
  }

  it("keeps a border color of Slack's own, which the browser draws the ring by", async () => {
    const border = "border-color:rgb(200, 0, 0)";
    const ringOf = async (style: string) => {
      await draw(style);
      await page.keyboard.press("Tab");
      return shot();
    };
    const plain = await ringOf("");
    const live = await ringOf(border);
    await draw(`${RINGS.light};${border}`);
    await drawNativeControl(page, { focused: "4" });
    const frozen = await shot();
    expect([live.equals(plain), frozen.equals(live)]).toEqual([false, true]);
  });

  it("darkens a radio under the pointer, as a live one", async () => {
    await draw("");
    const rest = await shot();
    await page.mouse.move(26, 26);
    const live = await shot();
    await page.mouse.move(0, 0);
    await drawNativeControl(page, { hovered: "4" });
    const frozen = await shot();
    expect([live.equals(rest), frozen.equals(live)]).toEqual([false, true]);
  });

  for (const [name, style, theme, type] of [
    ["a ring in a color of Slack's", `${AUTO};outline-color:rgb(29, 155, 209)`, "light", "radio"],
    ["the other theme's color", `${AUTO};outline-color:rgb(0, 95, 204)`, "dark", "radio"],
    ["a solid ring", "outline:2px solid rgb(0, 95, 204)", "light", "radio"],
    ["a checkbox Slack draws", `appearance:none;${RINGS.light}`, "light", "checkbox"],
  ] as const) {
    it(`leaves ${name}`, async () => {
      await draw(style, theme, type);
      const ring = () =>
        page.$eval("input", (el) => {
          const { outlineColor, outlineStyle } = getComputedStyle(el);
          return [outlineColor, outlineStyle];
        });
      const before = await ring();
      const attribute = await page.$eval("input", (el) => el.getAttribute("style"));
      await drawNativeControl(page, { focused: "4" });
      expect(await ring()).toEqual(before);
      expect(await page.$eval("input", (el) => el.getAttribute("style"))).toBe(attribute);
    });
  }

  it("rests no pointer on a control Slack draws, or on none", async () => {
    await draw("appearance:none", "light", "checkbox");
    await drawNativeControl(page, { hovered: "4" });
    expect(await page.$eval("input", (el) => el.matches(":hover"))).toBe(false);
    await drawNativeControl(page, { hovered: "99" });
    await drawNativeControl(page, {});
    expect(await page.$eval("input", (el) => el.matches(":hover"))).toBe(false);
  });
});
