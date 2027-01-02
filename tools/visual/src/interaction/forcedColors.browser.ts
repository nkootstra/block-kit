// Interaction tests, run in every engine: see helpers.ts.
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Page } from "playwright";
import { type Harness, type Mount, settle, tabTo } from "./harness";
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
const chart = () => fixture("catalog/data-visualization/line-single-series");
/** A multi-select that opens a dialog. */
const pickSome: Mount = {
  blocks: [
    {
      type: "section",
      text: plain("Pick some"),
      accessory: { type: "multi_static_select", action_id: "m", options: OPTIONS },
    },
  ],
};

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
const moreActions = async (page: Page) => {
  await page.hover(".sbk-hover-actions-host");
  await page.click(".sbk-hover-actions__button[aria-expanded]");
};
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
const withoutBar = (el: Element) => ((el as HTMLElement).style.visibility = "hidden");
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
  /** Told apart from the page's background, which only an engine that repaints it takes along. */
  repainted?: boolean;
}

// In forced colors (Windows' contrast themes) the system repaints text and backgrounds and drops
// shadows, so a state that only those show is lost. Each has to show some other way there.
const STATES: Record<string, State> = {
  "the bar of an attachment without a color": {
    palettes: ["light", "dark"],
    mount: { attachments: [{ text: "Deploy finished" }] },
    selector: ".sbk-attachment__bar",
    leave: withoutBar,
    repainted: true,
  },
  "the bar of an attachment in the color of the page": {
    palettes: ["dark"],
    mount: { attachments: [{ color: "#000000", text: "Deploy finished" }] },
    selector: ".sbk-attachment__bar",
    leave: withoutBar,
    repainted: true,
  },
  "the chip Backspace removes next": {
    palettes: ["light", "dark"],
    mount: input({
      type: "multi_static_select",
      action_id: "m",
      options: OPTIONS,
      initial_options: OPTIONS.slice(0, 2),
    }),
    enter: openThen(".sbk-select__input", "Backspace"),
    selector: ".sbk-select__chip--marked",
    leave: (el) => el.classList.remove("sbk-select__chip--marked"),
  },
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
    leave: notChosen,
  },
  "the highlighted option of an overflow menu": {
    mount: actions({ type: "overflow", action_id: "o", options: OPTIONS }),
    enter: openThen(".sbk-overflow__button", "ArrowDown"),
    selector: ".sbk-overflow__option[data-active]",
    leave: notHighlighted,
  },
  "the highlighted item of a More actions menu": {
    mount: chart,
    enter: async (page) => {
      await moreActions(page);
      await press(page, "ArrowDown");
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
  "keyboard focus on the Clear of a data table's search field": {
    mount: table,
    enter: async (page) => {
      await search(page);
      await tabTo(page, ".sbk-data-table__filter-clear");
    },
    selector: ".sbk-data-table__filter-clear",
    leave: (el) => {
      // Keeps the underline it has with the focus, so only the outline goes.
      (el as HTMLElement).style.textDecoration = "underline";
      (el as HTMLElement).blur();
    },
  },
  "keyboard focus on a data table's view button": {
    mount: table,
    enter: (page) => tabTo(page, '[aria-label="View Data table"]'),
    selector: '[aria-label="View Data table"]',
    leave: notFocused,
  },
  "the searched term in a data table": {
    mount: table,
    enter: search,
    selector: ".sbk-data-table__match",
    leave: (el) => el.classList.remove("sbk-data-table__match"),
  },
  "focus in the field of a multi-select's dialog": {
    mount: pickSome,
    enter: async (page) => {
      await page.click(".sbk-select__control");
      await page.click(".sbk-select-dialog__input");
    },
    selector: ".sbk-select-dialog__field",
    leave: notFocused,
    least: MORE_THAN_A_CARET,
  },
};

const text = (elements: object[]): Mount => ({
  blocks: [{ type: "rich_text", elements: [{ type: "rich_text_section", elements }] }],
});
const button = (extra: object) =>
  actions({ type: "button", action_id: "b", text: plain("Open"), ...extra });

// Popups stand out from the page by their shadow alone. Each needs a line around it instead.
const POPUPS: Record<
  string,
  Pick<State, "mount" | "enter" | "selector"> & {
    /** Its border has its background's color until the system repaints both. */
    repainted?: boolean;
  }
> = {
  "a select's list": {
    mount: select,
    enter: openThen(".sbk-select__control"),
    selector: ".sbk-select__menu",
  },
  "a time list": {
    mount: time,
    enter: openThen(".sbk-timepicker__control"),
    selector: ".sbk-timepicker__menu",
  },
  "a calendar": {
    mount: calendar("2026-05-14"),
    enter: openThen(".sbk-datepicker__input"),
    selector: ".sbk-datepicker__popup",
  },
  "an overflow menu": {
    mount: actions({ type: "overflow", action_id: "o", options: OPTIONS }),
    enter: openThen(".sbk-overflow__button"),
    selector: ".sbk-overflow__menu",
  },
  "a More actions menu": {
    mount: chart,
    enter: moreActions,
    selector: ".sbk-hover-actions__menu",
  },
  "the More actions button": {
    mount: chart,
    enter: (page) => page.hover(".sbk-hover-actions-host"),
    selector: ".sbk-hover-actions",
  },
  "a chart's tooltip": {
    mount: chart,
    enter: (page) => page.hover(".sbk-hover-actions-host svg"),
    selector: ".sbk-chart-tooltip--open",
    repainted: true,
  },
  "a cut-off cell's full text": {
    mount: () => fixture("extra/fidelity/data-table/long-content"),
    enter: async (page) => {
      await tabTo(page, ".sbk-data-table__expand");
      await press(page, "Enter");
    },
    selector: ".sbk-data-table__cell-popover",
  },
  "a chart's table": {
    mount: chart,
    enter: async (page) => {
      await moreActions(page);
      await page.getByRole("menuitem", { name: "View as table" }).click();
    },
    selector: ".sbk-chart-table",
  },
  "a sort menu": {
    mount: table,
    enter: openThen(SORT),
    selector: ".sbk-data-table__sort-menu",
  },
  "a channel's hover card": {
    mount: text([{ type: "channel", channel_id: "C0123456789" }]),
    enter: (page) => page.hover(".sbk-mention--private"),
    selector: ".sbk-hover-card",
  },
  "a person's profile card": {
    mount: { ...text([{ type: "user", user_id: "U0123456789" }]), users: { U0123456789: "Ada" } },
    enter: openThen(".sbk-mention--user"),
    selector: ".sbk-profile-card",
  },
  "a confirm dialog": {
    mount: button({
      confirm: {
        title: plain("Sure?"),
        text: plain("Body"),
        confirm: plain("Yes"),
        deny: plain("No"),
      },
    }),
    enter: openThen(".sbk-button"),
    selector: ".sbk-confirm",
  },
  "a multi-select's dialog": {
    mount: pickSome,
    enter: openThen(".sbk-select__control"),
    selector: ".sbk-select-dialog",
  },
  "a modal": {
    mount: { ...button({}), opens: { type: "modal", title: plain("New entry"), blocks: [] } },
    enter: openThen(".sbk-button"),
    selector: ".sbk-modal-layer .sbk-modal",
  },
};

/** How much of the middle half of each side has a line within 2px of the element's edge, 0 to 1. */
async function linedSides(page: Page, selector: string) {
  const { PNG } = await import("pngjs");
  const el = page.locator(selector).first();
  const box = (await el.boundingBox())!;
  const fill = (await el.evaluate((e) => getComputedStyle(e).backgroundColor))
    .match(/[\d.]+/g)!
    .map(Number);
  const png = PNG.sync.read(await page.screenshot({ animations: "disabled" }));
  const line = (x: number, y: number) => {
    const i = (y * png.width + x) * 4;
    return [0, 1, 2].some((c) => Math.abs(png.data[i + c]! - fill[c]!) > 60);
  };
  const lined = (from: number, length: number, edge: number, at: typeof line) => {
    const start = Math.round(from + length / 4);
    const along = Array.from({ length: Math.floor(length / 2) }, (_, i) => start + i);
    const across = [-2, -1, 0, 1].map((d) => Math.round(edge) + d);
    return along.filter((a) => across.some((b) => at(a, b))).length / along.length;
  };
  const down: typeof line = (y, x) => line(x, y);
  return {
    top: lined(box.x, box.width, box.y, line),
    bottom: lined(box.x, box.width, box.y + box.height, line),
    left: lined(box.y, box.height, box.x, down),
    right: lined(box.y, box.height, box.x + box.width, down),
  };
}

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

/**
 * The page in its state with forced colors on, once the element is seen to keep its size. Undefined
 * in an engine that can't emulate forced colors, where the media query never applies.
 */
async function forced(
  harness: Pick<Harness, "open">,
  { mount, enter, selector }: Pick<State, "mount" | "enter" | "selector">,
  colorScheme: "light" | "dark",
): Promise<Page | undefined> {
  const page = await harness.open(typeof mount === "function" ? await mount() : mount);
  await enter?.(page);
  await page.waitForSelector(selector);
  await page.locator(selector).first().scrollIntoViewIfNeeded();
  await settle(page);
  const box = () => page.locator(selector).first().boundingBox();
  const normal = await box();

  await page.emulateMedia({ forcedColors: "active", colorScheme });
  if (!(await page.evaluate(() => matchMedia("(forced-colors: active)").matches))) return undefined;
  await settle(page);
  expect(await box()).toEqual(normal);
  return page;
}

inEachEngine((engine, harness) => {
  describe("states in forced colors", () => {
    const cases = Object.entries(STATES).flatMap(([what, state]) =>
      (state.palettes ?? ["light"]).map((colorScheme) => [what, state, colorScheme] as const),
    );
    // Playwright's WebKit matches the media query but repaints nothing.
    const repaints = engine !== "webkit";
    for (const [what, state, colorScheme] of cases) {
      const { mount, enter, selector, leave, least = 10 } = state;
      if (state.repainted && !repaints) continue;
      it(`shows ${what} at the same size, with a ${colorScheme} palette`, async () => {
        const page = await forced(harness, { mount, enter, selector }, colorScheme);
        if (page) expect(await pixelsOf(page, selector, leave)).toBeGreaterThan(least);
      });
    }
    for (const [what, popup] of Object.entries(POPUPS)) {
      if (popup.repainted && !repaints) continue;
      it(`draws a line around ${what} at the same size`, async () => {
        const page = await forced(harness, popup, "light");
        if (!page) return;
        const sides = await linedSides(page, popup.selector);
        expect(Object.entries(sides).filter(([, lined]) => lined < 0.9)).toEqual([]);
      });
    }

    it("keeps the color of an attachment's bar", async () => {
      const page = await harness.open({ attachments: [{ color: "danger", text: "5xx" }] });
      await page.emulateMedia({ forcedColors: "active" });
      const color = await page.$eval(
        ".sbk-attachment__bar",
        (el) => getComputedStyle(el).backgroundColor,
      );
      expect(color).toBe("rgb(224, 30, 90)");
    });

    it("grays out a chart menu's disabled item and never highlights it", async () => {
      const DISABLED = ".sbk-hover-actions__item--disabled";
      const enter = async (page: Page) => {
        await moreActions(page);
        await page.waitForSelector(DISABLED);
        for (let i = 0; i < 6 && !(await page.$(`${DISABLED}[data-active]`)); i++) {
          await press(page, "ArrowDown");
          await settle(page);
        }
      };
      const highlighted = `${DISABLED}[data-active]`;
      const page = await forced(harness, { mount: chart, enter, selector: highlighted }, "light");
      if (!page) return;
      const color = (selector: string) => page.$eval(selector, (el) => getComputedStyle(el).color);
      expect(await color(DISABLED)).not.toBe(await color(".sbk-hover-actions__item"));
      expect(await pixelsOf(page, DISABLED, notHighlighted)).toBe(0);
    });
  });
});
