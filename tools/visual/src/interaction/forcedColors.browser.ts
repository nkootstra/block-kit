// Interaction tests, run in every engine: see helpers.ts.
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Page } from "playwright";
import { type Mount, settle, tabTo } from "./harness";
import { fixture, inEachEngine, option, plain } from "./helpers";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

const OPTIONS = ["Alpha", "Bravo", "Charlie"].map(option);
const actions = (element: object): Mount => ({
  blocks: [{ type: "actions", elements: [element] }],
});
const input = (element: object): Mount => ({
  blocks: [{ type: "input", label: plain("Label"), element }],
});
const select = actions({
  type: "static_select",
  action_id: "s",
  options: OPTIONS,
  initial_option: OPTIONS[1],
});
const time = actions({ type: "timepicker", action_id: "t", initial_time: "01:00" });
const calendar = (initial_date?: string) =>
  actions({ type: "datepicker", action_id: "d", initial_date });
/** Today, as the page's calendar has it. */
const today = () => new Date().toLocaleDateString("sv");
const boldText = input({
  type: "rich_text_input",
  action_id: "r",
  initial_value: {
    type: "rich_text",
    elements: [
      {
        type: "rich_text_section",
        elements: [{ type: "text", text: "Bold", style: { bold: true } }],
      },
    ],
  },
});
const table = () => fixture("catalog/table/basic-data-table");

const press = async (page: Page, ...keys: string[]) => {
  for (const key of keys) await page.keyboard.press(key);
};
const openThen =
  (selector: string, ...keys: string[]) =>
  async (page: Page) => {
    await page.click(selector);
    await press(page, ...keys);
  };
/** Well above the 16 pixels of a blinking caret, which can change on its own. */
const MORE_THAN_A_CARET = 200;
const SORT = ".sbk-data-table__col-header button";
const search = async (page: Page) => {
  await page.getByRole("button", { name: "Search table" }).click();
  // With a term in it, the field stays when it loses focus.
  await page.locator(".sbk-data-table__filter-input").fill("a");
};

// What takes the state away from the element and leaves everything else as it is.
const notHighlighted = (el: Element) => el.removeAttribute("data-active");
const notChosen = (el: Element) => {
  el.classList.remove("sbk-select__option--selected");
  el.querySelector(".sbk-select__check")!.remove();
};
const notPressed = (el: Element) => el.setAttribute("aria-pressed", "false");
const notFocused = () => (document.activeElement as HTMLElement).blur();

interface State {
  mount: Mount | (() => Mount | Promise<Mount>);
  /** Brings the page into the state. */
  enter?: (page: Page) => Promise<void>;
  /** The element that has it. */
  selector: string;
  leave: (el: Element) => void;
  /** How many pixels have to change at least, 10 by default. */
  least?: number;
  /**
   * The system palettes to try it in, only light by default. The dark one is for a state drawn with
   * a color of its own, not the text's.
   */
  palettes?: ("light" | "dark")[];
}

