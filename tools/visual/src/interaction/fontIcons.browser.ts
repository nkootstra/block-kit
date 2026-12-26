// Interaction tests, run in every engine: see helpers.ts.
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Page } from "playwright";
import type { Mount } from "./harness";
import { fixture, inEachEngine, middle, onSharpScreen, plain, replaceFont } from "./helpers";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

// The envelope of an email field, the link of a URL field and the magnifying glass of a data table's
// filter are characters of our own fonts (IconFonts.css), as Slack's are of its icon font. The date and
// time fields' icons are too: dateTime.browser.ts has theirs.
inEachEngine((engine, harness) => {
  describe("icons that are characters", () => {
    const message = (type: string) => async (): Promise<Mount> => ({
      blocks: [{ type: "input", label: plain("Label"), element: { type, action_id: "f" } }],
    });
    const modal = (type: string) => async (): Promise<Mount> => ({
      view: { type: "modal", title: plain("Modal"), ...(await message(type)()) },
    });
    const FIELD = ".sbk-text-input__wrap";
    // `down` is how far down the field the middle of Slack's icon is on a screen of two pixels to a CSS
    // pixel, and `across` how far from its left edge, in CSS pixels. Both were measured in each engine
    // from the recordings (December 2026): `extra/input/text-inputs`, the fields of
    // `contexts/email_text_input/modal-input` and `contexts/url_text_input/modal-input`, and
    // `catalog/table/basic-data-table@filter-match`, with the field on the same `part` of a pixel.
    const ICONS = [
      {
        what: "an email field's envelope in a message",
        mount: message("email_text_input"),
        family: "sbk-envelope",
        field: FIELD,
        part: 0,
        across: 16,
        down: { chromium: 13.84, firefox: 14.34, webkit: 13.84 },
      },
      {
        what: "an email field's envelope in a modal",
        mount: modal("email_text_input"),
        family: "sbk-envelope",
        field: FIELD,
        part: 0.5,
        across: 16,
        down: { chromium: 17.62, firefox: 17.62, webkit: 18.12 },
      },
      {
        what: "a URL field's link in a message",
        mount: message("url_text_input"),
        family: "sbk-link",
        field: FIELD,
        part: 0,
        across: 16,
        down: { chromium: 13.95, firefox: 14.45, webkit: 13.95 },
      },
      {
        what: "a URL field's link in a modal",
        mount: modal("url_text_input"),
        family: "sbk-link",
        field: FIELD,
        part: 0.5,
        across: 16,
        down: { chromium: 17.75, firefox: 17.75, webkit: 18.25 },
      },
      {
        what: "the magnifying glass of a data table's filter",
        mount: () => fixture("catalog/table/basic-data-table"),
        open: (page: Page) => page.getByRole("button", { name: "Search table" }).click(),
        family: "sbk-search",
        field: ".sbk-data-table__filter",
        part: 0.5,
        across: 15.13,
        down: { chromium: 14.13, firefox: 14.13, webkit: 14.13 },
      },
    ] as const;

    for (const icon of ICONS) {
      const drawn = async (scale = 1) => {
        const page = await harness.open(await icon.mount(), { scale });
        if ("open" in icon) await icon.open(page);
        // Its text, its cursor and the ring that fades in when it has the focus aren't the icon.
        await page.addStyleTag({
          content: `* { transition: none !important; }
            input, input::placeholder { color: transparent !important; caret-color: transparent; }`,
        });
        return { page, field: page.locator(icon.field).first() };
      };

      it(`draws ${icon.what} on the same pixels as Slack's on a sharp screen`, async () => {
        const { page } = await drawn();
        await onSharpScreen(engine, page, icon.field, icon.part, async (field) => {
          const { across, down } = await middle(field, 2);
          expect(Math.abs(across - icon.across)).toBeLessThan(0.15);
          expect(Math.abs(down - icon.down[engine])).toBeLessThan(0.15);
        });
      });

      it(`draws ${icon.what} once: as a character, or as an svg without its font`, async () => {
        const { page, field } = await drawn(2);
        const picture = async () => {
          const clip = (await field.boundingBox())!;
          return page.screenshot({ clip });
        };
        const showSvg = (visibility: string) =>
          field.locator("svg").evaluate((svg, v) => void (svg.style.visibility = v), visibility);
        const character = await middle(field, 2);
        const both = await picture();
        await showSvg("hidden");
        expect((await picture()).equals(both)).toBe(true);

        await replaceFont(page, icon.family, "none");
        const nothing = await picture();
        await showSvg("");
        expect((await picture()).equals(nothing)).toBe(false);
        // An svg isn't put on the pixels a character is, but it's near.
        const svg = await middle(field, 2);
        expect(Math.abs(svg.across - character.across)).toBeLessThan(1.05);
        expect(Math.abs(svg.down - character.down)).toBeLessThan(1.05);
      });

      // Tools for readers do this. The browser rounds the taller line to a whole pixel, but no further.
      it(`keeps ${icon.what} within a pixel when the page forces a taller line`, async () => {
        for (const scale of [1, 2]) {
          const { page, field } = await drawn(scale);
          const before = await middle(field, scale);
          await page.addStyleTag({ content: "* { line-height: 1.5 !important; }" });
          expect(Math.abs((await middle(field, scale)).down - before.down)).toBeLessThan(1.05);
        }
      });
    }
  });
});
