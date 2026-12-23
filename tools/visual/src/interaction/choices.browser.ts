// Interaction tests, run in every engine: see helpers.ts.
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Page } from "playwright";
import { type Mount, paintedAt, settle } from "./harness";
import { CONTENT_SEC, CONTENT_TER, fixture, inEachEngine, option, plain, style } from "./helpers";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

/** Each channel within `tolerance` of the expected colour: blending rounds differently per engine. */
function expectColor(actual: [number, number, number], expected: [number, number, number]) {
  const tolerance = 2;
  const close = actual.every((c, i) => Math.abs(c - expected[i]!) <= tolerance);
  // Within tolerance, compare the expected colour with itself; otherwise show both.
  expect(close ? expected : actual).toEqual(expected);
}

/** Leaves pointer modality on: after a click, a scripted focus is pointer focus, not keyboard. */
async function pointerFocus(page: Page, selector: string) {
  await page.mouse.click(790, 690);
  await page
    .locator(selector)
    .first()
    .evaluate((el) => (el as HTMLElement).focus());
}

/**
 * Where the checkmark paints in a checked box at rest at 2x: [left, top, right, bottom] in device
 * pixels, inclusive. Measured with the 1px border (Slack's checkmark sits 5px from the box's left
 * edge and 2px from its top), the same in Chromium, Firefox and WebKit.
 */
const CHECKMARK_2X: [number, number, number, number] = [6, 7, 21, 19];

async function checkmarkBounds(page: Page, selector: string): Promise<number[]> {
  const { PNG } = await import("pngjs");
  const png = PNG.sync.read(
    await page.locator(selector).first().screenshot({ animations: "disabled" }),
  );
  // The page shows white through the box's rounded corners; they lie within 5 device pixels of
  // the edge, which the check never reaches.
  const inset = 5;
  let [left, top, right, bottom] = [png.width, png.height, -1, -1];
  for (let y = inset; y < png.height - inset; y++) {
    for (let x = inset; x < png.width - inset; x++) {
      const i = (y * png.width + x) * 4;
      // The check is white on blue: count only near-white pixels as the mark.
      if (png.data[i]! > 200 && png.data[i + 1]! > 200 && png.data[i + 2]! > 200) {
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
      }
    }
  }
  return [left, top, right, bottom];
}

