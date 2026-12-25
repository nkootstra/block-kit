import type { Datepicker } from "@slack/types";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlockKitProvider, type StateValues } from "../context";
import { Input } from "../blocks/Input";
import { cssRule } from "../cssRule";
import { DatePicker } from "./DatePicker";
import { DateTimePicker } from "./DateTimePicker";
import { blurAsync, clickAsync, keyDownAsync } from "./test-utils";

afterEach(cleanup);

/** Renders a datepicker set to 28 April 1990, opens its calendar and returns the field. */
function open(onAction = vi.fn()) {
  render(
    <BlockKitProvider onAction={onAction}>
      <DatePicker
        element={
          {
            type: "datepicker",
            action_id: "a1",
            initial_date: "1990-04-28",
          } as unknown as Datepicker
        }
        blockId="b1"
      />
    </BlockKitProvider>,
  );
  const input = screen.getByRole("textbox") as HTMLInputElement;
  fireEvent.mouseDown(input);
  fireEvent.click(input);
  // A press leaves focus in the field, as Slack's does; ArrowDown moves into the calendar.
  fireEvent.keyDown(input, { key: "ArrowDown" });
  return input;
}

const focusedDay = () => (document.activeElement as HTMLElement).textContent;

// Slack's selected day and the rule over Clear selection follow the theme: #1264a3 and
// rgba(94, 93, 96, 0.13) in light, #0a77a7 and rgba(121, 124, 129, 0.3) in dark
// (contexts/datetimepicker/actions@open and @open+dark).
describe("calendar colors", () => {
  it("fills the selected day with the theme's highlight", () => {
    expect(cssRule("elements/calendar/Calendar.css", ".sbk-calendar__cell--selected")).toContain(
      "background: var(--sbk-highlight);",
    );
  });

  it("draws the rule over Clear selection in the theme's faint outline", () => {
    expect(cssRule("elements/calendar/Calendar.css", ".sbk-calendar__footer")).toContain(
      "border-top: 1px solid var(--sbk-outline-ter);",
    );
  });
});

/** Whether the calendar popup is showing. */
const calendarOpen = () => document.querySelector(".sbk-datepicker__popup") !== null;
const monthLabel = () => document.querySelector(".sbk-calendar__label")?.textContent;

describe("<DatePicker> with a confirm dialog", () => {
  const confirm = {
    title: { type: "plain_text", text: "Move the release?" },
    text: { type: "plain_text", text: "Everyone sees the new date." },
    confirm: { type: "plain_text", text: "Yes" },
    deny: { type: "plain_text", text: "No" },
  };

  // extra/actions/date-confirm@day-asks
  it("closes the calendar as the dialog opens, and keeps the date when the reader says no", async () => {
    const onAction = vi.fn();
    const element = { type: "datepicker", action_id: "a1", initial_date: "2026-10-16", confirm };
    render(
      <BlockKitProvider onAction={onAction}>
        <DatePicker element={element as unknown as Datepicker} blockId="b1" />
      </BlockKitProvider>,
    );
    const input = screen.getByRole("textbox") as HTMLInputElement;
    fireEvent.click(input);
    await clickAsync(screen.getByRole("button", { name: "Saturday, October 17th, 2026" }));
    expect(calendarOpen()).toBe(false);
    expect(input.value).toBe("10/16/2026");

    await keyDownAsync(screen.getByRole("alertdialog"), "Escape");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(calendarOpen()).toBe(false);
    expect(input.value).toBe("10/16/2026");
    expect(onAction).not.toHaveBeenCalled();
  });

  // Inferred from the picked day.
  it.each([
    ["datepicker", "Enter", DatePicker, { initial_date: "2026-10-16" }],
    ["datepicker", "Tab", DatePicker, { initial_date: "2026-10-16" }],
    ["datetimepicker", "Enter", DateTimePicker, { initial_date_time: 1792152000 }],
    ["datetimepicker", "Tab", DateTimePicker, { initial_date_time: 1792152000 }],
  ])(
    "closes the calendar of a %s for a date typed and taken with %s",
    async (type, key, Picker, more) => {
      const onAction = vi.fn();
      const element = { type, action_id: "a1", ...more, confirm };
      render(
        <BlockKitProvider onAction={onAction}>
          <Picker element={element as never} blockId="b1" />
        </BlockKitProvider>,
      );
      const input = screen.getByRole<HTMLInputElement>("textbox");
      act(() => input.focus());
      fireEvent.click(input);
      fireEvent.change(input, { target: { value: "10/20/2026" } });
      expect(calendarOpen()).toBe(true);
      if (key === "Enter") await keyDownAsync(input, "Enter");
      else await blurAsync(input);
      const dialog = screen.getByRole("alertdialog");
      expect(calendarOpen()).toBe(false);

      await keyDownAsync(dialog, "Escape");
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(calendarOpen()).toBe(false);
      expect(onAction).not.toHaveBeenCalled();
    },
  );
});

