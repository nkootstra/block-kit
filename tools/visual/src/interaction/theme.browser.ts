// Interaction tests, run in every engine: see helpers.ts.
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Page } from "playwright";
import { type Mount, settle } from "./harness";
import { fixture, inEachEngine, option, plain } from "./helpers";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

inEachEngine((_engine, harness) => {
  // Measured in Block Kit Builder in both themes (October 2026): field borders, code, the c-menu
  // surfaces, the calendar's selected day and the feedback icons.
  describe("Builder-measured states in both themes", () => {
    const page_ = (theme: "light" | "dark"): Mount => ({
      theme,
      blocks: [
        {
          type: "rich_text",
          elements: [
            {
              type: "rich_text_section",
              elements: [
                { type: "text", text: "Run " },
                { type: "text", text: "npm test", style: { code: true } },
              ],
            },
            { type: "rich_text_preformatted", elements: [{ type: "text", text: "const a = 1;" }] },
          ],
        },
        { type: "markdown", text: "```js\nconst b = 2;\n```" },
        {
          type: "actions",
          elements: [
            { type: "datepicker", action_id: "d", initial_date: "1990-04-28" },
            { type: "timepicker", action_id: "t", initial_time: "13:37" },
            { type: "overflow", action_id: "o", options: [option("One"), option("Two")] },
          ],
        },
        {
          type: "input",
          label: plain("Text"),
          element: { type: "plain_text_input", action_id: "p" },
        },
      ],
    });
    const props = (page: Page, selector: string, names: string[]) =>
      page
        .locator(selector)
        .first()
        .evaluate((el, ps) => {
          const c = getComputedStyle(el);
          return Object.fromEntries(ps.map((p) => [p, c.getPropertyValue(p)]));
        }, names);

    const WANT = {
      light: {
        field: {
          "background-color": "rgb(255, 255, 255)",
          "border-top-color": "rgb(124, 122, 127)",
        },
        inlineCode: {
          color: "rgb(192, 19, 67)",
          "background-color": "rgb(248, 248, 248)",
          "border-top-color": "rgba(94, 93, 96, 0.13)",
        },
        pre: {
          color: "rgb(29, 28, 29)",
          "background-color": "rgb(248, 248, 248)",
          "border-top-color": "rgba(94, 93, 96, 0.13)",
        },
        codeBox: {
          "background-color": "rgb(248, 248, 248)",
          "border-top-color": "rgba(29, 28, 29, 0.06)",
        },
        menu: {
          "background-color": "rgb(255, 255, 255)",
          "box-shadow":
            "rgba(29, 28, 29, 0.13) 0px 0px 0px 1px, rgba(0, 0, 0, 0.098) 0px 4px 6px -4px, rgba(0, 0, 0, 0.098) 0px 10px 15px -3px",
        },
        menuHighlight: { "background-color": "rgb(18, 100, 163)", color: "rgb(255, 255, 255)" },
        clearSort: { "background-color": "rgba(0, 0, 0, 0)", color: "rgb(192, 19, 67)" },
        clearSortHighlight: { "background-color": "rgb(224, 30, 90)", color: "rgb(255, 255, 255)" },
        selectedDay: {
          "background-color": "rgb(18, 100, 163)",
          color: "rgb(255, 255, 255)",
          "border-top-color": "rgba(94, 93, 96, 0.13)",
        },
        icon: "rgb(69, 68, 71)",
      },
      dark: {
        field: { "background-color": "rgb(26, 29, 33)", "border-top-color": "rgb(121, 124, 129)" },
        inlineCode: {
          color: "rgb(232, 145, 45)",
          "background-color": "rgb(26, 29, 33)",
          "border-top-color": "rgba(121, 124, 129, 0.3)",
        },
        pre: {
          color: "rgb(209, 210, 211)",
          "background-color": "rgb(26, 29, 33)",
          "border-top-color": "rgba(121, 124, 129, 0.3)",
        },
        codeBox: {
          "background-color": "rgb(33, 36, 40)",
          "border-top-color": "rgba(248, 248, 248, 0.06)",
        },
        menu: {
          "background-color": "rgb(33, 36, 40)",
          "box-shadow":
            "rgba(232, 232, 232, 0.13) 0px 0px 0px 1px, rgba(0, 0, 0, 0.098) 0px 4px 6px -4px, rgba(0, 0, 0, 0.098) 0px 10px 15px -3px",
        },
        // contexts/overflow/actions@open-hover-menuitem-2+dark
        menuHighlight: { "background-color": "rgb(10, 119, 167)", color: "rgb(248, 248, 248)" },
        clearSort: { "background-color": "rgba(0, 0, 0, 0)", color: "rgb(222, 103, 138)" },
        clearSortHighlight: { "background-color": "rgb(211, 48, 93)", color: "rgb(248, 248, 248)" },
        // Every dark `@open` reference with a selected day since November 2026 fills it #0a77a7
        // (contexts/datetimepicker/actions@open+dark, catalog/input/datepicker@open+dark).
        selectedDay: {
          "background-color": "rgb(10, 119, 167)",
          color: "rgb(255, 255, 255)",
          "border-top-color": "rgba(121, 124, 129, 0.3)",
        },
        icon: "rgb(185, 186, 189)",
      },
    } as const;

    for (const theme of ["light", "dark"] as const) {
      const want = WANT[theme];
      describe(theme, () => {
        it("draws text, date and time fields on Slack's surface and border", async () => {
          const page = await harness.open(page_(theme));
          const names = ["background-color", "border-top-color"];
          expect([
            await props(page, ".sbk-text-input", names),
            await props(page, ".sbk-datepicker__input", names),
            await props(page, ".sbk-timepicker__control", names),
          ]).toEqual([want.field, want.field, want.field]);
        });

        it("colours inline code, a preformatted block and a Markdown code box as Slack does", async () => {
          const page = await harness.open(page_(theme));
          const code = await page.evaluate(() => {
            const el = [...document.querySelectorAll("code")].find(
              (c) => c.textContent === "npm test",
            );
            el?.setAttribute("data-probe", "inline");
            return Boolean(el);
          });
          expect(code).toBe(true);
          expect(
            await props(page, '[data-probe="inline"]', [
              "color",
              "background-color",
              "border-top-color",
            ]),
          ).toEqual(want.inlineCode);
          expect(
            await props(page, ".sbk-rich-text__pre", [
              "color",
              "background-color",
              "border-top-color",
            ]),
          ).toEqual(want.pre);
          expect(
            await props(page, ".sbk-code-block__box", ["background-color", "border-top-color"]),
          ).toEqual(want.codeBox);
        });

        it("opens the overflow menu on Slack's c-menu surface", async () => {
          const page = await harness.open(page_(theme));
          await page.click(".sbk-overflow__button");
          await settle(page);
          expect(
            await props(page, ".sbk-overflow__menu", ["background-color", "box-shadow"]),
          ).toEqual(want.menu);
        });

        // contexts/overflow/actions@open-hover-menuitem-2
        it("highlights the overflow option under the pointer in Slack's colors", async () => {
          const page = await harness.open(page_(theme));
          await page.click(".sbk-overflow__button");
          await page.getByRole("menuitem", { name: "Two" }).hover();
          await settle(page);
          expect(
            await props(page, ".sbk-overflow__option[data-active]", ["background-color", "color"]),
          ).toEqual(want.menuHighlight);
        });

        it("highlights the sort menu's item under the pointer in the same colors", async () => {
          const page = await harness.open({
            ...(await fixture("catalog/table/numeric-sort-data-table")),
            theme,
          });
          await page.getByRole("button", { name: "Amount" }).click();
          await page.getByRole("menuitemradio", { name: "Descending" }).hover();
          await settle(page);
          expect(
            await props(page, ".sbk-data-table__sort-item[data-active]", [
              "background-color",
              "color",
            ]),
          ).toEqual(want.menuHighlight);
        });

        // catalog/table/basic-data-table@sorted-open and @sorted-over-clear
        it("draws Clear Sort in red, on red under the pointer and the arrow keys", async () => {
          const page = await harness.open({
            ...(await fixture("catalog/table/basic-data-table")),
            theme,
          });
          const header = page.getByRole("button", { name: "Name", exact: true });
          await header.click();
          await page.getByRole("menuitemradio", { name: "Descending" }).click();
          await header.click();
          await settle(page);
          const colors = ["background-color", "color"];
          const item = ".sbk-data-table__sort-item--danger";
          expect(await props(page, item, colors)).toEqual(want.clearSort);
          await page.getByRole("menuitem", { name: "Clear Sort" }).hover();
          await settle(page);
          expect(await props(page, item, colors)).toEqual(want.clearSortHighlight);
          // From Clear Sort to Descending and back, with the pointer still.
          await page.keyboard.press("ArrowUp");
          await settle(page);
          expect(await props(page, item, colors)).toEqual(want.clearSort);
          await page.keyboard.press("ArrowDown");
          await settle(page);
          expect(await props(page, item, colors)).toEqual(want.clearSortHighlight);
        });

        it("opens the data table's sort menu on the same surface", async () => {
          const page = await harness.open({
            ...(await fixture("catalog/table/numeric-sort-data-table")),
            theme,
          });
          await page.getByRole("button", { name: "Amount" }).click();
          await settle(page);
          expect(
            await props(page, ".sbk-data-table__sort-menu", ["background-color", "box-shadow"]),
          ).toEqual(want.menu);
        });

        it("opens a chart's actions menu on the same surface", async () => {
          const page = await harness.open({
            ...(await fixture("catalog/data-visualization/bar-single-series")),
            theme,
          });
          await page.hover(".sbk-dataviz");
          await page.click(".sbk-hover-actions--chart .sbk-hover-actions__button");
          await settle(page);
          expect(
            await props(page, ".sbk-hover-actions__menu", ["background-color", "box-shadow"]),
          ).toEqual(want.menu);
        });

        it("fills the selected day Slack's blue and keeps its grid line", async () => {
          const page = await harness.open(page_(theme));
          await page.click(".sbk-datepicker__input");
          await page.mouse.move(5, 5);
          await settle(page);
          expect(
            await props(page, ".sbk-calendar__cell--selected", [
              "background-color",
              "color",
              "border-top-color",
            ]),
          ).toEqual(want.selectedDay);
        });

        it("draws the feedback icons in Slack's secondary grey", async () => {
          const page = await harness.open({
            ...(await fixture("extra/context-actions/feedback-row")),
            theme,
          });
          expect(
            (await props(page, ".sbk-feedback-buttons .sbk-icon-button", ["color"])).color,
          ).toBe(want.icon);
        });
      });
    }
  });

  describe("theme colours", () => {
    const controls = (theme: "light" | "dark"): Mount => ({
      theme,
      blocks: [
        {
          type: "actions",
          elements: [
            {
              type: "static_select",
              action_id: "s",
              placeholder: plain("Pick one"),
              options: [option("Alpha"), option("Bravo")],
            },
            { type: "timepicker", action_id: "t", initial_time: "13:00" },
            { type: "datepicker", action_id: "d" },
            { type: "button", action_id: "b", text: plain("Go") },
            { type: "datetimepicker", action_id: "dt" },
          ],
        },
      ],
    });

    /** The computed properties of the first match, as `name: value` for a readable diff. */
    const read = (page: Page, selector: string, props: string[], pseudo?: string) =>
      page
        .locator(selector)
        .first()
        .evaluate(
          (el, [names, pseudoEl]) => {
            const c = getComputedStyle(el, (pseudoEl as string | undefined) ?? null);
            return Object.fromEntries((names as string[]).map((n) => [n, c.getPropertyValue(n)]));
          },
          [props, pseudo] as const,
        );

    const EXPECTED = {
      light: {
        selectBorder: "rgb(124, 122, 127)",
        listBg: "rgb(248, 248, 248)",
        listShadow:
          "rgba(94, 93, 96, 0.13) 0px 0px 0px 1px, rgba(0, 0, 0, 0.098) 0px 4px 6px -4px, rgba(0, 0, 0, 0.098) 0px 10px 15px -3px",
        highlight: { "background-color": "rgb(18, 100, 163)", color: "rgb(255, 255, 255)" },
        buttonHover: "rgb(248, 248, 248)",
        iconButtonHover: "rgb(234, 234, 234)",
        calendarBg: "rgb(255, 255, 255)",
        calendarShadow:
          "rgba(29, 28, 29, 0.13) 0px 0px 0px 1px, rgba(0, 0, 0, 0.08) 0px 4px 12px 0px",
        day: "rgb(29, 28, 29)",
        grid: "rgba(94, 93, 96, 0.13)",
        today: "rgb(18, 100, 163)",
      },
      dark: {
        selectBorder: "rgb(121, 124, 129)",
        listBg: "rgb(26, 29, 33)",
        listShadow:
          "rgba(121, 124, 129, 0.3) 0px 0px 0px 1px, rgba(0, 0, 0, 0.098) 0px 4px 6px -4px, rgba(0, 0, 0, 0.098) 0px 10px 15px -3px",
        highlight: { "background-color": "rgb(10, 119, 167)", color: "rgb(255, 255, 255)" },
        buttonHover: "rgb(26, 29, 33)",
        iconButtonHover: "rgb(33, 36, 40)",
        calendarBg: "rgb(26, 29, 33)",
        calendarShadow:
          "rgba(232, 232, 232, 0.13) 0px 0px 0px 1px, rgba(0, 0, 0, 0.08) 0px 4px 12px 0px",
        day: "rgb(209, 210, 211)",
        grid: "rgba(121, 124, 129, 0.3)",
        today: "rgb(43, 165, 206)",
      },
    } as const;

    for (const theme of ["light", "dark"] as const) {
      const want = EXPECTED[theme];

      describe(theme, () => {
        // contexts/datetimepicker/home and its @dark for the date-time picker's own time field.
        it("draws the border of a select, time and date-time field", async () => {
          const page = await harness.open(controls(theme));
          for (const field of [
            ".sbk-select__control",
            ".sbk-timepicker__control",
            ".sbk-datetimepicker__control--time",
          ])
            expect([field, await read(page, field, ["border-top-color"])]).toEqual([
              field,
              { "border-top-color": want.selectBorder },
            ]);
        });

        it("opens the select list on Slack's surface, ring and highlight", async () => {
          const page = await harness.open(controls(theme));
          await page.click(".sbk-select__control");
          await settle(page);
          expect(await read(page, ".sbk-select__menu", ["background-color", "box-shadow"])).toEqual(
            { "background-color": want.listBg, "box-shadow": want.listShadow },
          );
          // The blue highlight is the keyboard's; the list opens on Slack's grey typed highlight.
          await page.keyboard.press("ArrowDown");
          await settle(page);
          expect(
            await read(page, ".sbk-select__option[data-active]", ["background-color", "color"]),
          ).toEqual(want.highlight);
        });

        it("opens the time list on the same surface, ring and highlight", async () => {
          const page = await harness.open(controls(theme));
          await page.click(".sbk-timepicker__control");
          await settle(page);
          expect(
            await read(page, ".sbk-timepicker__menu", ["background-color", "box-shadow"]),
          ).toEqual({ "background-color": want.listBg, "box-shadow": want.listShadow });
          await page.keyboard.press("ArrowDown");
          await settle(page);
          expect(
            await read(page, ".sbk-timepicker__option[data-active]", ["background-color", "color"]),
          ).toEqual(want.highlight);
        });

        it("fills a hovered default button", async () => {
          const page = await harness.open(controls(theme));
          await page.hover(".sbk-button");
          await settle(page);
          expect(await read(page, ".sbk-button", ["background-color"])).toEqual({
            "background-color": want.buttonHover,
          });
        });

        it("fills a hovered icon button", async () => {
          const page = await harness.open({
            ...(await fixture("catalog/agents/message-feedback")),
            theme,
          });
          await page.hover(".sbk-icon-button");
          await settle(page);
          expect(await read(page, ".sbk-icon-button", ["background-color"])).toEqual({
            "background-color": want.iconButtonHover,
          });
        });

        it("draws the calendar's surface, days, grid and today", async () => {
          const page = await harness.open(controls(theme));
          await page.click(".sbk-datepicker__input");
          await page.mouse.move(790, 690);
          await settle(page);
          expect(
            await read(page, ".sbk-datepicker__popup", ["background-color", "box-shadow"]),
          ).toEqual({ "background-color": want.calendarBg, "box-shadow": want.calendarShadow });
          // With no initial date the calendar opens on this month, so today is in view.
          const day =
            ".sbk-calendar__cell:not(.sbk-calendar__cell--empty, .sbk-calendar__cell--today)";
          expect(await read(page, day, ["color", "border-top-color"])).toEqual({
            color: want.day,
            "border-top-color": want.grid,
          });
          expect({
            text: (await read(page, ".sbk-calendar__cell--today", ["color"])).color,
            ring: (await read(page, ".sbk-calendar__cell--today", ["border-top-color"], "::after"))[
              "border-top-color"
            ],
          }).toEqual({ text: want.today, ring: want.today });
        });
      });
    }
  });

  // extra/modal/alert and its @dark
  describe("alert colors", () => {
    const WANT = {
      light: {
        default: ["rgb(234, 234, 234)", "rgb(94, 93, 96)"],
        info: ["rgba(54, 197, 240, 0.13)", "rgb(18, 100, 163)"],
        warning: ["rgba(255, 198, 0, 0.18)", "rgb(107, 80, 0)"],
        error: ["rgba(255, 129, 170, 0.13)", "rgb(192, 19, 67)"],
        success: ["rgba(76, 200, 148, 0.25)", "rgb(0, 122, 90)"],
      },
      dark: {
        default: ["rgb(33, 36, 40)", "rgb(154, 155, 158)"],
        info: ["rgba(3, 102, 150, 0.25)", "rgb(43, 165, 206)"],
        warning: ["rgba(160, 115, 0, 0.18)", "rgb(222, 167, 0)"],
        error: ["rgba(180, 21, 65, 0.25)", "rgb(222, 103, 138)"],
        success: ["rgba(16, 111, 77, 0.33)", "rgb(61, 170, 124)"],
      },
    };
    it.each(["light", "dark"] as const)("fills each level as Slack does in %s", async (theme) => {
      const levels = Object.keys(WANT[theme]);
      const page = await harness.open({
        theme,
        blocks: levels.map((level) => ({ type: "alert", level, text: plain(level) })),
      });
      const drawn = await page.locator(".sbk-alert").evaluateAll((alerts) =>
        alerts.map((alert) => {
          const icon = alert.querySelector(".sbk-alert__icon")!;
          return [getComputedStyle(alert).backgroundColor, getComputedStyle(icon).color];
        }),
      );
      expect(Object.fromEntries(levels.map((level, i) => [level, drawn[i]!]))).toEqual(WANT[theme]);
    });
  });
});
