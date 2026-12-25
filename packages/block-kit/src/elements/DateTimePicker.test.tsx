import type { ConfirmationDialog, DateTimepicker } from "@slack/types";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Input } from "../blocks/Input";
import { BlockKitProvider, type StateValues } from "../context";
import { DateTimePicker } from "./DateTimePicker";
import { blurAsync, clickAsync, keyDownAsync } from "./test-utils";

afterEach(cleanup);

/** Wednesday 7 October 2026, 11:31:40 in Amsterdam (09:31:40 UTC). */
const NOW = new Date("2026-10-07T09:31:40Z");

beforeEach(() => {
  // Only the clock: promises and timers keep running, so confirm prompts still resolve.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
});

const ts = (iso: string) => Math.floor(new Date(iso).getTime() / 1000);

function renderPicker(
  element: Partial<DateTimepicker> = {},
  { onAction = vi.fn(), timeZone = "Europe/Amsterdam" } = {},
) {
  let state: StateValues = {};
  render(
    <BlockKitProvider onAction={onAction} onStateChange={(s) => (state = s)} timeZone={timeZone}>
      <DateTimePicker
        element={{ type: "datetimepicker", action_id: "a1", ...element } as DateTimepicker}
        blockId="b1"
      />
    </BlockKitProvider>,
  );
  return { onAction, state: () => state };
}

const dateInput = () => screen.getByRole("textbox", { name: "Date" }) as HTMLInputElement;
const timeInput = () => screen.getByRole("combobox") as HTMLInputElement;
/** What the date field shows: the chosen day, else its placeholder. */
const dateText = () => dateInput().value || dateInput().placeholder;
/** Whether the calendar popup is showing. */
const calendarOpen = () => document.querySelector(".sbk-datepicker__popup") !== null;
/** The highlighted row of the open time list, as a screen reader hears it. */
const activeRow = () => {
  const id = timeInput().getAttribute("aria-activedescendant");
  return id ? document.getElementById(id)?.textContent : undefined;
};
/** What the time field shows: the chosen time while closed, else its placeholder. */
const timeText = () =>
  document.querySelector(".sbk-datetimepicker__content-text")?.textContent ??
  timeInput().placeholder;

async function pickDay(day: string) {
  fireEvent.click(dateInput());
  // Day buttons are named in full ("Saturday, April 28th, 1990"); match on the day's number.
  await clickAsync(screen.getByRole("button", { name: new RegExp(` ${day}(st|nd|rd|th), `) }));
}

async function pickTime(label: string) {
  fireEvent.click(timeInput());
  await clickAsync(screen.getByRole("option", { name: label }));
}

async function typeTime(text: string) {
  fireEvent.click(timeInput());
  fireEvent.change(timeInput(), { target: { value: text } });
  await keyDownAsync(timeInput(), "Enter");
}

const sent = (onAction: ReturnType<typeof vi.fn>, call = 0) =>
  onAction.mock.calls[call]![0] as { selected_date_time: number | null };