// In forced colors (Windows' contrast themes) the system repaints text and backgrounds and drops
// shadows, so a state that only those show is lost. Each has to show some other way there.
const STATES: Record<string, State> = {
  "the chosen day in a calendar": {
    palettes: ["light", "dark"],
    mount: calendar("2026-05-14"),
    enter: openThen(".sbk-datepicker__input"),
    selector: ".sbk-calendar__cell--selected",
    leave: (el) => {
      // Its rounder corners alone don't tell it apart.
      (el as HTMLElement).style.borderRadius = "4px";
      el.classList.remove("sbk-calendar__cell--selected");
    },
  },
  "today in a calendar": {
    palettes: ["light", "dark"],
    mount: () => calendar(),
    enter: openThen(".sbk-datepicker__input"),
    selector: ".sbk-calendar__cell--today",
    leave: (el) => el.classList.remove("sbk-calendar__cell--today"),
  },
  "today in a calendar, chosen": {
    palettes: ["light", "dark"],
    mount: () => calendar(today()),
    enter: openThen(".sbk-datepicker__input"),
    selector: ".sbk-calendar__cell--today.sbk-calendar__cell--selected",
    leave: (el) => el.classList.remove("sbk-calendar__cell--today"),
  },
  "keyboard focus on the chosen day": {
    palettes: ["light", "dark"],
    mount: () => calendar(today()),
    enter: async (page) => {
      await openThen(".sbk-datepicker__input")(page);
      await tabTo(page, ".sbk-calendar__cell--selected");
    },
    selector: ".sbk-calendar__cell--selected",
    leave: notFocused,
  },
  "the highlighted option of a select": {
    mount: select,
    // Past the chosen option, whose check changes color under the highlight.
    enter: openThen(".sbk-select__control", "ArrowDown", "ArrowDown"),
    selector: ".sbk-select__option[data-active]",
    leave: notHighlighted,
  },
  "the chosen option of a select": {
    palettes: ["light", "dark"],
    mount: select,
    enter: openThen(".sbk-select__control"),
    selector: ".sbk-select__option--selected",
    leave: notChosen,
  },
  "the first match while typing in a select": {
    mount: input({ type: "static_select", action_id: "s", options: OPTIONS }),
    enter: async (page) => {
      await page.click(".sbk-select__control");
      await page.keyboard.type("br");
    },
    selector: ".sbk-select__option[data-typed]",
    leave: notHighlighted,
  },
  "a chosen option of a multi-select": {
    palettes: ["light", "dark"],
    mount: input({
      type: "multi_static_select",
      action_id: "s",
      options: OPTIONS,
      initial_options: [OPTIONS[1]],
    }),
    enter: openThen(".sbk-select__control"),
    selector: ".sbk-select__option--selected",
    leave: notChosen,
  },
  "the highlighted time": {
    mount: time,
    enter: openThen(".sbk-timepicker__control", "ArrowDown"),
    selector: ".sbk-timepicker__option[data-active]",
    leave: notHighlighted,
  },
  "the chosen time": {
    mount: time,
    enter: openThen(".sbk-timepicker__control"),
    selector: ".sbk-timepicker__option--selected",
    leave: (el) => el.classList.remove("sbk-timepicker__option--selected"),
  },
  "the highlighted option of an overflow menu": {
    mount: actions({ type: "overflow", action_id: "o", options: OPTIONS }),
    enter: openThen(".sbk-overflow__button", "ArrowDown"),
    selector: ".sbk-overflow__option[data-active]",
    leave: notHighlighted,
  },
  "the highlighted item of a More actions menu": {
    mount: () => fixture("catalog/data-visualization/line-single-series"),
    enter: async (page) => {
      await page.hover(".sbk-hover-actions-host");
      await openThen(".sbk-hover-actions__button[aria-expanded]", "ArrowDown")(page);
    },
    selector: ".sbk-hover-actions__item[data-active]",
    leave: notHighlighted,
  },
  "the highlighted item of a sort menu": {
    mount: table,
    enter: openThen(SORT, "ArrowDown"),
    selector: ".sbk-data-table__sort-item[data-active]",
    leave: notHighlighted,
  },
  "the chosen item of a sort menu": {
    mount: table,
    enter: async (page) => {
      await openThen(SORT, "ArrowDown", "Enter")(page);
      await page.click(SORT);
    },
    selector: '.sbk-data-table__sort-item[aria-checked="true"]',
    leave: (el) => el.querySelector(".sbk-data-table__sort-check")!.remove(),
  },
  "a pressed formatting button": {
    mount: boldText,
    enter: openThen(".sbk-rich-text-input__editor"),
    selector: '.sbk-rich-text-input__tool[aria-pressed="true"]',
    leave: notPressed,
  },
  "a pressed Show formatting button": {
    mount: boldText,
    selector: '.sbk-rich-text-input__action[aria-pressed="true"]',
    leave: notPressed,
  },
  "a checked checkbox": {
    palettes: ["light", "dark"],
    mount: actions({
      type: "checkboxes",
      action_id: "c",
      options: OPTIONS,
      initial_options: [OPTIONS[0]],
    }),
    selector: ".sbk-checkboxes__option",
    leave: (el) => {
      el.querySelector("input")!.checked = false;
      el.querySelector(".sbk-checkboxes__mark")!.remove();
    },
  },
  "a chosen radio button": {
    mount: actions({
      type: "radio_buttons",
      action_id: "r",
      options: OPTIONS,
      initial_option: OPTIONS[0],
    }),
    selector: ".sbk-radio-buttons__option",
    leave: (el) => {
      el.querySelector("input")!.checked = false;
    },
  },
  "a chosen feedback button": {
    mount: () => fixture("catalog/agents/message-feedback"),
    enter: openThen(".sbk-feedback-buttons button"),
    selector: '.sbk-feedback-buttons [aria-checked="true"] svg',
    leave: (el) => {
      el.innerHTML = [...document.querySelectorAll(".sbk-feedback-buttons svg")].at(-1)!.innerHTML;
    },
  },
  "the open tab of a Home view": {
    mount: { view: { type: "home", blocks: [{ type: "section", text: plain("Body") }] } },
    selector: ".sbk-home__tab",
    leave: (el) => {
      // Another tab would have the same look without the line.
      (el as HTMLElement).style.boxShadow = "none";
      const sheet = document.createElement("style");
      sheet.textContent = ".sbk-home__tab::after { display: none !important }";
      document.head.append(sheet);
    },
  },
  "keyboard focus on a cut-off cell's expand button": {
    mount: () => fixture("extra/fidelity/data-table/long-content"),
    enter: (page) => tabTo(page, ".sbk-data-table__expand"),
    selector: ".sbk-data-table__expand",
    leave: (el) => {
      // Without focus the button only shows on hover.
      (el.closest(".sbk-data-table__expand-wrap") as HTMLElement).style.opacity = "1";
      (el as HTMLElement).blur();
    },
  },
  "focus in a data table's search field": {
    mount: table,
    enter: search,
    selector: ".sbk-data-table__filter",
    leave: notFocused,
    least: MORE_THAN_A_CARET,
  },
  "the searched term in a data table": {
    mount: table,
    enter: search,
    selector: ".sbk-data-table__match",
    leave: (el) => el.classList.remove("sbk-data-table__match"),
  },
  "focus in the field of a multi-select's dialog": {
    mount: {
      blocks: [
        {
          type: "section",
          text: plain("Pick some"),
          accessory: { type: "multi_static_select", action_id: "m", options: OPTIONS },
        },
      ],
    },
    enter: async (page) => {
      await page.click(".sbk-select__control");
      await page.click(".sbk-select-dialog__input");
    },
    selector: ".sbk-select-dialog__field",
    leave: notFocused,
    least: MORE_THAN_A_CARET,
  },
};

