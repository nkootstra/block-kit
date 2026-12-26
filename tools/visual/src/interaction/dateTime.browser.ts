// Interaction tests, run in every engine: see helpers.ts.
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Locator, Page } from "playwright";
import { ENGINES, type Mount, settle, tabTo } from "./harness";
import {
  becomes,
  BLUE,
  CONTENT_SEC,
  fixture,
  focused,
  inEachEngine,
  plain,
  style,
  TEXT,
} from "./helpers";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

// Popovers open on whole pixels, as Slack's do (Popover.tsx), so their gaps are measured between
// whole-pixel edges: below 22.5px lines a field can end on a half pixel.

inEachEngine((engine, harness) => {
  describe("time picker list", () => {
    const picker: Mount = {
      blocks: [
        {
          type: "actions",
          elements: [{ type: "timepicker", action_id: "t", initial_time: "13:37" }],
        },
      ],
    };

    // contexts/timepicker/actions@open: Slack's 24 times take 682px, as it counts 30px for each of the
    // five it hasn't drawn yet, and 706px with the padding. Opened on a time further down, two are
    // left (extra/actions/timepicker-on-the-hour@open: 676px).
    for (const [time, height] of [
      [undefined, 706],
      ["11:00", 700],
    ] as const) {
      it(`opens the list ${height}px tall inside, as Slack does, and ends at its last time`, async () => {
        const element = { type: "timepicker", action_id: "t", initial_time: time };
        const page = await harness.open({ blocks: [{ type: "actions", elements: [element] }] });
        await page.locator(".sbk-timepicker__control").click();
        const list = page.locator(".sbk-timepicker__menu");
        await becomes(() => list.evaluate((el) => el.scrollHeight), height);
        await list.evaluate((el) => el.scrollTo(0, el.scrollHeight));
        await becomes(() => list.evaluate((el) => [el.scrollHeight, el.scrollTop]), [696, 432]);
      });
    }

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

    // extra/modal/actions-pickers@open: 250px for a field stretched to 228px. The dialog here is wider
    // than the Builder's preview, and so is the field.
    it("opens a list 22px wider than a field that a modal's actions block stretches", async () => {
      const page = await harness.open({
        view: (await fixture("extra/modal/actions-pickers")) as Mount["view"],
      });
      await page.locator(".sbk-timepicker__control").first().click();
      await settle(page);
      const width = async (s: string) => (await page.locator(s).first().boundingBox())?.width;
      expect(await width(".sbk-timepicker__control")).toBe(268);
      expect(await width(".sbk-timepicker__menu")).toBe(290);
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
  describe("on a right-to-left page", () => {
    for (const [type, initial] of [
      ["timepicker", { initial_time: "10:30" }],
      // 10:30 AM on January 1, 2026, in UTC.
      ["datetimepicker", { initial_date_time: 1767263400 }],
    ] as const) {
      it(`reads a ${type}'s time from left to right, at the right of its field`, async () => {
        const page = await harness.open({
          blocks: [
            { type: "input", label: plain("When"), element: { type, action_id: "t", ...initial } },
          ],
        });
        await page.evaluate(() => void (document.documentElement.dir = "rtl"));
        /** Where the first and the last character of a text are, and the middle of its field. */
        const ends = (selector: string, around: string) =>
          page
            .locator(selector, { hasText: "AM" })
            .first()
            .evaluate((el, around) => {
              const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!;
              const x = (i: number) => {
                const range = document.createRange();
                range.setStart(text, i);
                range.setEnd(text, i + 1);
                return range.getBoundingClientRect().x;
              };
              const box = el.closest(around)!.getBoundingClientRect();
              return {
                inOrder: x(0) < x(text.textContent!.length - 1),
                atTheRight: x(0) > box.x + box.width / 2,
              };
            }, around);
        const right = { inOrder: true, atTheRight: true };
        expect(await ends(`.sbk-${type}__content-text`, "label")).toEqual(right);

        const input = page.locator(`.sbk-${type}__input`);
        await input.click();
        await settle(page);
        expect(await ends(".sbk-timepicker__option", ".sbk-timepicker__option")).toEqual(right);

        // Beside the text, a click puts the caret at that end of it.
        const field = (await input.boundingBox())!;
        const carets: (number | null)[] = [];
        for (const x of [field.x + field.width - 90, field.x + field.width - 1]) {
          await page.mouse.click(x, field.y + field.height / 2);
          carets.push(await input.evaluate((el: HTMLInputElement) => el.selectionStart));
        }
        expect(carets).toEqual([0, "10:30 AM".length]);
      });
    }
  });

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

    // contexts/datetimepicker/modal-input@time-open+dark: as in the timepicker, an open field's time
    // is in the primary text color, not the softer one it has at rest.
    it("brightens the chosen time while its list is open, in dark", async () => {
      const page = await harness.open({ ...picker(1_767_261_600), theme: "dark" });
      await page.click(TIME);
      await settle(page);
      const input = page.locator(".sbk-datetimepicker__input").first();
      expect(await input.evaluate((el) => getComputedStyle(el).color)).toBe("rgb(248, 248, 248)");
    });

    // 230px for the 208px field of contexts/datetimepicker/actions, 254px for the 232px one of
    // contexts/datetimepicker/modal-input@time-open.
    it("opens an hourly list 22px wider than the time field, 12px to its left", async () => {
      const page = await harness.open(picker());
      await page.click(TIME);
      await settle(page);
      const field = await box(page, TIME);
      const menu = await box(page, ".sbk-timepicker__menu");
      expect({
        size: [menu.width - field.width, menu.height],
        left: Math.round(menu.x - field.x),
        gap: Math.round(menu.y) - Math.round(field.y + field.height),
        first: await page.locator(".sbk-timepicker__option").first().textContent(),
      }).toEqual({ size: [22, 264], left: -12, gap: -4, first: "12:00 AM" });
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
      const scrolled = () =>
        page.evaluate(() => document.querySelector(".sbk-timepicker__menu")?.scrollTop);
      await page.click(TIME);
      await settle(page);
      expect([await gap(), await scrolled()]).toEqual([12, 96]);
      // Nothing is highlighted, so ArrowDown starts at the top.
      await page.keyboard.press("ArrowDown");
      await becomes(scrolled, 0);
    });

    // extra/actions/timepicker-on-the-hour@open, extra/actions/clear-confirm@time-open: as in a select's
    // list, the check starts 18px before the time.
    it.each([
      { type: "timepicker", action_id: "t", initial_time: "11:00" },
      { type: "datetimepicker", action_id: "dt", initial_date_time: 1767261600 },
    ])("ticks the chosen time in the list of a $type, 18px before it", async (element) => {
      const page = await harness.open({ blocks: [{ type: "actions", elements: [element] }] });
      await page.locator('input[role="combobox"]').last().click();
      await settle(page);
      const chosen = page.locator('.sbk-timepicker__option[aria-selected="true"]');
      const { gap, middle } = await chosen.evaluate((row) => {
        const box = (selector: string) => row.querySelector(selector)!.getBoundingClientRect();
        const check = box(".sbk-select__check");
        const { top, height } = row.getBoundingClientRect();
        return {
          gap: box("[dir=ltr]").left - check.left,
          middle: check.top + check.height / 2 - (top + height / 2),
        };
      });
      expect({ gap, middle }).toEqual({ gap: 18, middle: 0 });
      expect(await page.locator(".sbk-select__check").count()).toBe(1);
      // White on the blue highlight, like the time.
      await chosen.hover();
      await settle(page);
      expect(await style(page, ".sbk-select__check")).toMatchObject({
        color: "rgb(255, 255, 255)",
      });
    });

    // extra/actions/timepicker-on-the-hour@keyboard: a time picker's list opens on the chosen time as
    // well (scrollTop 96), without highlighting it, and the first ArrowDown goes to the top.
    it("opens a time picker's list on the chosen time, and goes to the top on ArrowDown", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "actions",
            elements: [{ type: "timepicker", action_id: "t", initial_time: "11:00" }],
          },
        ],
      });
      const scrolled = () =>
        page.evaluate(() => document.querySelector(".sbk-timepicker__menu")?.scrollTop);
      await page.click(".sbk-timepicker input");
      await becomes(scrolled, 96);
      await page.keyboard.press("ArrowDown");
      await becomes(scrolled, 0);
    });

    // extra/actions/timepicker-on-the-hour@space-opens and @type-after-escape.
    it("opens on the chosen time as you type, and goes to the top as you type on", async () => {
      const page = await harness.open(await fixture("extra/actions/timepicker-on-the-hour"));
      const scrolled = () =>
        page.evaluate(() => document.querySelector(".sbk-timepicker__menu")?.scrollTop);
      await tabTo(page, ".sbk-timepicker__input");
      await page.keyboard.type("4");
      await becomes(scrolled, 96);
      await page.keyboard.type(":");
      await becomes(scrolled, 0);
    });

    // Enter opens the closed list (contexts/timepicker/actions@enter-opens, contexts/datetimepicker's),
    // and typing in the closed field replaces the chosen time (@space-opens).
    for (const [type, initial, content] of [
      ["timepicker", { initial_time: "11:00" }, ".sbk-timepicker__content"],
      ["datetimepicker", { initial_date_time: 1767261600 }, ".sbk-datetimepicker__content-text"],
    ] as const)
      it(`takes a time typed right after tabbing to a ${type}, and opens it with Enter`, async () => {
        const page = await harness.open({
          blocks: [{ type: "actions", elements: [{ type, action_id: "t", ...initial }] }],
        });
        const field = page.getByRole("combobox").last();
        const open = () => page.locator(".sbk-timepicker__menu").count();
        // Focused with its text selected, as Tab does.
        await field.evaluate((el) => (el as HTMLInputElement).select());
        await page.keyboard.press("Enter");
        await becomes(open, 1);
        await page.keyboard.press("Escape");
        await becomes(open, 0);
        await field.evaluate((el) => (el as HTMLInputElement).select());
        await page.keyboard.type("3:15 pm");
        expect(await field.inputValue()).toBe("3:15 pm");
        await page.keyboard.press("Enter");
        await becomes(open, 0);
        expect(await page.locator(content).last().textContent()).toBe("3:15 PM");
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
    const GRID = "rgba(94, 93, 96, 0.13)";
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

    // The calendar is 348px wide with 8px kept free on both sides, so it needs a window of 364px. In
    // a narrower one the days' columns and the arrows give way. 305px is a 320px window with a
    // scrollbar. September is the longest month, and text is wider in some systems and fonts, so its
    // name has a fifth to spare.
    for (const width of [364, 320, 305]) {
      it(`keeps every day in a window ${width}px wide`, async () => {
        const page = await harness.open(
          {
            blocks: [
              {
                type: "actions",
                elements: [{ type: "datepicker", action_id: "d", initial_date: "2026-09-16" }],
              },
            ],
          },
          { viewport: { width, height: 568 } },
        );
        await page.click(".sbk-datepicker__toggle");
        await settle(page);
        const got = await page.evaluate(() => {
          const popup = document.querySelector(".sbk-datepicker__popup")!.getBoundingClientRect();
          const label = document.querySelector(".sbk-calendar__label")!;
          const name = document.createRange();
          name.selectNodeContents(label);
          const { paddingLeft, paddingRight } = getComputedStyle(label);
          const room = label.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
          const buttons = [...document.querySelectorAll(".sbk-datepicker__popup button")];
          const boxes = buttons.map((button) => button.getBoundingClientRect());
          return {
            popup: [popup.left, popup.right],
            outside: boxes.filter((box) => box.left < popup.left || box.right > popup.right).length,
            narrowest: Math.min(...boxes.map((box) => box.width)) >= 24,
            month: label.textContent,
            monthHasRoom: room >= 1.2 * name.getBoundingClientRect().width,
          };
        });
        expect(got).toEqual({
          popup: [8, width - 8],
          outside: 0,
          narrowest: true,
          month: "September 2026",
          monthHasRoom: true,
        });
        // A Saturday, in the last column.
        await page.click('[data-date="2026-09-19"]');
        expect(await page.locator(".sbk-datepicker__input").inputValue()).toBe("09/19/2026");
      });
    }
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

    // An actions block's field starts on half a pixel and an input block's on a whole one, and Slack's
    // clock sits a pixel higher in the first (catalog/actions/timepicker, catalog/input/timepicker).
    // The browser rounds our icon's box from the same place, half a pixel down.
    it("starts the small clock's box 7.5px into the field", async () => {
      const page = await harness.open(inMessage(time));
      const top = await page.evaluate(() => {
        const icon = document.querySelector(".sbk-timepicker__icon > .sbk-clock")!;
        const field = document.querySelector(".sbk-timepicker__control")!.getBoundingClientRect();
        return icon.getBoundingClientRect().y - field.y;
      });
      expect(top).toBe(7.5);
    });

    // The calendar and the clock are characters of our own fonts (IconFonts.css), 13px in a message's
    // field and 15px in a modal's, tuned against Slack's pixels (`contexts/datepicker/actions` and
    // `modal-input`, `extra/fidelity/datetimepicker/empty`). `inked` reads what is painted along a line through the field, as [start, end]
    // in pixels from its left or top edge, so a part that moves, resizes or goes fails, and so does
    // a system font's character in its place. Without the font the field shows an svg of the same
    // icon, close to the same lines.
    // Playwright waits for every font before a screenshot, and one of these tests has one that never
    // comes.
    beforeAll(() => void (process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY = "1"));
    afterAll(() => void delete process.env.PW_TEST_SCREENSHOT_NO_FONTS_READY);
    const ICONS = {
      calendar: {
        what: "the date field's calendar",
        element: date,
        family: "sbk-calendar",
        field: ".sbk-datepicker__input_wrap",
        icon: ".sbk-datepicker__icon",
        input: ".sbk-datepicker__input",
      },
      clock: {
        what: "the time field's clock",
        element: time,
        family: "sbk-clock",
        field: ".sbk-timepicker__control",
        icon: ".sbk-timepicker__icon > .sbk-clock",
        input: ".sbk-timepicker__input",
      },
    };
    type Icon = (typeof ICONS)[keyof typeof ICONS];
    const inked = async (page: Page, of: Icon, axis: "x" | "y", at: number, scale: number) => {
      const field = (await page.locator(of.field).first().boundingBox())!;
      // On a right-to-left page the same drawing is as far from the right edge as it was from the
      // left one, and is read as if it still were there.
      const moved = await page
        .locator(of.icon)
        .first()
        .evaluate(
          (icon, { x, width }) => {
            const { direction, fontSize } = getComputedStyle(icon);
            const right = x + width - icon.getBoundingClientRect().right;
            return direction === "rtl" ? width - parseFloat(fontSize) - 2 * right : 0;
          },
          { x: field.x, width: field.width },
        );
      field.x += moved;
      const clip = { x: Math.floor(field.x), y: Math.floor(field.y), width: 32, height: 36 };
      const { PNG } = await import("pngjs");
      const png = PNG.sync.read(await page.screenshot({ clip }));
      const [along, across] = axis === "x" ? (["x", "y"] as const) : (["y", "x"] as const);
      const line = Math.round((at + field[across] - clip[across]) * scale);
      const offset = field[along] - clip[along];
      const ink: number[][] = [];
      // Between the field's border and its text, or its foot. To the left of an icon at the right
      // the text ends, 7px in at most.
      for (let i = (moved ? 7.25 : 4) * scale; i < 27 * scale; i++) {
        const [x, y] = axis === "x" ? [i, line] : [line, i];
        if (png.data[(y * png.width + x) * 4]! > 160) continue;
        const last = ink.at(-1);
        if (last && last[1] === i) last[1] = i + 1;
        else ink.push([i, i + 1]);
      }
      return ink.map((run) => run.map((v) => Math.round((v / scale - offset) * 10) / 10));
    };
    // Engines and systems smooth a character's edges differently, by up to 0.2px, and round a text
    // line's place down the page by up to half a pixel. The svg starts on a whole pixel, up to
    // half a pixel off both ways, and its dots are round, so a line off their middle is shorter.
    const FONT = { x: 0.25, y: 0.5, lines: 0.25 };
    const SVG = { x: 0.6, y: 0.6, lines: 0.5 };
    /** Expects the same runs, starting within `start` of where they should. */
    const near = (actual: number[][], expected: number[][], start: number, lines: number) => {
      const [from, to] = [actual[0]?.[0] ?? 0, expected[0]![0]!];
      const close =
        actual.length === expected.length &&
        Math.abs(from - to) <= start &&
        actual.every((run, i) =>
          run.every((v, j) => Math.abs(v - from - (expected[i]![j]! - to)) <= lines),
        );
      expect(close ? expected : actual).toEqual(expected);
    };

    /** How far down a field the middle of its icon's ink is, on a screen of `scale` pixels to a CSS pixel. */
    const middle = async (page: Page, field: Locator, scale = 2) => {
      const { x, y, height } = (await field.boundingBox())!;
      // The icon alone, without the field's border and its text.
      const clip = { x: x + 5, y: Math.floor(y) + 3, width: 22, height: Math.floor(height) - 5 };
      const { PNG } = await import("pngjs");
      const png = PNG.sync.read(await page.screenshot({ clip, fullPage: true }));
      let [ink, down] = [0, 0];
      for (let row = 0; row < png.height; row++)
        for (let column = 0; column < png.width; column++) {
          const dark = png.data[0]! - png.data[(row * png.width + column) * 4]!;
          ink += dark;
          down += dark * (row + 0.5);
        }
      return clip.y + down / ink / scale - y;
    };

    const LOOKS = [
      async () => {},
      (page: Page) => page.evaluate(() => void (document.documentElement.dir = "rtl")),
      // Not every engine can emulate forced colors; one that can't draws the same page again.
      (page: Page) => page.emulateMedia({ forcedColors: "active" }),
    ];
    const showSvg = (page: Page, { icon }: Icon, shown: boolean) =>
      page
        .locator(`${icon} svg`)
        .evaluate(
          (svg, visibility) => void (svg.style.visibility = visibility),
          shown ? "" : "hidden",
        );
    // Takes an icon font's rule out of the page, and puts it back with another source if given.
    const replaceFont = (page: Page, family: string, source: "none" | "same" | "slow") =>
      page.evaluate(
        async ([family, source]) => {
          for (const sheet of document.styleSheets) {
            const at = [...sheet.cssRules].findIndex(
              (rule) => rule instanceof CSSFontFaceRule && rule.cssText.includes(family),
            );
            if (at < 0) continue;
            const rule = sheet.cssRules[at]!.cssText;
            sheet.deleteRule(at);
            if (source === "same") sheet.insertRule(rule, at);
            if (source === "slow") {
              const url = "https://fonts.invalid/icon.woff2";
              sheet.insertRule(`@font-face { font-family: "${family}"; src: url("${url}"); }`, at);
            }
            // Lay the text out, so the browser asks for the font.
            document.body.getBoundingClientRect();
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            return;
          }
          throw new Error(`the page has no ${family} font`);
        },
        [family, source] as const,
      );
    const LOST = [
      [
        "is blocked by the page's policy",
        async (page: Page, family: string) => {
          await page.evaluate(() => {
            const policy = document.createElement("meta");
            policy.httpEquiv = "Content-Security-Policy";
            policy.content = "font-src 'self'";
            document.head.append(policy);
          });
          await replaceFont(page, family, "same");
        },
      ],
      [
        "hasn't arrived",
        async (page: Page, family: string) => {
          await page.route("https://fonts.invalid/**", () => {});
          const asked = page.waitForRequest("https://fonts.invalid/**");
          await replaceFont(page, family, "slow");
          await asked;
        },
      ],
      [
        "is missing from the stylesheet",
        (page: Page, family: string) => replaceFont(page, family, "none"),
      ],
    ] as const;

    // A font whose one character is a blank hair space, 0.6em wide as in Menlo and Courier.
    const WIDE_HAIR_SPACE =
      "data:font/woff2;base64,d09GMgABAAAAAAEoAAoAAAAAAoAAAADhAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAABmAANAocNgE2AiQDBgsGAAQgBXgHIBvhAQAuDoxbn8HSRXJs4LOQZxFVe389e0uMMkQXssXY77B4HArrec5DedBfNxds2WKKhjZ0iGAQ4bx4IAt6u3Givu/p5PjulxCSEokD5SxuAUWW29gSnWI0q9sVo2ZpQZP8Aq/BySoY6k5AYWDfEOxrJ2gtnKzO52lxC4ACjaCxAGgQem1hox+mvwkIwueF77ct/8tj/MKPh9nzQF3VhKFAGCdzqBnzUFcCAEh3EkFpAQUAgPYiILYQUJZsGdIr4shhnWXT0wLa9Y359fD0ddT3fS2RegftqA8LAjkqz4AjDAA=";

    // Lines through the calendar's second row of dots and its middle column of dots, and through the
    // clock's ring and both parts of its hand.
    for (const [icon, where, mount, rowAt, across, columnAt, down] of [
      [
        ICONS.calendar,
        "a message",
        inMessage,
        15.3,
        [
          [8.6, 9.6],
          [11.4, 12.4],
          [14, 15],
          [16.6, 17.6],
          [19.4, 20.4],
        ],
        14.5,
        [
          [8.1, 9.3],
          [10.8, 11.9],
          [12.9, 14.1],
          [14.6, 16],
          [16.6, 17.9],
          [19, 19.9],
        ],
      ],
      [
        ICONS.calendar,
        "a modal",
        inModal,
        19.8,
        [
          [12.8, 13.9],
          [16, 17],
          [19, 20],
          [22, 23],
          [25.1, 26.3],
        ],
        19.5,
        [
          [11.3, 12.5],
          [14.4, 15.5],
          [16.6, 18.1],
          [18.9, 20.4],
          [21, 22.5],
          [23.8, 24.9],
        ],
      ],
      [
        ICONS.clock,
        "a message",
        inMessage,
        12.5,
        [
          [8.9, 9.9],
          [13.9, 14.9],
          [19.1, 20.1],
        ],
        15.6,
        [
          [8.5, 9.5],
          [13.8, 14.8],
          [18.8, 19.8],
        ],
      ],
      [
        ICONS.clock,
        "a modal",
        inModal,
        17,
        [
          [12.9, 13.9],
          [18.8, 19.9],
          [25, 26.2],
        ],
        20.8,
        [
          [11.6, 12.8],
          [17.9, 19],
          [23.8, 24.9],
        ],
      ],
    ] as const) {
      const iconDrawn = async (page: Page, within: typeof FONT) => {
        const [row, column] = [
          await inked(page, icon, "x", rowAt, 8),
          await inked(page, icon, "y", columnAt, 8),
        ];
        near(row, across as unknown as number[][], within.x, within.lines);
        near(column, down as unknown as number[][], within.y, within.lines);
      };

      it(`draws each part of ${icon.what} where Slack's sits, in ${where}`, async () => {
        const page = await harness.open(mount(icon.element), { scale: 8 });
        await iconDrawn(page, FONT);
      });

      it(`draws ${icon.what} with the font alone, in ${where}`, async () => {
        const page = await harness.open(mount(icon.element), { scale: 8 });
        for (const look of LOOKS) {
          await look(page);
          await iconDrawn(page, FONT);
          const clip = (await page.locator(icon.field).first().boundingBox())!;
          const both = await page.screenshot({ clip });
          await showSvg(page, icon, false);
          expect((await page.screenshot({ clip })).equals(both)).toBe(true);
          await showSvg(page, icon, true);
        }
      });

      for (const [what, lose] of LOST) {
        it(`draws ${icon.what} as an svg when its font ${what}, in ${where}`, async () => {
          const page = await harness.open(mount(icon.element), { scale: 8 });
          await lose(page, icon.family);
          for (const look of LOOKS) {
            await look(page);
            await iconDrawn(page, SVG);
            // Nothing else is drawn there: no system character, no empty box.
            await showSvg(page, icon, false);
            expect(await inked(page, icon, "x", rowAt, 8)).toEqual([]);
            expect(await inked(page, icon, "y", columnAt, 8)).toEqual([]);
            await showSvg(page, icon, true);
          }
        });
      }

      it(`draws ${icon.what} as an svg when the app forces a monospaced font, in ${where}`, async () => {
        const page = await harness.open(mount(icon.element), { scale: 8 });
        await page.addStyleTag({
          content: `@font-face { font-family: "wide"; src: url("${WIDE_HAIR_SPACE}"); }
            * { font-family: "wide", monospace !important; }`,
        });
        const width = await page.locator(icon.icon).evaluate(async (el) => {
          await document.fonts.load('13px "wide"', "\u200A");
          return el.getBoundingClientRect().width;
        });
        // 0.6em: the test font is the one that's used.
        expect(width / (where === "a message" ? 13 : 15)).toBeCloseTo(0.6, 1);
        await iconDrawn(page, SVG);
      });

      it(`keeps ${icon.what} in place when the app indents its text, in ${where}`, async () => {
        const page = await harness.open(mount(icon.element), { scale: 8 });
        await page.addStyleTag({ content: "body { text-indent: 16px; }" });
        await iconDrawn(page, FONT);
        await replaceFont(page, icon.family, "none");
        await iconDrawn(page, SVG);
      });

      // Tools for readers do this. The browser rounds the taller line to a whole pixel, but no further.
      it(`keeps ${icon.what} within a pixel when the page forces a taller line, in ${where}`, async () => {
        for (const scale of [1, 2]) {
          const page = await harness.open(mount(icon.element), { scale });
          const field = page.locator(icon.field).first();
          const before = await middle(page, field, scale);
          await page.addStyleTag({ content: "* { line-height: 1.5 !important; }" });
          const moved = Math.abs((await middle(page, field, scale)) - before);
          expect(moved).toBeLessThan(1.05);
        }
      });

      // The time field itself is laid out differently there.
      if (icon === ICONS.clock) continue;
      it(`keeps ${icon.what} in place there without the sbk-root wrapper, in ${where}`, async () => {
        const page = await harness.open(mount(icon.element), { scale: 8 });
        await page.evaluate(() => {
          for (const root of document.querySelectorAll(".sbk-root"))
            root.classList.remove("sbk-root");
        });
        // Nothing resets the indent for the input here, so its border would cross the icon.
        await page.addStyleTag({
          content: `body { text-indent: 16px; }
            ${icon.input} { visibility: hidden; }`,
        });
        await iconDrawn(page, FONT);
        await replaceFont(page, icon.family, "none");
        await iconDrawn(page, SVG);
      });
    }

    // A browser puts a character on a whole pixel of the screen, so on a sharp one an icon that is drawn
    // another way ends up to a pixel from Slack's. This is how far down the field the middle of Slack's
    // is on a screen of two pixels to a CSS pixel, measured in each engine from the recordings
    // (December 2026, the same on a Mac and on Linux), with the field on half a pixel as it was there.
    // Our calendar is drawn 0.2px higher in its box than Slack's.
    const SLACK = {
      calendar: {
        13: { chromium: 13.75, firefox: 14.25, webkit: 13.75 },
        15: { chromium: 17.53, firefox: 17.53, webkit: 18.03 },
      },
      clock: {
        13: { chromium: 13.84, firefox: 14.34, webkit: 13.84 },
        15: { chromium: 17.63, firefox: 17.63, webkit: 18.13 },
      },
    };
    const timeOfBoth = { ...ICONS.clock, field: ".sbk-datetimepicker__control--time" };
    for (const [icon, size, name, slack, higher] of [
      [ICONS.calendar, 13, "catalog/actions/datepickers", SLACK.calendar[13], 0.2],
      [ICONS.clock, 13, "catalog/actions/timepicker", SLACK.clock[13], 0],
      [ICONS.calendar, 15, "extra/fidelity/datetimepicker/empty", SLACK.calendar[15], 0.2],
      [timeOfBoth, 15, "extra/fidelity/datetimepicker/empty", SLACK.clock[15], 0],
    ] as const) {
      it(`draws ${icon.what} on the same pixels as Slack's on a sharp screen, at ${size}px`, async () => {
        const ours = await harness.open(await fixture(name));
        // Only what is drawn.
        await ours.evaluate(() => document.querySelectorAll("script").forEach((el) => el.remove()));
        const html = await ours.content();
        // Chromium only rounds to the screen's own pixels when it is started for such a screen.
        const real = engine === "chromium";
        const browser = await ENGINES[engine].launch(
          real ? { args: ["--force-device-scale-factor=2"] } : {},
        );
        try {
          const page = await browser.newPage(real ? { viewport: null } : { deviceScaleFactor: 2 });
          await page.route(/^https?:/, (route) => route.fulfill({ status: 404, body: "" }));
          await page.setContent(html);
          expect(await page.evaluate(() => devicePixelRatio)).toBe(2);
          const field = page.locator(icon.field).first();
          await field.evaluate((el) => {
            document.body.style.margin = "0";
            const { x, y } = el.getBoundingClientRect();
            document.body.style.marginLeft = `${20 - (x % 1)}px`;
            document.body.style.marginTop = `${20.5 - (y % 1)}px`;
            return document.fonts.ready.then(() => undefined);
          });
          expect((await field.boundingBox())!.y % 1).toBe(0.5);
          expect(Math.abs((await middle(page, field)) + higher - slack[engine])).toBeLessThan(0.15);
        } finally {
          await browser.close();
        }
      });
    }

    // Without our font the clock is an svg, fitted to Slack's glyph at 13px in a message's field
    // (`catalog/actions/timepicker`) and 15px in a modal's (`contexts/timepicker/modal-input`,
    // `contexts/datetimepicker/modal-input`). The ring's and the hand's left, top, right and bottom,
    // without their strokes, in pixels from the field's top left corner.
    const small = { ring: [9.09, 8.56, 19.88, 19.35], hand: [14.33, 11.19, 16.94, 14.13] };
    const medium = { ring: [13.25, 12.05, 25.7, 24.5], hand: [19.31, 15.09, 22.31, 18.47] };
    const both = { type: "datetimepicker", action_id: "dt" };
    for (const [where, mount, control, clock] of [
      ["a message", inMessage(time), ".sbk-timepicker__control", small],
      ["a modal", inModal(time), ".sbk-timepicker__control", medium],
      ["a date and time field", inModal(both), ".sbk-datetimepicker__control--time", medium],
    ] as const) {
      it(`draws the time field's clock where Slack's sits without the font, in ${where}`, async () => {
        const page = await harness.open(mount);
        await replaceFont(page, "sbk-clock", "none");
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
        expect(drawn.strokes).toEqual(["1.57px", "1.53px"]);
        for (const shape of ["ring", "hand"] as const) {
          drawn[shape].forEach((v, i) => expect(Math.abs(v - clock[shape][i]!)).toBeLessThan(0.02));
        }
      });
    }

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

  // extra/actions/disabled-pickers: Slack lines a row up at the bottom, where a time picker keeps
  // 1.5px free. On a phone each picker has a row of its own.
  it.each([
    ["beside a time picker", 800, [9.5, 8, 45.5]],
    ["alone on its row", 400, [8, 44, 81.5]],
  ])("places a disabled date picker %s as Slack does", async (_, width, tops) => {
    const page = await harness.open(await fixture("extra/actions/disabled-pickers"), {
      viewport: { width, height: 700 },
    });
    await page.addStyleTag({ content: `.sbk-block { width: ${width === 400 ? 320 : 432}px }` });
    const found = await page.evaluate(() => {
      const top = document.querySelector(".sbk-actions")!.getBoundingClientRect().top;
      return [".sbk-datepicker", ".sbk-timepicker", ".sbk-datetimepicker"].map(
        (s) => document.querySelector(s)!.getBoundingClientRect().top - top,
      );
    });
    expect(found).toEqual(tops);
  });
});