describe("<DatePicker>", () => {
  // Slack centers the calendar glyph's 13px box in the 28px field, 7.5px down, and the glyph snaps
  // to the pixel grid from there; Chrome snaps our icon's `top` the same way, so a field at y 24.5
  // (an actions block) and one at y 47 (an input block) both match (catalog/actions/datepickers).
  it("starts the calendar icon 7.5px into the field, where Slack's glyph box starts", () => {
    const rule = cssRule("elements/DatePicker.css", ".sbk-datepicker__icon");
    expect(rule).toContain("top: 7.5px;");
    // Text size and no extra leading, so the character fills that box.
    expect(rule).toContain('font: 13px / 1 "sbk-calendar";');
  });

  // contexts/datepicker/actions and accessory
  it("is a group named Date outside an input block", () => {
    render(
      <BlockKitProvider>
        <DatePicker element={{ type: "datepicker", action_id: "a1" }} blockId="b1" />
      </BlockKitProvider>,
    );
    const group = screen.getByRole("group", { name: "Date" });
    expect(group.contains(screen.getByRole("textbox", { name: "Date" }))).toBe(true);
  });

  it("shows the placeholder when no date is selected", () => {
    render(
      <BlockKitProvider>
        <DatePicker
          element={{ type: "datepicker", action_id: "a1" } as unknown as Datepicker}
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(screen.getByPlaceholderText("Select a date")).toBeTruthy();
  });

  // Slack only accepts a real YYYY-MM-DD date; a malformed field is left out, as the renderer does
  // with any field of the wrong shape (guides/untrusted-input).
  it("leaves out an initial_date that isn't a real YYYY-MM-DD date", () => {
    for (const initial of ["1990-13-45", "1990-02-30", "tomorrow", "28/04/1990"]) {
      let state: StateValues = {};
      const { unmount } = render(
        <BlockKitProvider onStateChange={(s) => (state = s)}>
          <DatePicker
            element={
              {
                type: "datepicker",
                action_id: "a1",
                initial_date: initial,
              } as unknown as Datepicker
            }
            blockId="b1"
          />
        </BlockKitProvider>,
      );
      expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("");
      expect(screen.getByPlaceholderText("Select a date")).toBeTruthy();
      // As with no initial_date: no state until a date is picked.
      expect(state.b1?.a1).toBeUndefined();
      unmount();
    }
  });

  it("formats initial_date like Slack's closed control and reports it as state on mount", () => {
    let state: StateValues = {};
    render(
      <BlockKitProvider onStateChange={(s) => (state = s)}>
        <DatePicker
          element={
            {
              type: "datepicker",
              action_id: "a1",
              initial_date: "1990-04-28",
            } as unknown as Datepicker
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect((screen.getByPlaceholderText("Select a date") as HTMLInputElement).value).toBe(
      "04/28/1990",
    );
    expect(state.b1?.a1).toEqual({ type: "datepicker", selected_date: "1990-04-28" });
  });

  it("spells the date out inside an input block, as Slack does", () => {
    render(
      <Input
        block={
          {
            type: "input",
            label: { type: "plain_text", text: "Birthday" },
            element: { type: "datepicker", action_id: "a1", initial_date: "1990-04-28" },
          } as never
        }
        blockId="b1"
        index={0}
      />,
    );
    expect((screen.getByPlaceholderText("Select a date") as HTMLInputElement).value).toBe(
      "April 28th, 1990",
    );
  });

  it("opens the calendar popup on click and dispatches selected_date when a day is picked", async () => {
    const onAction = vi.fn();
    render(
      <BlockKitProvider onAction={onAction}>
        <DatePicker
          element={
            {
              type: "datepicker",
              action_id: "a1",
              initial_date: "2024-06-15",
            } as unknown as Datepicker
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    fireEvent.click(screen.getByPlaceholderText("Select a date"));
    // The calendar renders day-of-month buttons; pick a different day within the same month.
    await clickAsync(screen.getByText("20"));
    expect(onAction).toHaveBeenCalledTimes(1);
    const [action] = onAction.mock.calls[0]!;
    expect(action).toMatchObject({
      type: "datepicker",
      action_id: "a1",
      block_id: "b1",
      selected_date: "2024-06-20",
    });
  });

  /** A datepicker set to 15 June 2024 in an input block, its calendar open. */
  function inInput(
    optional: boolean,
    props: Omit<Parameters<typeof BlockKitProvider>[0], "children"> = {},
  ) {
    render(
      <BlockKitProvider {...props}>
        <Input
          block={
            {
              type: "input",
              block_id: "b1",
              optional,
              label: { type: "plain_text", text: "Due" },
              element: { type: "datepicker", action_id: "a1", initial_date: "2024-06-15" },
            } as never
          }
          blockId="b1"
          index={0}
        />
      </BlockKitProvider>,
    );
    const input = screen.getByPlaceholderText("Select a date") as HTMLInputElement;
    fireEvent.click(input);
    return input;
  }

  it("clears the selection of an optional input's datepicker from the calendar footer", async () => {
    const onAction = vi.fn();
    let state: StateValues = {};
    const input = inInput(true, { onAction, onStateChange: (s) => (state = s) });
    expect(screen.getByText("15").closest("[role=gridcell]")?.getAttribute("aria-selected")).toBe(
      "true",
    );
    await clickAsync(screen.getByText("Clear selection"));
    expect(state.b1?.a1).toEqual({ type: "datepicker", selected_date: null });
    expect(input.value).toBe("");
  });

  // In Block Kit Builder's references, a required input's datepicker on the message surface has the
  // footer too: Slack treats inputs there as optional (it shows no "(optional)" suffix either).
  // In a modal, only an optional input's does.
  it("offers Clear selection for a required input's datepicker on the message surface", () => {
    inInput(false);
    expect(screen.queryByText("Clear selection")).not.toBeNull();
  });

  it("offers no Clear selection for a required input's datepicker in a modal, as in Slack", () => {
    inInput(false, { surface: "modal" });
    expect(screen.queryByText("Clear selection")).toBeNull();
  });

  it("offers no Clear selection outside an input block, as in Slack", () => {
    open();
    expect(screen.queryByText("Clear selection")).toBeNull();
  });

  it("moves a year at a time with the year buttons", () => {
    open();
    fireEvent.click(screen.getByRole("button", { name: "Next year" }));
    expect(monthLabel()).toBe("April 1991");
    fireEvent.click(screen.getByRole("button", { name: "Previous year" }));
    fireEvent.click(screen.getByRole("button", { name: "Previous year" }));
    expect(monthLabel()).toBe("April 1989");
  });

  // contexts/datepicker/actions@open.
  describe("the header's buttons", () => {
    const toolbar = () => screen.getByRole("toolbar", { name: "Navigation" });
    const tabStops = () =>
      within(toolbar())
        .getAllByRole("button")
        .filter((b) => b.tabIndex === 0)
        .map((b) => b.getAttribute("aria-label"));
    const press = (key: string) => {
      fireEvent.keyDown(document.activeElement!, { key });
      return document.activeElement?.getAttribute("aria-label");
    };

    it("are one toolbar around the month, with one tab stop on Previous year", () => {
      open();
      expect(toolbar().getAttribute("aria-orientation")).toBe("horizontal");
      expect(toolbar().textContent).toBe("April 1990");
      expect(tabStops()).toEqual(["Previous year"]);
    });

    it("are reached with the left and right arrow keys, Home and End", () => {
      open();
      screen.getByRole("button", { name: "Previous year" }).focus();
      expect(press("ArrowRight")).toBe("Previous month");
      expect(press("ArrowRight")).toBe("Next month");
      expect(press("ArrowLeft")).toBe("Previous month");
      expect(press("End")).toBe("Next year");
      expect(press("ArrowRight")).toBe("Previous year");
      expect(press("ArrowLeft")).toBe("Next year");
      expect(press("Home")).toBe("Previous year");
    });

    it("keep the tab stop and the focus on the button that turned the calendar", () => {
      open();
      const next = screen.getByRole("button", { name: "Next month" });
      next.focus();
      fireEvent.click(next);
      expect(monthLabel()).toBe("May 1990");
      expect(tabStops()).toEqual(["Next month"]);
      expect(document.activeElement).toBe(next);
    });
  });

  it("heads the week with Slack's two-letter day names", () => {
    open();
    const names = [...document.querySelectorAll(".sbk-calendar__weekdays > *")].map(
      (d) => d.textContent,
    );
    expect(names).toEqual(["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"]);
  });

  it("closes the calendar on Escape", () => {
    render(
      <BlockKitProvider>
        <DatePicker
          element={{ type: "datepicker", action_id: "a1" } as unknown as Datepicker}
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    const input = screen.getByPlaceholderText("Select a date");
    fireEvent.click(input);
    expect(calendarOpen()).toBe(true);
    fireEvent.keyDown(input, { key: "Escape" });
    expect(calendarOpen()).toBe(false);
    expect(screen.queryByText("Previous month")).toBeNull();
  });

  // Our own arrows, tuned against Slack's pixels (the browser tests in tools/visual, "calendar
  // arrow drawings", probe their strokes and paint; the visual comparison checks them against
  // Slack's screenshots): each svg's box, then its one path with the stroke it draws with.
  it("draws the header's arrows as our own round-capped chevrons", () => {
    open();
    const drawing = (name: string) => {
      const svg = screen.getByRole("button", { name }).querySelector("svg")!;
      const paths = [...svg.querySelectorAll("path, circle, ellipse, rect, line, polygon")];
      return [
        `${svg.getAttribute("viewBox")} ${svg.getAttribute("width")}x${svg.getAttribute("height")} hidden=${svg.getAttribute("aria-hidden")}`,
        ...paths.map((p) =>
          ["d", "fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin"]
            .map((name) => `${name}=${p.getAttribute(name)}`)
            .join(" "),
        ),
      ];
    };
    const names = ["Previous year", "Previous month", "Next month", "Next year"];
    const stroke = (width: number) =>
      `fill=none stroke=currentColor stroke-width=${width} stroke-linecap=round stroke-linejoin=round`;
    const box = "0 0 20 20 20x20 hidden=true";
    expect(names.map(drawing)).toEqual([
      [box, `d=M10.28 2.42L2.84 10L10.28 17.58M16.48 2.42L9.04 10L16.48 17.58 ${stroke(1.54)}`],
      [box, `d=M13.74 2.38L6.12 10L13.74 17.62 ${stroke(1.51)}`],
      [box, `d=M6.26 2.38L13.88 10L6.26 17.62 ${stroke(1.51)}`],
      [box, `d=M9.72 2.42L17.16 10L9.72 17.58M3.52 2.42L10.96 10L3.52 17.58 ${stroke(1.54)}`],
    ]);
  });

  describe("keyboard", () => {
    it("selects the date when tabbed into, leaves the calendar closed, and ArrowDown opens it", () => {
      render(
        <BlockKitProvider>
          <DatePicker
            element={
              {
                type: "datepicker",
                action_id: "a1",
                initial_date: "1990-04-28",
              } as unknown as Datepicker
            }
            blockId="b1"
          />
        </BlockKitProvider>,
      );
      const input = screen.getByRole("textbox") as HTMLInputElement;
      // Tabbing in: focus lands on the field without a press.
      input.focus();
      fireEvent.focus(input);
      expect(calendarOpen()).toBe(false);
      expect(document.activeElement).toBe(input);
      expect(input.value.slice(input.selectionStart!, input.selectionEnd!)).toBe(input.value);
      fireEvent.keyDown(input, { key: "ArrowDown" });
      expect(calendarOpen()).toBe(true);
      expect(focusedDay()).toBe("28");
    });

    // Block Kit Builder: contexts/datepicker/actions@keyboard. After a press on the field, Slack's
    // calendar is open and focus stays on the field.
    it("keeps focus in the field when a press opens the calendar, as Slack does", () => {
      render(
        <BlockKitProvider>
          <DatePicker
            element={
              {
                type: "datepicker",
                action_id: "a1",
                initial_date: "1990-04-28",
              } as unknown as Datepicker
            }
            blockId="b1"
          />
        </BlockKitProvider>,
      );
      const input = screen.getByRole("textbox") as HTMLInputElement;
      input.focus();
      fireEvent.mouseDown(input);
      fireEvent.click(input);
      expect(calendarOpen()).toBe(true);
      expect(document.activeElement).toBe(input);
      fireEvent.keyDown(input, { key: "ArrowDown" });
      expect(focusedDay()).toBe("28");
    });

    it("makes the month grid a single tab stop on the focused day", () => {
      open();
      const tabbable = [...document.querySelectorAll(".sbk-calendar__grid button")].filter(
        (b) => (b as HTMLElement).tabIndex === 0,
      );
      expect(tabbable.map((b) => b.textContent)).toEqual(["28"]);
    });

    it("marks the focused day active, as Slack's calendar does without a hover", () => {
      open();
      const active = () =>
        [...document.querySelectorAll(".sbk-calendar__cell--active")].map((b) => b.textContent);
      expect(active()).toEqual(["28"]);
      fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
      expect(active()).toEqual(["29"]);
    });

    it("moves a day with ArrowLeft and ArrowRight", () => {
      open();
      fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
      expect(focusedDay()).toBe("29");
      fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
      fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
      expect(focusedDay()).toBe("27");
    });

    it("moves a week with ArrowUp and ArrowDown, into the next month when it has to", () => {
      open();
      fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
      expect(focusedDay()).toBe("21");
      fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
      fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
      expect([monthLabel(), focusedDay()]).toEqual(["May 1990", "5"]);
    });

    it("picks the focused day with Enter and returns focus to the field, closed", async () => {
      const onAction = vi.fn();
      const input = open(onAction);
      fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
      await clickAsync(document.activeElement!);
      expect(onAction).toHaveBeenCalledWith(
        expect.objectContaining({ selected_date: "1990-04-29" }),
        expect.anything(),
      );
      expect(document.activeElement).toBe(input);
      expect(calendarOpen()).toBe(false);
    });

    it("leaves the field unfocused after a day picked with a press, as Slack does", async () => {
      const onAction = vi.fn();
      const input = open(onAction);
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: /April 20th, 1990/ }), { detail: 1 });
      });
      expect(onAction).toHaveBeenCalledWith(
        expect.objectContaining({ selected_date: "1990-04-20" }),
        expect.anything(),
      );
      expect(document.activeElement).not.toBe(input);
      expect(calendarOpen()).toBe(false);
    });

    it("closes on Escape from the calendar and returns focus to the field", () => {
      const input = open();
      fireEvent.keyDown(document.activeElement!, { key: "Escape" });
      expect(calendarOpen()).toBe(false);
      expect(document.activeElement).toBe(input);
    });
  });

  describe("typing a date", () => {
    /** A datepicker set to 28 April 1990, focused with the calendar open, its text selected. */
    function typed(text: string, onAction = vi.fn()) {
      const input = open(onAction);
      input.focus();
      fireEvent.change(input, { target: { value: text } });
      return { input, onAction };
    }

    // Measured in Block Kit Builder: each of these, then Enter, sends the date and keeps the
    // calendar open.
    for (const [text, date] of [
      ["05/01/1990", "1990-05-01"],
      ["5/4/90", "1990-05-04"],
      ["1990-05-02", "1990-05-02"],
      ["May 3, 1990", "1990-05-03"],
      ["April 9th, 1990", "1990-04-09"],
    ] as const) {
      it(`takes "${text}" on Enter, keeping the calendar open`, async () => {
        const { input, onAction } = typed(text);
        await keyDownAsync(input, "Enter");
        expect(onAction).toHaveBeenCalledWith(
          expect.objectContaining({ selected_date: date, initial_date: "1990-04-28" }),
          expect.anything(),
        );
        expect(calendarOpen()).toBe(true);
      });
    }

    it("sends nothing for text that isn't a date, keeping the text and the calendar", async () => {
      const { input, onAction } = typed("abc");
      await keyDownAsync(input, "Enter");
      expect(onAction).not.toHaveBeenCalled();
      expect(input.value).toBe("abc");
      expect(calendarOpen()).toBe(true);
    });

    it("puts the chosen date back on Escape", async () => {
      const { input, onAction } = typed("abc");
      await keyDownAsync(input, "Escape");
      expect(input.value).toBe("04/28/1990");
      expect(calendarOpen()).toBe(false);
      expect(onAction).not.toHaveBeenCalled();
    });

    it("takes a typed date when focus leaves the field, as Slack does", async () => {
      const { input, onAction } = typed("5/6/1990");
      await blurAsync(input);
      expect(onAction).toHaveBeenCalledWith(
        expect.objectContaining({ selected_date: "1990-05-06" }),
        expect.anything(),
      );
      expect(input.value).toBe("05/06/1990");
    });
  });

  // contexts/datepicker/actions@open: Slack's calendar is a popover, not a dialog, holding a
  // read-only month grid named after the month, with a column header per weekday and each day a
  // gridcell around its button.
  describe("accessibility, as Slack's calendar", () => {
    it("draws the month as a grid in a popover, not a dialog", () => {
      open();
      expect(screen.queryByRole("dialog")).toBeNull();
      const grid = screen.getByRole("grid", { name: "April 1990" });
      expect(grid.getAttribute("aria-readonly")).toBe("true");
      const headers = screen.getAllByRole("columnheader").map((h) => h.getAttribute("aria-label"));
      expect(headers).toEqual([
        "Sunday",
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
      ]);
      // The weekday row and five weeks.
      expect(screen.getAllByRole("row")).toHaveLength(6);
    });

    it("marks the chosen day's gridcell selected and names each day in full", () => {
      open();
      const day = screen.getByRole("button", { name: "Saturday, April 28th, 1990" });
      const cell = day.closest("[role=gridcell]");
      expect(cell?.getAttribute("aria-selected")).toBe("true");
      expect(day.hasAttribute("aria-pressed")).toBe(false);
      const other = screen.getByRole("button", { name: "Sunday, April 1st, 1990" });
      expect(other.closest("[role=gridcell]")?.getAttribute("aria-selected")).toBe("false");
    });
  });

  describe("accessibility, as Slack's field", () => {
    it("labels the field Date, without aria-expanded or aria-haspopup", () => {
      const input = open();
      expect([
        input.getAttribute("aria-label"),
        input.hasAttribute("aria-expanded"),
        input.hasAttribute("aria-haspopup"),
        input.readOnly,
      ]).toEqual(["Date", false, false, false]);
    });

    it("opens the calendar from its own Open calendar button, on the selected day", () => {
      render(
        <BlockKitProvider>
          <DatePicker
            element={
              {
                type: "datepicker",
                action_id: "a1",
                initial_date: "1990-04-28",
              } as unknown as Datepicker
            }
            blockId="b1"
          />
        </BlockKitProvider>,
      );
      fireEvent.click(screen.getByRole("button", { name: "Open calendar" }));
      expect(calendarOpen()).toBe(true);
      expect(focusedDay()).toBe("28");
    });

    it("names each day in full, as Slack's day buttons do", () => {
      open();
      expect(document.activeElement?.getAttribute("aria-label")).toBe("Saturday, April 28th, 1990");
    });
  });
});

describe("the calendar of an empty datepicker", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it.each([
    ["America/New_York", "2026-02-01T02:00:00Z", "January 2026", "2026-01-31"],
    ["Asia/Tokyo", "2026-01-31T16:00:00Z", "February 2026", "2026-02-01"],
  ])(
    "opens on the viewer's own day in %s, where UTC is in another month",
    (zone, now, month, day) => {
      vi.stubEnv("TZ", zone);
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(now) });
      render(<DatePicker element={{ type: "datepicker", action_id: "due" }} blockId="b" />);
      fireEvent.click(screen.getByRole("textbox"));
      expect(screen.getByRole("grid", { name: month })).toBeTruthy();
      expect(document.querySelector("[aria-current=date]")?.getAttribute("data-date")).toBe(day);
    },
  );
});
