// Interaction tests, run in every engine: see helpers.ts.
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Page } from "playwright";
import { type Mount, settle } from "./harness";
import { BLUE, CONTENT_SEC, fixture, focused, inEachEngine, plain, style, TEXT } from "./helpers";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

// Popovers open on whole pixels, as Slack's do (Popover.tsx), so their gaps are measured between
// whole-pixel edges: below 22.5px lines a field can end on a half pixel.

inEachEngine((_engine, harness) => {
  describe("time picker list", () => {
    const picker: Mount = {
      blocks: [
        {
          type: "actions",
          elements: [{ type: "timepicker", action_id: "t", initial_time: "13:37" }],
        },
      ],
    };

    // catalog/actions/timepicker@focus-field-1+dark: tabbed into, Slack's field selects its time, and
    // the selection shows over the time drawn above the field's transparent text.
    it("selects the chosen time when tabbed into, with the list closed", async () => {
      const page = await harness.open(picker);
      await page.keyboard.press("Tab");
      await settle(page);
      const got = await page.evaluate(() => {
        const input = document.activeElement as HTMLInputElement;
        return {
          field: input.classList.contains("sbk-timepicker__input"),
          selected: input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0),
          open: !!document.querySelector(".sbk-timepicker__menu"),
        };
      });
      expect(got).toEqual({ field: true, selected: "1:37 PM", open: false });
    });

    // From catalog/input/timepicker@open: in an input block the list is the field's width plus 22px
    // (454 for a 432px field), starts 12px left of it, and opens with a 28px "Clear selection" row
    // above 12:00 AM.
    it("opens an input block's list 22px wider than the field, Clear selection first", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "input",
            label: plain("When"),
            element: { type: "timepicker", action_id: "t", initial_time: "13:37" },
          },
        ],
      });
      await page.click(".sbk-timepicker__control");
      await settle(page);
      const geometry = await page.evaluate(() => {
        const field = document.querySelector(".sbk-timepicker__control")!.getBoundingClientRect();
        const menu = document.querySelector(".sbk-timepicker__menu")!.getBoundingClientRect();
        const rows = [...document.querySelectorAll(".sbk-timepicker__menu [role=option]")];
        return {
          widthOverField: Math.round(menu.width - field.width),
          left: Math.round(menu.x - field.x),
          first: rows[0]?.textContent,
          rowGap: Math.round(
            rows[1]!.getBoundingClientRect().y - rows[0]!.getBoundingClientRect().y,
          ),
        };
      });
      expect(geometry).toEqual({
        widthOverField: 22,
        left: -12,
        first: "Clear selection",
        rowGap: 28,
      });
    });

    it("opens a 212px list that starts 12px left of the field and is at most 264px tall", async () => {
      const page = await harness.open(picker);
      await page.click(".sbk-timepicker__control");
      await settle(page);
      const [field, menu] = await Promise.all(
        [".sbk-timepicker__control", ".sbk-timepicker__menu"].map((s) =>
          page.locator(s).boundingBox(),
        ),
      );
      expect(menu?.width).toBe(212);
      expect(Math.round((menu?.x ?? 0) - (field?.x ?? 0))).toBe(-12);
      expect(menu?.height).toBe(264);
      expect(Math.round(menu?.y ?? 0) - Math.round((field?.y ?? 0) + (field?.height ?? 0))).toBe(
        -4,
      );
    });

    // Measured in Block Kit Builder: typing neither filters nor highlights Slack's time list.
    it("keeps all 24 hours, with nothing highlighted, while typing", async () => {
      const page = await harness.open(picker);
      await page.click(".sbk-timepicker__control");
      await page.keyboard.type("3");
      await settle(page);
      expect([
        await page.locator(".sbk-timepicker__option").count(),
        await page.locator(".sbk-timepicker__option[data-active]").count(),
      ]).toEqual([24, 0]);
    });

    // Measured in Block Kit Builder: reopened, the field holds the chosen time as selected text,
    // so what's typed replaces it.
    it("replaces the chosen time with what's typed after reopening", async () => {
      const page = await harness.open(picker);
      await page.click(".sbk-timepicker__control");
      await settle(page);
      expect(
        await page.locator(".sbk-timepicker__input").evaluate((el) => {
          const input = el as HTMLInputElement;
          return [input.value, input.selectionStart, input.selectionEnd];
        }),
      ).toEqual(["1:37 PM", 0, 7]);
      await page.keyboard.type("3:15 pm");
      await page.keyboard.press("Enter");
      await settle(page);
      expect(await page.locator(".sbk-timepicker__content-text").textContent()).toBe("3:15 PM");
    });

    // From catalog/actions/timepicker@open+dark: open, Slack types into a `c-input_text` that fills
    // the field, with an 18px line, in the primary text colour (#f8f8f8 in the dark theme), not the
    // #d1d2d3 the closed field draws its time in. An input taller than its line-height is laid out
    // on a normal line in Chromium, so Slack's selected time is highlighted 16px tall, not 18px
    // (contexts/timepicker/accessory@open); ours fills the field (inside its border) to do the same.
    it("types the open field's time into an input that fills the field, as Slack's does", async () => {
      const page = await harness.open({ ...picker, theme: "dark" });
      await page.click(".sbk-timepicker__control");
      await settle(page);
      const field = await page.evaluate(() => {
        const control = document.querySelector(".sbk-timepicker__control")!.getBoundingClientRect();
        const input = document.querySelector(".sbk-timepicker__input")!;
        const box = input.getBoundingClientRect();
        const c = getComputedStyle(input);
        return {
          top: box.y - control.y,
          height: box.height,
          lineHeight: c.lineHeight,
          color: c.color,
        };
      });
      expect(field).toEqual({
        top: 4,
        height: 20,
        lineHeight: "18px",
        color: "rgb(248, 248, 248)",
      });
    });

    it("names the time zone as Slack does", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "actions",
            elements: [{ type: "timepicker", action_id: "t", timezone: "Europe/Madrid" }],
          },
        ],
      });
      expect(await page.locator(".sbk-timepicker__hint").textContent()).toBe(
        "Time zone: Amsterdam, Berlin, Bern, Rome, Stockholm, Vienna",
      );
    });
  });

  // Measured in Block Kit Builder: a datetimepicker is a date field and a time field, each with its
  // own popover.
  describe("datetime picker", () => {
    const picker = (initial?: number): Mount => ({
      blocks: [
        {
          type: "actions",
          elements: [
            {
              type: "datetimepicker",
              action_id: "dt",
              ...(initial === undefined ? {} : { initial_date_time: initial }),
            },
          ],
        },
      ],
    });
    const DATE = ".sbk-datetimepicker .sbk-datepicker__input";
    const TIME = ".sbk-datetimepicker__control--time";
    const box = async (page: Page, selector: string) =>
      (await page.locator(selector).first().boundingBox())!;

    // Only the time field is a `c-select_input`: the date field's chevron is a button of its own, in
    // the secondary color (contexts/datetimepicker/actions, @dark).
    for (const [theme, time, date] of [
      ["light", TEXT, CONTENT_SEC],
      ["dark", "rgb(248, 248, 248)", "rgb(185, 186, 189)"],
    ] as const) {
      it(`draws the time chevron in the text color and the date one in gray in ${theme}`, async () => {
        const page = await harness.open({ ...picker(), theme });
        expect([
          (await style(page, ".sbk-datetimepicker__chevron")).color,
          (await style(page, ".sbk-datetimepicker .sbk-datepicker__chevron")).color,
        ]).toEqual([time, date]);
      });
    }

    it("shows Slack's placeholders, Select a date and Time", async () => {
      const page = await harness.open(picker());
      const texts = await page.evaluate(() => [
        (document.querySelector(".sbk-datetimepicker .sbk-datepicker__input") as HTMLInputElement)
          ?.placeholder,
        (document.querySelector(".sbk-datetimepicker__control--time input") as HTMLInputElement)
          ?.placeholder,
      ]);
      expect(texts).toEqual(["Select a date", "Time"]);
    });

    // extra/fidelity/datetimepicker/empty: Slack's time input is as tall as its field. Shorter and
    // centered, it starts on a quarter pixel and draws "Time" a pixel too high.
    it("fills the time field with its input, so the placeholder sits on whole pixels", async () => {
      const page = await harness.open(picker());
      const input = await page.locator(`${TIME} input`).evaluate((el) => {
        const field = el.parentElement!;
        const { paddingTop, paddingBottom } = getComputedStyle(field);
        const f = field.getBoundingClientRect();
        const i = el.getBoundingClientRect();
        return {
          above: i.top - f.top - field.clientTop - parseFloat(paddingTop),
          below: f.bottom - i.bottom - field.clientTop - parseFloat(paddingBottom),
        };
      });
      expect(input).toEqual({ above: 0, below: 0 });
    });

    it("opens the datepicker's 348 x 372 calendar from the date field, with no Apply", async () => {
      // A datetimepicker can't be a section accessory, so give the field room on its left for a
      // calendar aligned to its right edge; otherwise it would shift inside the window.
      const page = await harness.open(picker(), { viewport: { width: 1000, height: 700 } });
      await page.addStyleTag({ content: "#sbk-render { margin-left: 300px; }" });
      await page.click(DATE);
      await settle(page);
      const field = await box(page, DATE);
      const popup = await box(page, ".sbk-datepicker__popup");
      expect({
        size: [popup.width, popup.height],
        right: Math.round(popup.x + popup.width - (field.x + field.width)),
        gap: Math.round(popup.y) - Math.round(field.y + field.height),
        apply: await page.getByText("Apply").count(),
      }).toEqual({ size: [348, 372], right: -4, gap: -4, apply: 0 });
    });

    it("opens a 230px hourly list from the time field, 12px to its left", async () => {
      const page = await harness.open(picker());
      await page.click(TIME);
      await settle(page);
      const field = await box(page, TIME);
      const menu = await box(page, ".sbk-timepicker__menu");
      expect({
        size: [menu.width, menu.height],
        left: Math.round(menu.x - field.x),
        gap: Math.round(menu.y) - Math.round(field.y + field.height),
        first: await page.locator(".sbk-timepicker__option").first().textContent(),
      }).toEqual({ size: [230, 264], left: -12, gap: -4, first: "12:00 AM" });
    });

    it("leads the time list with a grey Clear selection once a value is chosen", async () => {
      // 2026-01-01 10:00 UTC
      const page = await harness.open(picker(1_767_261_600));
      await page.click(TIME);
      await settle(page);
      const first = page.locator(".sbk-timepicker__option").first();
      expect([
        await first.textContent(),
        await first.evaluate((el) => getComputedStyle(el).color),
      ]).toEqual(["Clear selection", "rgb(69, 68, 71)"]);
    });

    // contexts/datetimepicker/modal-input@submit: Slack opens the time list scrolled so the chosen
    // time, highlighted, sits above the list's 12px bottom padding (scrollTop 96 for 11:00 AM,
    // where flush with the edge would be 84), and keeps that gap as ArrowDown moves on.
    // Slack scrolls the chosen time into view with the list's bottom padding below it, without
    // highlighting it (contexts/datetimepicker/modal-input@submit, scrollTop 96).
    it("keeps the list's bottom padding below the chosen time", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "input",
            label: plain("Label"),
            element: { type: "datetimepicker", action_id: "dt", initial_date_time: 1767261600 },
          },
        ],
      });
      const gap = () =>
        page.evaluate(() => {
          const list = document.querySelector(".sbk-timepicker__menu")!.getBoundingClientRect();
          const row = document.querySelector('.sbk-timepicker__option[aria-selected="true"]')!;
          return Math.round(list.bottom - row.getBoundingClientRect().bottom);
        });
      await page.click(TIME);
      await settle(page);
      expect(await gap()).toBe(12);
    });

    it("fills the time and sends the action as soon as a day is picked", async () => {
      const page = await harness.open(picker());
      await page.click(DATE);
      await page.locator(".sbk-calendar__cell:not(.sbk-calendar__cell--empty)").nth(14).click();
      await settle(page);
      const time = await page.locator(".sbk-datetimepicker__content-text").textContent();
      expect(time).toMatch(/^\d{1,2}:\d{2} [AP]M$/);
      expect(await page.locator(".sbk-datepicker__popup").count()).toBe(0);
    });
  });

  describe("datepicker calendar", () => {
    const datepicker: Mount = {
      blocks: [
        {
          type: "actions",
          elements: [{ type: "datepicker", action_id: "d", initial_date: "1990-04-28" }],
        },
      ],
    };

    const optionalInput: Mount = {
      blocks: [
        {
          type: "input",
          optional: true,
          label: plain("Due"),
          element: { type: "datepicker", action_id: "d", initial_date: "1990-04-28" },
        },
      ],
    };
    const POPUP = ".sbk-datepicker__popup";
    const DAY = (n: number) =>
      `.sbk-calendar__cell[data-date="1990-04-${String(n).padStart(2, "0")}"]`;
    const NAV = ".sbk-calendar__nav";

    // From the open-calendar references: Slack's weekday cells start at 24.5px into the popup, in a
    // 29.5625px row whose 13px labels sit on a 19.5px line, and the first week's day buttons
    // start at 101.5px: rendered, the reference's buttons sit 29.5px below the weekday row's top
    // (extra/fidelity/datepicker/empty@open), so the grid lines fall on whole pixels.
    it("places the weekday row and the first week as Slack does", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      const geometry = await page.evaluate(() => {
        const popup = document.querySelector(".sbk-datepicker__popup")!.getBoundingClientRect();
        const weekday = document.querySelector(".sbk-calendar__weekdays > *")!;
        const cell = weekday.getBoundingClientRect();
        const day = document
          .querySelector(".sbk-calendar__cell:not(.sbk-calendar__cell--empty)")!
          .getBoundingClientRect();
        return {
          weekdayLeft: cell.x - popup.x,
          weekdayLineHeight: parseFloat(getComputedStyle(weekday).lineHeight),
          firstDayTop: day.y - popup.y,
        };
      });
      // Engines round sub-pixel layout differently (Firefox works in 1/60px), so compare to a few
      // hundredths of a pixel.
      expect(geometry.weekdayLeft).toBe(24.5);
      expect(geometry.weekdayLineHeight).toBeCloseTo(19.5, 2);
      expect(geometry.firstDayTop).toBeCloseTo(101.5, 1);
    });

    // contexts/datetimepicker/actions@open: Slack's day buttons set their digits on an 18.75px
    // line in a 20px content box, and its Clear selection on a 22.5px line. A 20px line puts every
    // digit 0.375px lower, and a `normal` one (a `font` shorthand resets it) moves Clear selection.
    it("sets the day numbers and Clear selection on Slack's line heights", async () => {
      const page = await harness.open(optionalInput);
      await page.click(".sbk-datepicker__input");
      const [day, clear] = await page.evaluate(
        (selectors) =>
          selectors.map((s) => getComputedStyle(document.querySelector(s)!).lineHeight),
        [DAY(28), ".sbk-calendar__clear"],
      );
      expect([day, clear]).toEqual(["18.75px", "22.5px"]);
    });

    // contexts/datepicker/actions@open: Slack's calendar is a popover holding a month grid, not a
    // dialog. Our rows and gridcells are `display: contents`, which every engine must still expose.
    it("exposes the month as a grid of gridcells, and the arrows still cross weeks", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      const grid = page.getByRole("grid", { name: "April 1990" });
      expect([
        await page.getByRole("dialog").count(),
        await grid.getByRole("columnheader").count(),
        await grid.getByRole("row").count(),
        await grid.getByRole("gridcell", { selected: true }).textContent(),
      ]).toEqual([0, 7, 6, "28"]);
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowUp");
      expect(await page.evaluate(() => document.activeElement?.getAttribute("data-date"))).toBe(
        "1990-04-21",
      );
    });

    it("opens over the field's bottom edge with its right edge on the field's", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "section",
            text: plain("Pick a date"),
            accessory: { type: "datepicker", action_id: "d", initial_date: "1990-04-28" },
          },
        ],
      });
      await page.click(".sbk-datepicker__input");
      const field = (await page.locator(".sbk-datepicker").boundingBox())!;
      const popup = (await page.locator(POPUP).boundingBox())!;
      expect({
        right: Math.round(popup.x + popup.width - (field.x + field.width)),
        gap: Math.round(popup.y) - Math.round(field.y + field.height),
      }).toEqual({ right: 0, gap: -4 });
    });

    // contexts/datepicker/{modal-input,home}@open: the medium field (modals, App Home) opens
    // Slack's dropdown with its right edge 4px inside the field's, where the small one lines up.
    it("opens 4px inside a medium field's right edge, in a modal", async () => {
      const page = await harness.open({
        view: {
          type: "modal",
          title: plain("Picker"),
          blocks: [
            {
              type: "input",
              label: plain("Label"),
              element: { type: "datepicker", action_id: "d", initial_date: "1990-04-28" },
            },
          ],
        },
      });
      await page.click(".sbk-datepicker__input");
      const field = (await page.locator(".sbk-datepicker").boundingBox())!;
      const popup = (await page.locator(POPUP).boundingBox())!;
      expect({
        right: Math.round(popup.x + popup.width - (field.x + field.width)),
        gap: Math.round(popup.y) - Math.round(field.y + field.height),
      }).toEqual({ right: -4, gap: -4 });
    });

    // Slack's calendar keeps room for six weeks (`min-height: 340px`), so a five-week month like
    // April 1990 opens at the same 348 x 372 as any other.
    it("opens at Slack's 348 x 372, with room for six weeks", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      const popup = (await page.locator(POPUP).boundingBox())!;
      expect([popup.width, popup.height]).toEqual([348, 372]);
    });

    it("adds Slack's 45px Clear selection footer in an optional input", async () => {
      const page = await harness.open(optionalInput);
      await page.click(".sbk-datepicker__input");
      const popup = (await page.locator(POPUP).boundingBox())!;
      expect([popup.width, popup.height]).toEqual([348, 417]);
    });

    it("lays out the header like Slack: year and month buttons around a centred month", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      const boxes = await page.evaluate(() => {
        const popup = document.querySelector(".sbk-datepicker__popup")!.getBoundingClientRect();
        const header = [...document.querySelector(".sbk-calendar__header")!.children];
        return header.map((el) => {
          const r = el.getBoundingClientRect();
          return [r.x - popup.x, r.y - popup.y, r.width, r.height].map(Math.round);
        });
      });
      expect(boxes).toEqual([
        [24, 24, 32, 32],
        [56, 24, 32, 32],
        [88, 29, 172, 23],
        [260, 24, 32, 32],
        [292, 24, 32, 32],
      ]);
    });

    it("heads the week with Slack's bold 13px day names", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      const s = await page
        .locator(".sbk-calendar__weekdays > *")
        .first()
        .evaluate((el) => {
          const c = getComputedStyle(el);
          return [c.fontSize, c.fontWeight, c.color];
        });
      expect(s).toEqual(["13px", "700", "rgb(69, 68, 71)"]);
    });

    /** The cell's border and fill, as Slack's stylesheet resolves them. */
    const cell = (page: Page, selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((el) => {
          const c = getComputedStyle(el);
          return { border: c.borderTopColor, fill: c.backgroundColor, text: c.color };
        });
    const GRID = "rgb(221, 221, 221)";
    const WASH = "rgba(29, 155, 209, 0.2)";
    const WASH_BORDER = "rgba(29, 155, 209, 0.3)";

    it("draws a day at rest with Slack's grey grid line", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      await page.mouse.move(790, 690);
      await settle(page);
      expect((await cell(page, DAY(10))).border).toBe(GRID);
    });

    // extra/fidelity/datepicker/empty@open: the day an empty calendar opens on (today, Slack's
    // `--is_active` tab stop) keeps the grey grid line and no wash until it's hovered or focused.
    it("draws the day it opens on like any other until it's hovered or focused", async () => {
      const page = await harness.open({
        blocks: [{ type: "actions", elements: [{ type: "datepicker", action_id: "d" }] }],
      });
      await page.click(".sbk-datepicker__input");
      await page.mouse.move(790, 690);
      await settle(page);
      const look = async (selector: string) => {
        const { border, fill } = await cell(page, selector);
        return { border, fill };
      };
      expect(await look(".sbk-calendar__cell--active")).toEqual({
        border: GRID,
        fill: (
          await look(
            ".sbk-calendar__cell:not(.sbk-calendar__cell--empty, .sbk-calendar__cell--active)",
          )
        ).fill,
      });
    });

    it("washes a hovered day light blue", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      await page.hover(DAY(10));
      await settle(page);
      expect(await cell(page, DAY(10))).toEqual({ border: WASH_BORDER, fill: WASH, text: TEXT });
    });

    it("keeps the grid line on the selected day and fills it Slack's blue", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      await page.mouse.move(790, 690);
      await settle(page);
      const s = await page.locator(DAY(28)).evaluate((el) => {
        const c = getComputedStyle(el);
        return [c.borderTopColor, c.backgroundColor, c.color, c.borderTopLeftRadius];
      });
      expect(s).toEqual([GRID, BLUE, "rgb(255, 255, 255)", "4px"]);
    });

    it("tints the selected day's border, not its fill, under the pointer", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      await page.hover(DAY(28));
      await settle(page);
      expect(await cell(page, DAY(28))).toEqual({
        border: WASH_BORDER,
        fill: BLUE,
        text: "rgb(255, 255, 255)",
      });
    });

    // Measured in Block Kit Builder: Slack's keyboard-focused day also carries the focus ring.
    it("rings a keyboard-focused day with Slack's focus ring", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      await page.mouse.move(790, 690);
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowLeft");
      await settle(page);
      expect((await style(page, DAY(27))).boxShadow.startsWith(`${BLUE} 0px 0px 0px 1px`)).toBe(
        true,
      );
    });

    // Slack's `c-date_picker__select_btn`: a 28px "Open calendar" button over the field's right
    // end, next in the tab order, that opens the calendar on the selected day.
    it("opens from its own 28px Open calendar button, reached with Tab", async () => {
      const page = await harness.open(datepicker);
      const toggle = page.getByRole("button", { name: "Open calendar" });
      const [field, button] = await Promise.all([
        page.locator(".sbk-datepicker__input").boundingBox(),
        toggle.boundingBox(),
      ]);
      expect([
        button?.width,
        button?.height,
        Math.round(field!.x + field!.width - (button!.x + button!.width)),
      ]).toEqual([28, 28, 0]);
      await page.click(".sbk-datepicker__input");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
        "Open calendar",
      );
      await page.keyboard.press("Enter");
      expect(await focused(page)).toBe("28");
    });

    // Measured in Block Kit Builder: typed dates are taken on Enter (the calendar stays open) or as
    // focus leaves the field, and shown in the field's format afterwards.
    it("takes a typed date, then shows it in the field's format", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      await page.locator(".sbk-datepicker__input").fill("May 3, 1990");
      await page.keyboard.press("Enter");
      expect(await page.locator(".sbk-datepicker__popup").count()).toBe(1);
      await page.keyboard.press("Escape");
      expect(await page.locator(".sbk-datepicker__input").inputValue()).toBe("05/03/1990");
    });

    it("shows a keyboard-focused day like a hovered one", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      await page.mouse.move(790, 690);
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowLeft");
      await settle(page);
      expect(await cell(page, DAY(27))).toEqual({ border: WASH_BORDER, fill: WASH, text: TEXT });
    });

    it("rounds the grid's outer corners", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      const radii = await page.evaluate(() =>
        ["1990-04-01", "1990-04-07", "1990-04-29", "1990-04-28"].map((d) => {
          const c = getComputedStyle(document.querySelector(`[data-date="${d}"]`)!);
          return [
            c.borderTopLeftRadius,
            c.borderTopRightRadius,
            c.borderBottomLeftRadius,
            c.borderBottomRightRadius,
          ].join(" ");
        }),
      );
      // April 1990 starts on a Sunday and ends on Monday the 30th: the 1st is the grid's top-left,
      // the 7th its top-right, the 29th its bottom-left and the 30th the month's end.
      expect(radii[0]).toBe("4px 0px 0px 0px");
      expect(radii[1]).toBe("0px 4px 0px 0px");
      expect(radii[2]).toBe("0px 0px 4px 0px");
    });

    it("gives the header buttons Slack's hover wash and blue press, with no transition", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      const nav = page.locator(NAV).first();
      expect(await nav.evaluate((el) => getComputedStyle(el).transitionDuration)).toBe("0s");
      await nav.hover();
      await settle(page);
      expect(await nav.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
        "rgba(29, 155, 209, 0.1)",
      );
      await page.mouse.down();
      const pressed = await nav.evaluate((el) => {
        const c = getComputedStyle(el);
        return [c.backgroundColor, c.color];
      });
      await page.mouse.up();
      expect(pressed).toEqual([BLUE, "rgb(255, 255, 255)"]);
    });

    it("turns Clear selection blue under the pointer", async () => {
      const page = await harness.open(optionalInput);
      await page.click(".sbk-datepicker__input");
      await page.hover(".sbk-calendar__clear");
      await settle(page);
      expect(
        await page.locator(".sbk-calendar__clear").evaluate((el) => getComputedStyle(el).color),
      ).toBe(BLUE);
    });

    // contexts/datepicker/actions@keyboard: a press opens Slack's calendar with focus left in the
    // field. ArrowDown moves ours into the calendar.
    it("leaves focus in the field on a press; ArrowDown moves to the selected day", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      expect(await page.evaluate(() => document.activeElement?.className)).toContain(
        "sbk-datepicker__input",
      );
      await page.keyboard.press("ArrowDown");
      expect(await focused(page)).toBe("28");
      await page.keyboard.press("ArrowDown");
      expect(await focused(page)).toBe("5");
      expect(await page.locator(".sbk-calendar__label").textContent()).toBe("May 1990");
      await page.keyboard.press("ArrowLeft");
      expect(await focused(page)).toBe("4");
    });

    it("picks with Enter and Escape closes, both returning focus to the field", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("Enter");
      expect(await page.locator(".sbk-datepicker__input").inputValue()).toBe("04/29/1990");
      expect(await page.locator(".sbk-datepicker__popup").count()).toBe(0);
      expect(await page.evaluate(() => document.activeElement?.className)).toContain(
        "sbk-datepicker__input",
      );

      await page.click(".sbk-datepicker__input");
      await page.keyboard.press("Escape");
      expect(await page.locator(".sbk-datepicker__popup").count()).toBe(0);
      expect(await page.evaluate(() => document.activeElement?.className)).toContain(
        "sbk-datepicker__input",
      );
    });
  });

  describe("calendar arrow drawings", () => {
    // The calendar header's arrows: our own drawings, tuned against Slack's pixels, round-capped
    // chevrons in a 20-unit box drawn at 20px (a year is two). Each lists points that must land on
    // its stroke and points that must miss it, in its own coordinates: on the stroke, 0.06 inside
    // and outside its edges, inside and past its round caps, beside a cap where a square one would
    // reach, either side of each apex's round edge, and past it where a mitred one would reach.
    const PROBES: Record<string, [hits: string, misses: string]> = {
      "Previous year": [
        "10.28,2.42 10.74,1.96 10.28,17.58 10.74,18.04 6.56,6.21 6.05,5.71 7.07,6.71 6.56,13.79 6.05,14.29 7.07,13.29 2.15,10 16.48,2.42 16.94,1.96 16.48,17.58 16.94,18.04 12.76,6.21 12.25,5.71 13.27,6.71 12.76,13.79 12.25,14.29 13.27,13.29 8.35,10",
        "10.89,1.8 11.17,2.41 10.89,18.2 10.27,18.47 5.97,5.63 7.15,6.79 5.97,14.37 7.15,13.21 1.99,10 1.87,10 17.09,1.8 17.37,2.41 17.09,18.2 16.47,18.47 12.17,5.63 13.35,6.79 12.17,14.37 13.35,13.21 8.19,10 8.07,10",
      ],
      "Previous month": [
        "13.74,2.38 14.19,1.93 13.74,17.62 14.19,18.07 9.93,6.19 9.44,5.7 10.42,6.68 9.93,13.81 9.44,14.3 10.42,13.32 5.45,10",
        "14.34,1.78 14.61,2.38 14.34,18.22 13.74,18.49 9.35,5.61 10.51,6.77 9.35,14.39 10.51,13.23 5.29,10 5.17,10",
      ],
      "Next month": [
        "6.26,2.38 5.81,1.93 6.26,17.62 5.81,18.07 10.07,6.19 9.58,6.68 10.56,5.7 10.07,13.81 9.58,13.32 10.56,14.3 14.56,10",
        "5.66,1.78 6.26,1.51 5.66,18.22 5.39,17.62 9.49,6.77 10.65,5.61 9.49,13.23 10.65,14.39 14.71,10 14.84,10",
      ],
      "Next year": [
        "9.72,2.42 9.26,1.96 9.72,17.58 9.26,18.04 13.44,6.21 12.93,6.71 13.95,5.71 13.44,13.79 12.93,13.29 13.95,14.29 17.85,10 3.52,2.42 3.06,1.96 3.52,17.58 3.06,18.04 7.24,6.21 6.73,6.71 7.75,5.71 7.24,13.79 6.73,13.29 7.75,14.29 11.65,10",
        "9.11,1.8 9.73,1.53 9.11,18.2 8.83,17.59 12.85,6.79 14.03,5.63 12.85,13.21 14.03,14.37 18.01,10 18.13,10 2.91,1.8 3.53,1.53 2.91,18.2 2.63,17.59 6.65,6.79 7.83,5.63 6.65,13.21 7.83,14.37 11.81,10 11.93,10",
      ],
    };
    const calendar = async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "actions",
            elements: [{ type: "datepicker", action_id: "d", initial_date: "1990-04-28" }],
          },
        ],
      });
      await page.click(".sbk-datepicker__input");
      await page.locator(".sbk-calendar__nav").first().waitFor();
      return page;
    };

    it("puts each arrow's strokes, caps and apex where they were tuned", async () => {
      const page = await calendar();
      const misses = await page.evaluate((probes) => {
        const wrong: string[] = [];
        for (const [name, [hits, misses]] of Object.entries(probes)) {
          const svg = document.querySelector(`.sbk-calendar__nav[aria-label="${name}"] svg`)!;
          const drawn = [...svg.querySelectorAll<SVGGeometryElement>("path, circle, rect")];
          if (drawn.length !== 1) wrong.push(`${name}: ${drawn.length} shapes`);
          const path = drawn[0]!;
          for (const [list, want] of [
            [hits, true],
            [misses, false],
          ] as const) {
            for (const point of list.split(" ")) {
              const [x, y] = point.split(",").map(Number);
              if (path.isPointInStroke(new DOMPoint(x!, y!)) !== want) {
                wrong.push(`${name} ${point} ${want ? "missed" : "hit"}`);
              }
            }
          }
        }
        return wrong;
      }, PROBES);
      expect(misses).toEqual([]);
    });

    // Geometry can't see paint. Each arrow is a 20px box at a pixel per unit, stroked in its
    // button's text color, round-capped and round-joined, unfilled, opaque and visible.
    it("paints each arrow in its button's text color, 20px square", async () => {
      const page = await calendar();
      const paint = await page.evaluate(
        (names) =>
          names.map((name) => {
            const svg = document.querySelector<SVGSVGElement>(
              `.sbk-calendar__nav[aria-label="${name}"] svg`,
            )!;
            const box = svg.getBoundingClientRect();
            const units = svg.getScreenCTM()!;
            const color = getComputedStyle(svg).color;
            const path = svg.querySelector("path")!;
            const s = getComputedStyle(path);
            let opacity = 1;
            for (let e: Element | null = path; e && e !== svg.parentElement; e = e.parentElement) {
              opacity *= Number(getComputedStyle(e).opacity);
            }
            return {
              name,
              color,
              size: [box.width, box.height],
              scale: [units.a, units.d].map((v) => Math.round(v * 1000) / 1000),
              hidden: svg.getAttribute("aria-hidden"),
              stroke: [s.stroke === color, s.strokeOpacity, s.strokeLinecap, s.strokeLinejoin],
              fill: s.fill,
              shown: [s.visibility, opacity],
            };
          }),
        Object.keys(PROBES),
      );
      expect(paint).toEqual(
        Object.keys(PROBES).map((name) => ({
          name,
          color: "rgb(29, 28, 29)",
          size: [20, 20],
          scale: [1, 1],
          hidden: "true",
          stroke: [true, "1", "round", "round"],
          fill: "none",
          shown: ["visible", 1],
        })),
      );
    });
  });

  // Measured in Block Kit Builder (contexts/{datepicker,timepicker}/{actions,home,modal-input}):
  // Slack draws date and time fields in its small size (28px, 13px text) in messages, and in its
  // medium size (36px, 15px text) in modals and on App Home.
  describe("date and time fields by surface", () => {
    const date = { type: "datepicker", action_id: "d", initial_date: "1990-04-28" };
    const time = { type: "timepicker", action_id: "t", initial_time: "13:37" };
    const onHome = (element: object): Mount => ({
      view: { type: "home", blocks: [{ type: "actions", elements: [element] }] },
    });
    const inModal = (element: object): Mount => ({
      view: {
        type: "modal",
        title: plain("Picker"),
        submit: plain("Submit"),
        blocks: [{ type: "input", label: plain("Label"), element }],
      },
    });
    const inMessage = (element: object): Mount => ({
      blocks: [{ type: "actions", elements: [element] }],
    });

    /** The field's box, its text size, and where its text and right-hand control sit in it. */
    const dateField = (page: Page) =>
      page.evaluate(() => {
        const field = document.querySelector(".sbk-datepicker__input")!;
        const f = field.getBoundingClientRect();
        const toggle = document.querySelector(".sbk-datepicker__toggle")!.getBoundingClientRect();
        const c = getComputedStyle(field);
        return {
          height: f.height,
          width: f.width,
          font: c.fontSize,
          textLeft: parseFloat(c.paddingLeft),
          toggle: [toggle.width, toggle.height],
        };
      });
    const timeField = (page: Page) =>
      page.evaluate(() => {
        const field = document.querySelector(".sbk-timepicker__control")!;
        const f = field.getBoundingClientRect();
        const text = document
          .querySelector(".sbk-timepicker__content-text")!
          .getBoundingClientRect();
        const chevron = document.querySelector(".sbk-timepicker__chevron")!.getBoundingClientRect();
        return {
          height: f.height,
          width: f.width,
          font: getComputedStyle(field).fontSize,
          textX: Math.round(text.left - f.left),
          chevronRight: Math.round(f.right - chevron.right),
        };
      });

    it("keeps the small date field in a message", async () => {
      const page = await harness.open(inMessage(date));
      const f = await dateField(page);
      expect([f.height, f.font, f.toggle]).toEqual([28, "13px", [28, 28]]);
    });

    it("draws the medium date field on App Home", async () => {
      const page = await harness.open(onHome(date));
      expect(await dateField(page)).toEqual({
        height: 36,
        width: 227.5,
        font: "15px",
        textLeft: 32,
        toggle: [36, 36],
      });
    });

    it("draws the medium date field in a modal's input", async () => {
      const page = await harness.open(inModal(date));
      const f = await dateField(page);
      expect([f.height, f.font, f.toggle]).toEqual([36, "15px", [36, 36]]);
    });

    it("keeps the small time field in a message", async () => {
      const page = await harness.open(inMessage(time));
      const f = await timeField(page);
      expect([f.height, f.font]).toEqual([28, "13px"]);
    });

    it("draws the medium time field on App Home", async () => {
      const page = await harness.open(onHome(time));
      expect(await timeField(page)).toEqual({
        height: 36,
        width: 190,
        font: "15px",
        textX: 33,
        chevronRight: 12,
      });
    });

    it("draws the medium time field in a modal's input", async () => {
      const page = await harness.open(inModal(time));
      const f = await timeField(page);
      expect([f.height, f.font]).toEqual([36, "15px"]);
    });

    // The clock is our own drawing, tuned against Slack's glyph at 13px in a message's field
    // (`catalog/actions/timepicker`) and 15px in a modal's (`contexts/timepicker/modal-input`,
    // `contexts/datetimepicker/modal-input`). The ring's and the hand's left, top, right and bottom,
    // without their strokes, in pixels from the field's top left corner.
    const small = { ring: [9.08, 8.52, 19.89, 19.34], hand: [14.31, 10.78, 17.23, 14.11] };
    const medium = { ring: [13.25, 12.02, 25.73, 24.5], hand: [19.28, 14.63, 22.65, 18.47] };
    const both = { type: "datetimepicker", action_id: "dt" };
    for (const [where, mount, control, clock] of [
      ["a message", inMessage(time), ".sbk-timepicker__control", small],
      ["a modal", inModal(time), ".sbk-timepicker__control", medium],
      ["a date and time field", inModal(both), ".sbk-datetimepicker__control--time", medium],
    ] as const) {
      it(`draws the time field's clock where Slack's sits, in ${where}`, async () => {
        const page = await harness.open(mount);
        const drawn = await page.evaluate((selector) => {
          const field = document.querySelector(selector)!;
          const origin = field.getBoundingClientRect();
          const icon = field.querySelector("svg")!;
          const part = (shape: SVGGraphicsElement) => {
            const b = shape.getBBox();
            const m = shape.getScreenCTM()!;
            const from = new DOMPoint(b.x, b.y).matrixTransform(m);
            const to = new DOMPoint(b.x + b.width, b.y + b.height).matrixTransform(m);
            return [from.x - origin.x, from.y - origin.y, to.x - origin.x, to.y - origin.y];
          };
          const [ring, hand] = [...icon.querySelectorAll<SVGGraphicsElement>("circle, path")];
          return {
            ring: part(ring!),
            hand: part(hand!),
            strokes: [ring!, hand!].map((shape) => getComputedStyle(shape).strokeWidth),
          };
        }, control);
        expect(drawn.strokes).toEqual(["1.64px", "1.5px"]);
        for (const shape of ["ring", "hand"] as const) {
          drawn[shape].forEach((v, i) => expect(Math.abs(v - clock[shape][i]!)).toBeLessThan(0.02));
        }
      });
    }

    // An actions block's field starts on half a pixel and an input block's on a whole one, and Slack's
    // clock sits a pixel higher in the first (catalog/actions/timepicker, catalog/input/timepicker).
    // The browser rounds our icon's box from the same place, half a pixel down.
    it("starts the small clock's box 7.5px into the field", async () => {
      const page = await harness.open(inMessage(time));
      const top = await page.evaluate(() => {
        const icon = document.querySelector<SVGElement>(".sbk-timepicker__icon")!;
        icon.style.transform = "none";
        const field = document.querySelector(".sbk-timepicker__control")!.getBoundingClientRect();
        return icon.getBoundingClientRect().y - field.y;
      });
      expect(top).toBe(7.5);
    });

    // The calendar icon is our own drawing, in a box the size of Slack's glyph em: 13px in a
    // message's field and 15px in a modal's. `CALENDAR` is the left, top, right and bottom of its
    // shapes relative to the field (as tuned against Slack's pixels, `contexts/datepicker/actions`
    // and `contexts/datepicker/modal-input`), so a shape that moves, shrinks or goes fails.
    const CALENDAR = {
      "a message": { mount: inMessage, ink: [9.14, 8.64, 19.86, 19.3] },
      "a modal": { mount: inModal, ink: [13.32, 11.93, 25.68, 24.23] },
    } as const;
    for (const where of ["a message", "a modal"] as const) {
      it(`draws the date field's calendar icon where Slack's sits, in ${where}`, async () => {
        const page = await harness.open(CALENDAR[where].mount(date));
        const ink = await page.evaluate(() => {
          const field = document.querySelector(".sbk-datepicker__input")!.getBoundingClientRect();
          const svg = document.querySelector(".sbk-datepicker__icon")!;
          // Each shape's outline (without its stroke, which engines measure differently) taken
          // through its transforms to the screen.
          const corners = [...svg.querySelectorAll<SVGGraphicsElement>("rect, circle")].flatMap(
            (shape) => {
              const b = shape.getBBox();
              const m = shape.getScreenCTM()!;
              return [
                [b.x, b.y],
                [b.x + b.width, b.y + b.height],
              ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
            },
          );
          const xs = corners.map((p) => p.x - field.x);
          const ys = corners.map((p) => p.y - field.y);
          return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        });
        ink.forEach((v, i) => expect(Math.abs(v - CALENDAR[where].ink[i]!)).toBeLessThan(0.01));
      });
    }

    // Each part of the 15px calendar in a modal, in pixels inside the icon's box: the frame's and
    // the header's left, top, right and bottom, the frame's corner radius and stroke width, and
    // each day dot's center and radius, top row first, so a part that moves, resizes or goes fails.
    it("draws each part of the calendar where it was tuned, in a modal", async () => {
      const page = await harness.open(inModal(date));
      const parts = await page.evaluate(() => {
        const svg = document.querySelector<SVGSVGElement>(".sbk-datepicker__icon")!;
        const box = svg.getBoundingClientRect();
        const round = (v: number) => Math.round(v * 100) / 100;
        const screen = (shape: SVGGraphicsElement) => {
          const b = shape.getBBox();
          const m = shape.getScreenCTM()!;
          const p = new DOMPoint(b.x, b.y).matrixTransform(m);
          const q = new DOMPoint(b.x + b.width, b.y + b.height).matrixTransform(m);
          return [p.x - box.x, p.y - box.y, q.x - box.x, q.y - box.y].map(round);
        };
        const [frame, header] = [...svg.querySelectorAll<SVGRectElement>("rect")];
        return {
          frame: screen(frame!),
          corner: round(frame!.rx.baseVal.value),
          stroke: getComputedStyle(frame!).strokeWidth,
          header: screen(header!),
          dots: [...svg.querySelectorAll<SVGCircleElement>("circle")].map((dot) => {
            const [left, top, right, bottom] = screen(dot);
            return [
              round((left! + right!) / 2),
              round((top! + bottom!) / 2),
              round((right! - left!) / 2),
            ];
          }),
        };
      });
      expect(parts).toEqual({
        frame: [1.32, 1.43, 13.68, 13.73],
        corner: 1.12,
        stroke: "1.11px",
        header: [1.32, 3.81, 13.68, 4.92],
        dots: [
          [7.5, 6.89, 0.72],
          [10.5, 6.89, 0.72],
          [4.5, 9.2, 0.72],
          [7.5, 9.2, 0.72],
          [10.5, 9.2, 0.72],
          [4.5, 11.35, 0.72],
          [7.5, 11.35, 0.72],
          [10.5, 11.35, 0.72],
        ],
      });
    });

    it("paints the calendar's frame, header and day dots, with gaps between, in a modal", async () => {
      const page = await harness.open(inModal(date));
      const { PNG } = await import("pngjs");
      const png = PNG.sync.read(await page.locator(".sbk-datepicker__icon").screenshot());
      const at = ([x, y]: [number, number]) => png.data[(y * png.width + x) * 4]!;
      // The frame's left side, the header bar, a dot in each row and the top row's first dot.
      const ink: [number, number][] = [
        [1, 7],
        [6, 4],
        [10, 6],
        [7, 9],
        [4, 11],
      ];
      // Between the frame's top and the header, where the top row has no first dot, between two
      // dots, and below the last row.
      const gaps: [number, number][] = [
        [6, 2],
        [4, 7],
        [5, 10],
        [6, 12],
      ];
      const painted = ink.map(at);
      const clear = gaps.map(at);
      expect(painted.every((c) => c < 150)).toBe(true);
      expect(clear.every((c) => c > 240)).toBe(true);
    });

    // contexts/timepicker/modal-input@open: Slack's medium input fills the 36px field, so Chromium
    // lays its 22.5px line out on a normal one and highlights the selected time 18px tall. Ours
    // fills the field inside its border.
    it("fills the medium time field with its input, as Slack's does", async () => {
      const page = await harness.open(inModal(time));
      await page.click(".sbk-timepicker__control");
      await settle(page);
      const input = await page.evaluate(() => {
        const control = document.querySelector(".sbk-timepicker__control")!.getBoundingClientRect();
        const el = document.querySelector(".sbk-timepicker__input")!;
        const box = el.getBoundingClientRect();
        return [box.y - control.y, box.height, getComputedStyle(el).lineHeight];
      });
      expect(input).toEqual([1, 34, "22.5px"]);
    });
  });

  // Measured in Block Kit Builder's Mobile preview (400px; blocks 320px wide) against its Desktop
  // one (512px; blocks 432px).
  describe("narrow datetime picker", () => {
    const DESKTOP = { width: 800, height: 900 };
    const PHONE = { width: 390, height: 844 };

    // Slack's c-date_time_picker wraps: each field is 208px at most two to a row, 8px apart, and
    // grows to fill a row on its own when two don't fit (312px each in a phone's 320px block).
    for (const [label, viewport, stacked] of [
      ["side by side on desktop", DESKTOP, false],
      ["stacked on a phone", PHONE, true],
    ] as const) {
      it(`lays out a datetime picker's fields ${label}`, async () => {
        const page = await harness.open(await fixture("contexts/datetimepicker/actions"), {
          viewport,
        });
        const [picker, date, time] = await Promise.all(
          [
            ".sbk-datetimepicker",
            ".sbk-datetimepicker .sbk-datepicker__input",
            ".sbk-datetimepicker__column + .sbk-datetimepicker__column .sbk-datetimepicker__control",
          ].map((s) => page.locator(s).first().boundingBox()),
        );
        const round = (n: number) => Math.round(n);
        expect(
          stacked
            ? [
                round(time!.x - date!.x),
                round(time!.y - (date!.y + date!.height)),
                round(date!.width),
                round(time!.width),
              ]
            : [
                round(time!.x - (date!.x + date!.width)),
                round(time!.y - date!.y),
                round(date!.width),
                round(time!.width),
              ],
        ).toEqual(
          stacked
            ? [0, 8, round(picker!.width), round(picker!.width)]
            : [8, 0, round((picker!.width - 8) / 2), round((picker!.width - 8) / 2)],
        );
      });
    }
  });
});