/** How many pixels in and around the element clearly change color when `leave` runs. */
async function pixelsOf(page: Page, selector: string, leave: State["leave"]): Promise<number> {
  const { PNG } = await import("pngjs");
  const el = await page.locator(selector).first().elementHandle();
  const box = (await el!.boundingBox())!;
  // Outlines around the element are 2px wide.
  const [x, y] = [Math.floor(box.x) - 3, Math.floor(box.y) - 3];
  const clip = { x, y, width: Math.ceil(box.width) + 6, height: Math.ceil(box.height) + 6 };
  const shot = async () => PNG.sync.read(await page.screenshot({ clip, animations: "disabled" }));
  const before = await shot();
  await el!.evaluate(leave);
  await settle(page);
  const after = await shot();
  let changed = 0;
  for (let i = 0; i < before.data.length; i += 4) {
    const apart = [0, 1, 2].map((c) => Math.abs(before.data[i + c]! - after.data[i + c]!));
    if (Math.max(...apart) > 60) changed++;
  }
  return changed;
}

inEachEngine((_engine, harness) => {
  describe("states in forced colors", () => {
    const cases = Object.entries(STATES).flatMap(([what, state]) =>
      (state.palettes ?? ["light"]).map((colorScheme) => [what, state, colorScheme] as const),
    );
    for (const [what, { mount, enter, selector, leave, least = 10 }, colorScheme] of cases) {
      it(`shows ${what} at the same size, with a ${colorScheme} palette`, async () => {
        const page = await harness.open(typeof mount === "function" ? await mount() : mount);
        await enter?.(page);
        await page.waitForSelector(selector);
        await page.locator(selector).first().scrollIntoViewIfNeeded();
        await settle(page);
        const box = () => page.locator(selector).first().boundingBox();
        const normal = await box();

        await page.emulateMedia({ forcedColors: "active", colorScheme });
        // Not every engine can emulate forced colors; where it can't, the media query never applies.
        if (!(await page.evaluate(() => matchMedia("(forced-colors: active)").matches))) return;
        await settle(page);
        expect(await box()).toEqual(normal);
        expect(await pixelsOf(page, selector, leave)).toBeGreaterThan(least);
      });
    }

    it("grays out a chart menu's disabled item and never highlights it", async () => {
      const page = await harness.open(
        await fixture("catalog/data-visualization/line-single-series"),
      );
      await page.emulateMedia({ forcedColors: "active", colorScheme: "light" });
      if (!(await page.evaluate(() => matchMedia("(forced-colors: active)").matches))) return;
      await page.hover(".sbk-hover-actions-host");
      await page.click(".sbk-hover-actions__button[aria-expanded]");
      const DISABLED = ".sbk-hover-actions__item--disabled";
      await page.waitForSelector(DISABLED);
      for (let i = 0; i < 6 && !(await page.$(`${DISABLED}[data-active]`)); i++) {
        await page.keyboard.press("ArrowDown");
        await settle(page);
      }
      await page.waitForSelector(`${DISABLED}[data-active]`);
      const color = (selector: string) => page.$eval(selector, (el) => getComputedStyle(el).color);
      expect(await color(DISABLED)).not.toBe(await color(".sbk-hover-actions__item"));
      expect(await pixelsOf(page, DISABLED, notHighlighted)).toBe(0);
    });
  });
});