inEachEngine((engine, harness) => {
  describe("checkboxes", () => {
    const checkboxes: Mount = {
      blocks: [
        {
          type: "actions",
          elements: [
            {
              type: "checkboxes",
              action_id: "c",
              options: [option("Alpha"), option("Bravo")],
            },
          ],
        },
      ],
    };
    const BOX = ".sbk-checkboxes__input";
    // An unchecked box under Slack's 6% `interaction-hover` overlay (#4544470f over white).
    const TINTED: [number, number, number] = [244, 244, 244];
    // The checked blue under Slack's `#122a5921` multiply overlay.
    const DARKENED: [number, number, number] = [16, 89, 149];

    it("declares Slack's 1.5px border", async () => {
      const page = await harness.open(checkboxes);
      // The border widths written in the stylesheet, before an engine snaps them for painting.
      const declared = await page.evaluate(() => {
        const widths: string[] = [];
        const queue = [...document.styleSheets].flatMap((s) => [...s.cssRules]);
        while (queue.length) {
          const rule = queue.shift()!;
          if (rule instanceof CSSStyleRule && rule.selectorText === ".sbk-checkboxes__input") {
            // A `border` shorthand with a var() leaves its longhands empty in the CSSOM, so read
            // the shorthand's first value.
            const border = rule.style.getPropertyValue("border");
            if (border) widths.push(border.split(" ")[0]!);
          } else if ("cssRules" in rule) {
            queue.push(...(rule as CSSGroupingRule).cssRules);
          }
        }
        return widths;
      });
      expect(declared).toEqual(["1.5px"]);
    });

    // Chromium and Firefox snap a border narrower than 2px to whole CSS pixels at any scale, so
    // only WebKit on a 2x screen (Safari on a Retina display) paints the half pixel.
    it.if(engine === "webkit")("paints the 1.5px border on a 2x screen", async () => {
      const page = await harness.open(checkboxes, { scale: 2 });
      expect((await style(page, BOX)).borderTopWidth).toBe("1.5px");
    });

    it("tints an unchecked box and darkens its border under the pointer", async () => {
      const page = await harness.open(checkboxes);
      await page.hover(BOX);
      await settle(page);
      expect((await style(page, BOX)).borderTopColor).toBe("rgb(124, 122, 127)");
      expectColor(await paintedAt(page, BOX, 7, 7), TINTED);
    });

    it("tints an unchecked box with pointer focus", async () => {
      const page = await harness.open(checkboxes);
      await pointerFocus(page, BOX);
      await settle(page);
      expectColor(await paintedAt(page, BOX, 7, 7), TINTED);
    });

    async function checked(page: Page) {
      await page.locator(BOX).first().click();
      await page
        .locator(BOX)
        .first()
        .evaluate((el) => (el as HTMLElement).blur());
      await page.mouse.move(790, 690);
      await settle(page);
    }

    // A point of solid fill below the checkmark, clear of the rounded corners' anti-aliasing.
    const FILL: [number, number] = [6, 11];

    it("paints a checked box Slack's blue at rest", async () => {
      const page = await harness.open(checkboxes);
      await checked(page);
      expectColor(await paintedAt(page, BOX, ...FILL), [18, 100, 163]);
    });

    it("darkens a checked box under the pointer", async () => {
      const page = await harness.open(checkboxes);
      await checked(page);
      await page.hover(BOX);
      await settle(page);
      expectColor(await paintedAt(page, BOX, ...FILL), DARKENED);
    });

    it("darkens a checked box with pointer focus", async () => {
      const page = await harness.open(checkboxes);
      await checked(page);
      await pointerFocus(page, BOX);
      await settle(page);
      expectColor(await paintedAt(page, BOX, ...FILL), DARKENED);
    });

    it("keeps the checkmark where it painted with a 1px border", async () => {
      const page = await harness.open(checkboxes, { scale: 2 });
      await checked(page);
      // Below Slack's 16.5px message header the box starts on a half pixel, and WebKit snaps the
      // rotated check to a whole one: a device pixel lower than Chromium and Firefox paint it.
      const [left, top, right, bottom] = CHECKMARK_2X;
      expect(await checkmarkBounds(page, BOX)).toEqual(
        engine === "webkit" ? [left, top + 1, right, bottom + 1] : CHECKMARK_2X,
      );
    });
  });

  // Slack gives every checkbox and radio option 8px of space below it, so a group grows by one
  // option's height plus 8px for each option, however many it has.
  describe("option spacing", () => {
    const LABELS = ["Alpha", "Bravo", "Charlie", "Delta"];
    const group = (type: "checkboxes" | "radio_buttons", count: number): Mount => ({
      blocks: [
        {
          type: "actions",
          elements: [{ type, action_id: "o", options: LABELS.slice(0, count).map(option) }],
        },
        { type: "section", text: plain("After") },
      ],
    });
    /** Each option's top, and where the next block starts, relative to the first option. */
    const layout = (page: Page, row: string) =>
      page.evaluate((selector) => {
        const rows = [...document.querySelectorAll(selector)].map((r) => r.getBoundingClientRect());
        const after = [...document.querySelectorAll("*")].find(
          (el) => el.children.length === 0 && el.textContent === "After",
        )!;
        const top = rows[0]!.top;
        return {
          tops: rows.map((r) => r.top - top),
          after: after.getBoundingClientRect().top - top,
        };
      }, row);

    for (const [type, row] of [
      ["checkboxes", ".sbk-checkboxes__option"],
      ["radio_buttons", ".sbk-radio-buttons__option"],
    ] as const) {
      it(`places ${type} options 30.5px apart`, async () => {
        const page = await harness.open(group(type, 4));
        expect((await layout(page, row)).tops).toEqual([0, 30.5, 61, 91.5]);
      });

      it(`grows a ${type} group by 30.5px per option`, async () => {
        const three = await layout(await harness.open(group(type, 3)), row);
        const four = await layout(await harness.open(group(type, 4)), row);
        expect(four.after - three.after).toBe(30.5);
      });
    }
  });

  // extra/fidelity/radio-buttons/long-content, catalog/actions/radio-buttons@pick(+dark): Slack
  // leaves its radio to the browser's own accent, so Chromium draws a chosen one blue (a lighter
  // blue in the dark theme), not black.
  describe("radio buttons", () => {
    for (const theme of ["light", "dark"] as const) {
      it(`draws a chosen radio in the browser's accent colour, as Slack does (${theme})`, async () => {
        const page = await harness.open({
          ...(await fixture("extra/fidelity/radio-buttons/long-content")),
          theme,
        });
        const accents = await page.$$eval(".sbk-radio-buttons__input", (els) => [
          ...new Set(els.map((el) => getComputedStyle(el).accentColor)),
        ]);
        expect(accents).toEqual(["auto"]);
      });
    }
  });

  // From extra/fidelity/radio-buttons/mixed(@dark): Slack paints a radio option's description in
  // `content-ter`, while a checkbox option's stays `content-sec`.
  describe("option descriptions", () => {
    for (const [theme, radio, checkbox] of [
      ["light", CONTENT_TER, CONTENT_SEC],
      ["dark", "rgb(154, 155, 158)", "rgb(185, 186, 189)"],
    ] as const) {
      it(`colours radio and checkbox descriptions as Slack does (${theme})`, async () => {
        const page = await harness.open({
          ...(await fixture("extra/fidelity/radio-buttons/mixed")),
          theme,
        });
        const colors = (selector: string) =>
          page.$$eval(selector, (els) => [...new Set(els.map((el) => getComputedStyle(el).color))]);
        expect({
          radio: await colors(".sbk-radio-buttons__description, .sbk-radio-buttons__description *"),
          checkbox: await colors(".sbk-checkboxes__description, .sbk-checkboxes__description *"),
        }).toEqual({ radio: [radio], checkbox: [checkbox] });
      });
    }
  });
});