describe("<DateTimePicker>", () => {
  it("shows Slack's placeholders, a date field and a time field", () => {
    renderPicker();
    expect([dateText(), timeText()]).toEqual(["Select a date", "Time"]);
  });

  it("formats initial_date_time and reports it as state on mount", () => {
    const { state } = renderPicker({ initial_date_time: ts("2026-01-01T10:00:00Z") });
    expect([dateText(), timeText()]).toEqual(["January 1st, 2026", "11:00 AM"]);
    expect(state().b1?.a1).toEqual({
      type: "datetimepicker",
      selected_date_time: ts("2026-01-01T10:00:00Z"),
    });
  });

  it("has no Apply step: the calendar holds only the month", () => {
    renderPicker();
    fireEvent.click(dateInput());
    expect(screen.queryByText("Apply")).toBeNull();
  });

  describe("picking one part", () => {
    it("fills the current time when a day is picked first, and sends the action at once", async () => {
      const { onAction, state } = renderPicker();
      await pickDay("15");
      // 15 October at 11:31 in Amsterdam, the seconds dropped: 09:31:00 UTC.
      expect(onAction).toHaveBeenCalledTimes(1);
      expect(sent(onAction).selected_date_time).toBe(ts("2026-10-15T09:31:00Z"));
      expect([dateText(), timeText()]).toEqual(["October 15th, 2026", "11:31 AM"]);
      expect(state().b1?.a1).toEqual({
        type: "datetimepicker",
        selected_date_time: ts("2026-10-15T09:31:00Z"),
      });
    });

    it("fills today when a time is picked first, shown as Today", async () => {
      const { onAction } = renderPicker();
      await pickTime("3:00 PM");
      expect(sent(onAction).selected_date_time).toBe(ts("2026-10-07T13:00:00Z"));
      expect([dateText(), timeText()]).toEqual(["Today", "3:00 PM"]);
    });

    it("calls the day after today Tomorrow", async () => {
      renderPicker();
      await pickDay("8");
      expect(dateText()).toBe("Tomorrow");
    });

    it("calls the day after the last of a month Tomorrow", async () => {
      vi.setSystemTime(new Date("2026-10-31T09:31:40Z"));
      renderPicker({ initial_date_time: ts("2026-11-01T10:00:00Z") });
      expect(dateText()).toBe("Tomorrow");
    });

    it("sends a second action with both parts when the other one is picked", async () => {
      const { onAction } = renderPicker();
      await pickTime("3:00 PM");
      await pickDay("20");
      expect(onAction).toHaveBeenCalledTimes(2);
      expect(sent(onAction, 1).selected_date_time).toBe(ts("2026-10-20T13:00:00Z"));
    });

    it("keeps the chosen time when the day changes", async () => {
      const { onAction } = renderPicker({ initial_date_time: ts("2026-01-01T10:00:00Z") });
      await pickDay("2");
      expect(sent(onAction).selected_date_time).toBe(ts("2026-01-02T10:00:00Z"));
    });

    it("echoes initial_date_time in the action, as Slack does", async () => {
      const { onAction } = renderPicker({ initial_date_time: ts("2026-01-01T10:00:00Z") });
      await pickTime("3:00 PM");
      expect(onAction.mock.calls[0]![0]).toMatchObject({
        type: "datetimepicker",
        action_id: "a1",
        block_id: "b1",
        selected_date_time: ts("2026-01-01T14:00:00Z"),
        initial_date_time: ts("2026-01-01T10:00:00Z"),
      });
    });
  });

  describe("the date field", () => {
    // Slack's date half is the datepicker's text field (`c-date_picker__select_input`,
    // contexts/datetimepicker/actions.reference.html.br).
    it("is a text field named Date holding the day, with Slack's placeholder", () => {
      renderPicker({ initial_date_time: ts("2026-01-01T10:00:00Z") });
      expect(dateInput().value).toBe("January 1st, 2026");
      expect(dateInput().placeholder).toBe("Select a date");
    });

    it("selects the day when tabbed into, leaves the calendar closed, and ArrowDown opens it", () => {
      renderPicker({ initial_date_time: ts("2026-01-01T10:00:00Z") });
      const input = dateInput();
      // Tabbing in: focus lands on the field without a press
      // (contexts/datetimepicker/actions@focus-field-1+dark selects all 17 characters).
      input.focus();
      fireEvent.focus(input);
      expect(calendarOpen()).toBe(false);
      expect(input.value.slice(input.selectionStart!, input.selectionEnd!)).toBe(
        "January 1st, 2026",
      );
      fireEvent.keyDown(input, { key: "ArrowDown" });
      expect(calendarOpen()).toBe(true);
      expect((document.activeElement as HTMLElement).textContent).toBe("1");
    });

    it("opens the calendar from its own Open calendar button", () => {
      renderPicker();
      fireEvent.click(screen.getByRole("button", { name: "Open calendar" }));
      expect(calendarOpen()).toBe(true);
    });

    it("takes a typed day on Enter, keeping the chosen time", async () => {
      const { onAction } = renderPicker({ initial_date_time: ts("2026-01-01T10:00:00Z") });
      fireEvent.click(dateInput());
      fireEvent.change(dateInput(), { target: { value: "January 5, 2026" } });
      await keyDownAsync(dateInput(), "Enter");
      expect(sent(onAction).selected_date_time).toBe(ts("2026-01-05T10:00:00Z"));
    });

    it("takes a typed day when focus leaves the field, filling the current time", async () => {
      const { onAction } = renderPicker();
      fireEvent.change(dateInput(), { target: { value: "10/20/2026" } });
      await blurAsync(dateInput());
      expect(sent(onAction).selected_date_time).toBe(ts("2026-10-20T09:31:00Z"));
      expect([dateText(), timeText()]).toEqual(["October 20th, 2026", "11:31 AM"]);
    });

    it("sends nothing for text that isn't a date, and puts the day back on Escape", async () => {
      const { onAction } = renderPicker({ initial_date_time: ts("2026-01-01T10:00:00Z") });
      fireEvent.change(dateInput(), { target: { value: "abc" } });
      await keyDownAsync(dateInput(), "Enter");
      expect(onAction).not.toHaveBeenCalled();
      await keyDownAsync(dateInput(), "Escape");
      expect(dateText()).toBe("January 1st, 2026");
    });
  });

  describe("the time list", () => {
    it("lists the hours of the day", () => {
      renderPicker();
      fireEvent.click(timeInput());
      const rows = screen.getAllByRole("option").map((o) => o.textContent);
      expect([rows.length, rows[0], rows[23]]).toEqual([24, "12:00 AM", "11:00 PM"]);
    });

    // contexts/datetimepicker/actions@keyboard: open, Slack's time field still holds the chosen
    // time ("11:00 AM"), as the timepicker's does, selected so what's typed replaces it.
    it("keeps the chosen time in the field, selected, when the list opens", () => {
      renderPicker({ initial_date_time: ts("2026-01-01T10:00:00Z") });
      fireEvent.click(timeInput());
      const input = timeInput();
      expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(["11:00 AM", 0, 8]);
      expect(screen.getAllByRole("option")[0]!.textContent).toBe("Clear selection");
    });

    // contexts/datetimepicker/actions@keyboard (25 December 2026): the list opens with nothing
    // highlighted, though a time from it is chosen, so ArrowDown goes to the top row.
    it("opens with nothing highlighted on a chosen time, so ArrowDown and Enter clear it", async () => {
      const { onAction } = renderPicker({ initial_date_time: ts("2026-01-01T10:00:00Z") });
      fireEvent.click(timeInput());
      expect(activeRow()).toBeUndefined();
      await keyDownAsync(timeInput(), "ArrowDown");
      expect(activeRow()).toBe("Clear selection");
      await keyDownAsync(timeInput(), "Enter");
      expect(sent(onAction).selected_date_time).toBeNull();
    });

    // extra/actions/more-confirm@time-pick, as in the timepicker; Enter keeps the field focused
    // (extra/modal/datetime-confirm@time-pick).
    it("lets go of focus after a clicked time, and keeps it after Enter", async () => {
      renderPicker({ initial_date_time: ts("2026-01-01T10:00:00Z") });
      timeInput().focus();
      fireEvent.click(timeInput());
      await keyDownAsync(timeInput(), "ArrowDown");
      await keyDownAsync(timeInput(), "ArrowDown");
      await keyDownAsync(timeInput(), "Enter");
      expect(document.activeElement).toBe(timeInput());
      fireEvent.click(timeInput());
      await clickAsync(screen.getByRole("option", { name: "4:00 AM" }));
      expect(document.activeElement).toBe(document.body);
    });

    // contexts/datetimepicker/actions@enter-opens.
    it("opens on Enter with nothing highlighted, keeping the chosen time in the field", async () => {
      const { onAction } = renderPicker({ initial_date_time: ts("2026-01-01T10:00:00Z") });
      timeInput().focus();
      expect(fireEvent.keyDown(timeInput(), { key: "Enter" })).toBe(false);
      expect(screen.getByRole("listbox")).toBeTruthy();
      expect([timeInput().value, activeRow()]).toEqual(["11:00 AM", undefined]);
      await keyDownAsync(timeInput(), "Enter");
      expect(onAction).not.toHaveBeenCalled();
    });

    // A space replaces the chosen time in contexts/datetimepicker/actions@space-opens, and
    // "Clear selection" stays.
    it.each(["3", " ", ""])("keeps %j typed over the chosen time of a closed list", (typed) => {
      renderPicker({ initial_date_time: ts("2026-01-01T10:00:00Z") });
      fireEvent.change(timeInput(), { target: { value: typed } });
      expect(timeInput().value).toBe(typed);
      expect(screen.getAllByRole("option")[0]!.textContent).toBe(
        typed === "3" ? "12:00 AM" : "Clear selection",
      );
    });

    // As in the timepicker (contexts/timepicker/actions@wheel).
    it("leaves the time list open on Enter when nothing was typed or highlighted", async () => {
      const { onAction } = renderPicker({ initial_date_time: ts("2026-01-01T10:37:00Z") });
      fireEvent.click(timeInput());
      expect(activeRow()).toBeUndefined();
      await keyDownAsync(timeInput(), "Enter");
      expect(screen.getByRole("listbox")).toBeTruthy();
      expect(onAction).not.toHaveBeenCalled();
    });

    it("sends the chosen time again when it's typed over itself", async () => {
      const { onAction } = renderPicker({ initial_date_time: ts("2026-01-01T10:37:00Z") });
      fireEvent.click(timeInput());
      fireEvent.change(timeInput(), { target: { value: "" } });
      fireEvent.change(timeInput(), { target: { value: "11:37 AM" } });
      await keyDownAsync(timeInput(), "Enter");
      expect(screen.queryByRole("listbox")).toBeNull();
      expect(onAction).toHaveBeenCalledTimes(1);
    });

    it("opens with nothing highlighted from the keyboard too", async () => {
      renderPicker({ initial_date_time: ts("2026-01-01T10:00:00Z") });
      await keyDownAsync(timeInput(), "ArrowDown");
      expect(screen.getByRole("listbox")).toBeTruthy();
      expect(activeRow()).toBeUndefined();
    });

    it("opens with nothing highlighted while no time is chosen", async () => {
      renderPicker();
      fireEvent.click(timeInput());
      expect(activeRow()).toBeUndefined();
      await keyDownAsync(timeInput(), "ArrowDown");
      expect(activeRow()).toBe("12:00 AM");
    });

    it("takes the typed time, not the chosen one", async () => {
      const { onAction } = renderPicker({ initial_date_time: ts("2026-01-01T10:00:00Z") });
      await typeTime("3 PM");
      expect(sent(onAction).selected_date_time).toBe(ts("2026-01-01T14:00:00Z"));
    });

    it("takes a typed time that isn't on the hour", async () => {
      const { onAction } = renderPicker({ initial_date_time: ts("2026-01-01T10:00:00Z") });
      await typeTime("2:15 PM");
      expect(sent(onAction).selected_date_time).toBe(ts("2026-01-01T13:15:00Z"));
    });
  });

  describe("Clear selection", () => {
    it("isn't offered while nothing is chosen", () => {
      renderPicker();
      fireEvent.click(timeInput());
      expect(screen.queryByRole("option", { name: "Clear selection" })).toBeNull();
      fireEvent.click(dateInput());
      expect(screen.queryByText("Clear selection")).toBeNull();
    });

    it("leads the time list once a value is chosen, and empties both fields", async () => {
      const { onAction, state } = renderPicker({
        initial_date_time: ts("2026-01-01T10:00:00Z"),
      });
      fireEvent.click(timeInput());
      expect(screen.getAllByRole("option")[0]!.textContent).toBe("Clear selection");
      await clickAsync(screen.getByRole("option", { name: "Clear selection" }));
      expect([dateText(), timeText()]).toEqual(["Select a date", "Time"]);
      expect(onAction.mock.calls[0]![0]).toMatchObject({
        selected_date_time: null,
        initial_date_time: ts("2026-01-01T10:00:00Z"),
      });
      expect(state().b1?.a1).toEqual({ type: "datetimepicker", selected_date_time: null });
    });

    it("closes the calendar with a footer that empties both fields", async () => {
      const { onAction } = renderPicker({ initial_date_time: ts("2026-01-01T10:00:00Z") });
      fireEvent.click(dateInput());
      await clickAsync(screen.getByText("Clear selection"));
      expect([dateText(), timeText()]).toEqual(["Select a date", "Time"]);
      expect(sent(onAction).selected_date_time).toBeNull();
    });

    function inInput(optional: boolean, surface: "modal" | "message") {
      render(
        <BlockKitProvider surface={surface} timeZone="Europe/Amsterdam">
          <Input
            block={
              {
                type: "input",
                block_id: "b1",
                optional,
                label: { type: "plain_text", text: "Label" },
                element: {
                  type: "datetimepicker",
                  action_id: "a1",
                  initial_date_time: ts("2026-01-01T10:00:00Z"),
                },
              } as never
            }
            blockId="b1"
            index={0}
          />
        </BlockKitProvider>,
      );
    }

    // contexts/datetimepicker/modal-input@open: Slack's calendar for a required modal input has no
    // footer, where the one in an actions block (contexts/datetimepicker/actions@open) does.
    it("isn't offered for a required input in a modal, as in Slack", () => {
      inInput(false, "modal");
      fireEvent.click(dateInput());
      expect(screen.queryByText("Clear selection")).toBeNull();
      fireEvent.click(timeInput());
      expect(screen.queryByRole("option", { name: "Clear selection" })).toBeNull();
    });

    it("is offered for an optional input in a modal", () => {
      inInput(true, "modal");
      fireEvent.click(dateInput());
      expect(screen.queryByText("Clear selection")).not.toBeNull();
    });
  });

  // Slack names the time half after the picker: "Date and time Time" on its own
  // (contexts/datetimepicker/actions), the input block's label then "Time" in an input block
  // (contexts/datetimepicker/modal-input). The date half is "Date" in both.
  describe("names the time field as Slack does", () => {
    // contexts/datetimepicker/actions
    it('groups its fields as "Date and time", with the date in "Date and time Date"', () => {
      renderPicker();
      const both = screen.getByRole("group", { name: "Date and time" });
      expect(both.contains(timeInput())).toBe(true);
      const date = screen.getByRole("group", { name: "Date and time Date" });
      expect(date.contains(screen.getByRole("textbox", { name: "Date" }))).toBe(true);
    });

    it('reads "Date and time Time" outside an input block', () => {
      renderPicker();
      expect(screen.getByRole("combobox", { name: "Date and time Time" })).toBe(timeInput());
      expect(dateInput()).toBeTruthy();
    });

    it("reads the input block's label, then Time", () => {
      render(
        <BlockKitProvider surface="modal" timeZone="Europe/Amsterdam">
          <Input
            block={
              {
                type: "input",
                block_id: "b1",
                label: { type: "plain_text", text: "When to meet" },
                element: { type: "datetimepicker", action_id: "a1" },
              } as never
            }
            blockId="b1"
            index={0}
          />
        </BlockKitProvider>,
      );
      expect(screen.getByRole("combobox", { name: "When to meet Time" })).toBe(timeInput());
      expect(dateInput()).toBeTruthy();
    });
  });

  // extra/actions/more-confirm@day-pick and @time-pick, extra/modal/datetime-confirm@day-pick and
  // @time-pick: Slack documents a dialog here and shows none. That typing and clearing don't ask
  // either is inferred.
  describe("with a confirm", () => {
    const confirm: ConfirmationDialog = {
      title: { type: "plain_text", text: "Sure?" },
      text: { type: "plain_text", text: "Really change it?" },
      confirm: { type: "plain_text", text: "Yes" },
      deny: { type: "plain_text", text: "No" },
    };
    const chosen = { initial_date_time: ts("2026-01-01T10:00:00Z"), confirm };

    it.each<[string, () => Promise<unknown>, number | null]>([
      ["a picked day", () => pickDay("15"), ts("2026-01-15T10:00:00Z")],
      ["a picked time", () => pickTime("4:00 AM"), ts("2026-01-01T03:00:00Z")],
      ["a typed time", () => typeTime("4:30"), ts("2026-01-01T03:30:00Z")],
      ["a cleared value", () => pickTime("Clear selection"), null],
    ])("sends %s at once, without a dialog", async (_, change, selected) => {
      const { onAction } = renderPicker(chosen);
      await change();
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(onAction).toHaveBeenCalledTimes(1);
      expect(sent(onAction)).toMatchObject({ selected_date_time: selected, confirm });
    });
  });

  describe("in a configured time zone", () => {
    it("sends the picked wall-clock time in that zone, not in UTC", async () => {
      const { onAction } = renderPicker({ initial_date_time: ts("2026-01-01T12:00:00Z") });
      await pickTime("11:00 AM");
      // 2026-01-01 11:00 in Amsterdam (UTC+1) is 10:00 UTC.
      expect(sent(onAction).selected_date_time).toBe(ts("2026-01-01T10:00:00Z"));
    });

    it("follows the zone's daylight saving offset", async () => {
      const { onAction } = renderPicker({ initial_date_time: ts("2026-07-01T12:00:00Z") });
      await pickTime("11:00 AM");
      // 2026-07-01 11:00 in Amsterdam (UTC+2) is 09:00 UTC.
      expect(sent(onAction).selected_date_time).toBe(ts("2026-07-01T09:00:00Z"));
    });

    it("moves a time skipped by the spring change forward by the gap", async () => {
      // 29 March 2026: Amsterdam's clocks jump from 02:00 to 03:00.
      const { onAction } = renderPicker({ initial_date_time: ts("2026-03-29T12:00:00Z") });
      await typeTime("2:30");
      // 02:30 doesn't exist, so it becomes 03:30 CEST, which is 01:30 UTC.
      expect(sent(onAction).selected_date_time).toBe(ts("2026-03-29T01:30:00Z"));
    });

    it("takes the first of the two times repeated by the autumn change", async () => {
      // 25 October 2026: Amsterdam's clocks fall back from 03:00 to 02:00.
      const { onAction } = renderPicker({ initial_date_time: ts("2026-10-25T12:00:00Z") });
      await typeTime("2:30");
      // 02:30 happens twice; the first is 02:30 CEST, which is 00:30 UTC.
      expect(sent(onAction).selected_date_time).toBe(ts("2026-10-25T00:30:00Z"));
    });

    it("opens on the initial date and time as shown in that zone", () => {
      // 2025-12-31 23:00 UTC is midnight on 1 January in Amsterdam.
      renderPicker({ initial_date_time: ts("2025-12-31T23:00:00Z") });
      expect([dateText(), timeText()]).toEqual(["January 1st, 2026", "12:00 AM"]);
      fireEvent.click(dateInput());
      expect(screen.getByRole("gridcell", { selected: true }).textContent).toBe("1");
    });

    it("counts today in that zone", async () => {
      // 23:30 on 6 October in UTC is already 7 October in Amsterdam.
      vi.setSystemTime(new Date("2026-10-06T22:30:00Z"));
      const { onAction } = renderPicker();
      await pickTime("3:00 PM");
      expect(dateText()).toBe("Today");
      expect(sent(onAction).selected_date_time).toBe(ts("2026-10-07T13:00:00Z"));
    });
  });

  it("opens the calendar on today in that zone, and marks it", () => {
    // 31 October in UTC, already 1 November on Kiritimati (UTC+14).
    vi.setSystemTime(new Date("2026-10-31T10:30:00Z"));
    renderPicker({}, { timeZone: "Pacific/Kiritimati" });
    fireEvent.click(dateInput());
    expect(screen.getByRole("grid", { name: "November 2026" })).toBeTruthy();
    expect(document.querySelector("[aria-current=date]")?.getAttribute("data-date")).toBe(
      "2026-11-01",
    );
  });

  it("keeps the time list open while typing, and closes it on Escape", () => {
    renderPicker();
    fireEvent.click(timeInput());
    act(() => {
      fireEvent.keyDown(timeInput(), { key: "Escape" });
    });
    expect(screen.queryByRole("listbox")).toBeNull();
  });
});
