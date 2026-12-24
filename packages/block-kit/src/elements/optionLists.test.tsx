import type { AnyBlock } from "@slack/types";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { BlockKitProvider } from "../context";
import { Message } from "../Message";

afterEach(cleanup);

// What a screen reader hears of an open option list. Names, `aria-multiselectable` and positions
// are Slack's, from the `@open` references named at each case.

const text = (t: string) => ({ type: "plain_text", text: t });
const options = ["Low", "Medium", "High"].map((t) => ({ text: text(t), value: t }));

type Place = "actions" | "input" | "section";

function open(place: Place, element: Record<string, unknown>) {
  const el = { action_id: "a1", ...element };
  const block = {
    actions: { type: "actions", elements: [el] },
    input: { type: "input", label: text("Priority"), element: el },
    section: { type: "section", text: text("Priority"), accessory: el },
  }[place];
  render(
    <BlockKitProvider timeZone="UTC">
      <Message blocks={[block] as unknown as AnyBlock[]} />
    </BlockKitProvider>,
  );
  if (place === "section") fireEvent.click(screen.getByRole("button", { name: "Pick" }));
  const field = screen.getByRole("combobox");
  fireEvent.click(field);
  return field;
}

/** Each row's place in the list, as "position/size". */
const positions = () =>
  screen
    .getAllByRole("option")
    .map((o) => `${o.getAttribute("aria-posinset")}/${o.getAttribute("aria-setsize")}`);

describe("an open option list", () => {
  it.each<[string, Place, Record<string, unknown>, string]>([
    // contexts/static_select/actions@open
    ["a select", "actions", { type: "static_select", placeholder: text("Pick"), options }, "Pick"],
    // contexts/static_select/modal-input@open
    [
      "a select in an input block",
      "input",
      { type: "static_select", placeholder: text("Pick"), options },
      "Options",
    ],
    // contexts/multi_static_select/modal-input@open
    [
      "a multi-select in an input block",
      "input",
      { type: "multi_static_select", placeholder: text("Pick"), options },
      "Pick",
    ],
    // contexts/multi_static_select/accessory@open-focus-option-1
    [
      "a multi-select's dialog",
      "section",
      { type: "multi_static_select", placeholder: text("Pick"), options },
      "Pick",
    ],
    // contexts/timepicker/actions@open
    ["a time picker", "actions", { type: "timepicker", placeholder: text("Pick") }, "Pick"],
    // extra/fidelity/timepicker/empty@open
    ["a time picker without a placeholder", "actions", { type: "timepicker" }, "Time"],
    // contexts/timepicker/modal-input@open
    ["a time picker in an input block", "input", { type: "timepicker" }, "Options"],
    // Slack's isn't recorded; ours is named as its field is.
    ["a datetime picker", "actions", { type: "datetimepicker" }, "Date and time Time"],
    ["a datetime picker in an input block", "input", { type: "datetimepicker" }, "Priority Time"],
  ])("of %s has Slack's name", (_, place, element, name) => {
    open(place, element);
    expect(screen.getByRole("listbox", { name })).toBeTruthy();
  });

  it.each<[string, Place, Record<string, unknown>, string]>([
    ["a select", "actions", { type: "static_select", options }, "false"],
    ["a multi-select", "input", { type: "multi_static_select", options }, "true"],
    [
      "a multi-select's dialog",
      "section",
      { type: "multi_static_select", placeholder: text("Pick"), options },
      "true",
    ],
    ["a time picker", "actions", { type: "timepicker" }, "false"],
    ["a datetime picker", "actions", { type: "datetimepicker" }, "false"],
  ])("of %s says whether it takes more than one", (_, place, element, multi) => {
    open(place, element);
    expect(screen.getByRole("listbox").getAttribute("aria-multiselectable")).toBe(multi);
  });

  it("gives each option its place, and counts again as typing narrows the list", () => {
    const field = open("actions", { type: "static_select", options });
    expect(positions()).toEqual(["1/3", "2/3", "3/3"]);
    fireEvent.change(field, { target: { value: "me" } });
    expect(positions()).toEqual(["1/1"]);
  });

  // extra/fidelity/static-select/mixed@open
  it("counts on through option groups", () => {
    open("actions", {
      type: "static_select",
      option_groups: [
        { label: text("One"), options: options.slice(0, 2) },
        { label: text("Two"), options: options.slice(2) },
      ],
    });
    expect(positions()).toEqual(["1/3", "2/3", "3/3"]);
  });

  // contexts/external_select/actions@open
  it("counts the row that says there is nothing to pick as one of one", () => {
    const field = open("actions", { type: "static_select", options });
    fireEvent.change(field, { target: { value: "zzz" } });
    expect(positions()).toEqual(["1/1"]);
  });

  // catalog/input/timepicker@open
  it("counts Clear selection with the hours", () => {
    open("input", { type: "timepicker", initial_time: "13:00" });
    expect(positions()).toHaveLength(25);
    expect(positions()[0]).toBe("1/25");
    expect(positions().at(-1)).toBe("25/25");
  });
});
