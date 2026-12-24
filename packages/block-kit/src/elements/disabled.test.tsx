import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlockKitProvider } from "../context";
import type { Json } from "../types";
import { Element } from "./Element";
import { clickAsync, keyDownAsync } from "./test-utils";

afterEach(cleanup);

const text = (value: string) => ({ type: "plain_text", text: value });
const options = [
  { text: text("Planning"), value: "planning" },
  { text: text("Released"), value: "released" },
];
const reason = "Only the release owner can change this";

function renderElement(element: Json) {
  const onAction = vi.fn();
  render(
    <BlockKitProvider onAction={onAction}>
      <Element element={{ action_id: "a1", ...element }} blockId="b1" />
    </BlockKitProvider>,
  );
  return onAction;
}

/** What a screen reader reads after the control's name. */
const description = (control: HTMLElement) =>
  control
    .getAttribute("aria-describedby")
    ?.split(" ")
    .map((id) => document.getElementById(id)?.textContent)
    .join(" ");

// extra/actions/disabled
describe("a disabled element", () => {
  const controls = [
    ["button", { type: "button", text: text("Deploy") }, "button"],
    ["overflow menu", { type: "overflow", options }, "button"],
    ["static select", { type: "static_select", placeholder: text("Stage"), options }, "combobox"],
    [
      "static select without search",
      { type: "static_select", show_search_input: false, options },
      "combobox",
    ],
    ["external select", { type: "external_select" }, "combobox"],
    ["multi-select", { type: "multi_static_select", options }, "combobox"],
    ["time picker", { type: "timepicker" }, "combobox"],
    ["text input", { type: "plain_text_input" }, "textbox"],
    ["multiline input", { type: "plain_text_input", multiline: true }, "textbox"],
    ["number input", { type: "number_input" }, "spinbutton"],
    ["rich text input", { type: "rich_text_input" }, "textbox"],
    ["checkbox", { type: "checkboxes", options: options.slice(0, 1) }, "checkbox"],
    ["file input", { type: "file_input" }, "button"],
    ["workflow button", { type: "workflow_button", text: text("Run"), workflow: {} }, "button"],
    ["icon button", { type: "icon_button", icon: "trash", text: text("Delete") }, "button"],
  ] as const;

  it.each(controls)("is announced as disabled, with its reason: a %s", (_, element, role) => {
    renderElement({ ...element, disabled: true, disabled_reason: text(reason) });
    const control = screen.getByRole(role);
    expect(control.getAttribute("aria-disabled")).toBe("true");
    expect(description(control)).toBe(reason);
  });

  it.each(controls)("does nothing when pressed: a %s", async (_, element, role) => {
    const confirm = {
      title: text("Sure?"),
      text: text("Really?"),
      confirm: text("Y"),
      deny: text("N"),
    };
    const onAction = renderElement({ ...element, confirm, disabled: true });
    const control = screen.getByRole(role);
    await clickAsync(control);
    for (const key of ["Enter", " ", "ArrowDown", "r"]) await keyDownAsync(control, key);
    if ("value" in control) fireEvent.change(control, { target: { value: "rel" } });
    expect(onAction).not.toHaveBeenCalled();
    expect(screen.queryByText("Sure?")).toBeNull();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  // Slack disables these two natively, which takes them out of the tab order.
  it("disables a date field, its button and radio buttons", () => {
    renderElement({ type: "datepicker", disabled: true, disabled_reason: text(reason) });
    const field = screen.getByRole<HTMLInputElement>("textbox");
    expect(field.disabled).toBe(true);
    expect(description(field)).toBe(reason);
    expect(screen.getByRole<HTMLButtonElement>("button").disabled).toBe(true);
    cleanup();

    renderElement({
      type: "radio_buttons",
      options,
      disabled: true,
      disabled_reason: text(reason),
    });
    const group = screen.getByRole("radiogroup");
    expect(group.getAttribute("aria-disabled")).toBe("true");
    expect(description(group)).toBe(reason);
    const radios = screen.getAllByRole<HTMLInputElement>("radio");
    expect(radios.map((radio) => radio.disabled)).toEqual([true, true]);
  });

  it("disables both halves of a date-time picker, and both feedback buttons", () => {
    renderElement({ type: "datetimepicker", disabled: true });
    expect(screen.getByRole<HTMLInputElement>("textbox").disabled).toBe(true);
    expect(screen.getByRole("combobox").getAttribute("aria-disabled")).toBe("true");
    cleanup();

    const feedback = { type: "feedback_buttons", positive_button: { text: text("Good") } };
    renderElement({ ...feedback, negative_button: { text: text("Bad") }, disabled: true });
    const buttons = screen.getAllByRole("radio");
    expect(buttons.map((b) => b.getAttribute("aria-disabled"))).toEqual(["true", "true"]);
  });

  it("can't be typed in", () => {
    renderElement({ type: "plain_text_input", initial_value: "4.2", disabled: true });
    expect(screen.getByRole<HTMLInputElement>("textbox").readOnly).toBe(true);
    cleanup();
    renderElement({ type: "rich_text_input", disabled: true });
    expect(screen.getByRole("textbox").getAttribute("contenteditable")).toBe("false");
  });

  it("says that it isn't available without a reason, or with one of the wrong shape", () => {
    for (const disabled_reason of [undefined, "no", { type: "plain_text" }, text("")]) {
      renderElement({ type: "button", text: text("Deploy"), disabled: true, disabled_reason });
      expect(description(screen.getByRole("button"))).toBe("This action isn’t available");
      cleanup();
    }
  });

  // extra/actions/disabled@keys
  it.each([
    [text(reason), reason],
    [undefined, "This action isn’t available"],
  ])("shows its reason once the keyboard reaches it: %j", async (disabled_reason, shown) => {
    renderElement({ type: "button", text: text("Deploy"), disabled: true, disabled_reason });
    expect(screen.queryByRole("tooltip")).toBeNull();
    act(() => screen.getByRole("button").focus());
    expect(screen.getByRole("tooltip").textContent).toBe(shown);
  });

  // extra/modal/disabled-inputs@focus-checkbox-1
  it("shows a checkbox's reason on hover only", () => {
    renderElement({ type: "checkboxes", options, disabled: true });
    act(() => screen.getAllByRole("checkbox")[0]!.focus());
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  // extra/modal/disabled-more-inputs
  it("has no placeholder in a text field, and no way to remove a multi-select's options", () => {
    renderElement({ type: "email_text_input", placeholder: text("Email"), disabled: true });
    expect(screen.getByRole<HTMLInputElement>("textbox").placeholder).toBe("");
    cleanup();
    renderElement({
      type: "multi_static_select",
      options,
      initial_options: options,
      disabled: true,
    });
    expect(screen.getByText("Planning")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Remove/ })).toBeNull();
  });

  it("shows only its reason, not the tooltip it has when it works", async () => {
    for (const element of [
      { type: "icon_button", icon: "trash", text: text("Delete") },
      { type: "file_input" },
    ]) {
      renderElement({ ...element, disabled: true, disabled_reason: text(reason) });
      act(() => screen.getByRole("button").focus());
      expect(screen.getAllByRole("tooltip").map((tip) => tip.textContent)).toEqual([reason]);
      cleanup();
    }
  });

  // extra/actions/disabled@keys and extra/modal/disabled-inputs@press
  it("takes the focus away when a button or select is pressed, and gives it to a field", () => {
    const press = (control: HTMLElement) => fireEvent.mouseDown(control);
    for (const element of [
      { type: "button", text: text("Deploy") },
      { type: "static_select", options },
    ]) {
      renderElement({ ...element, disabled: true });
      const control = screen.getByRole(element.type === "button" ? "button" : "combobox");
      act(() => control.focus());
      expect(press(control)).toBe(false);
      expect(document.activeElement).toBe(document.body);
      cleanup();
    }
    renderElement({ type: "plain_text_input", disabled: true });
    expect(press(screen.getByRole("textbox"))).toBe(true);
    cleanup();
    renderElement({ type: "checkboxes", options, disabled: true });
    expect(press(screen.getAllByRole("checkbox")[0]!)).toBe(true);
  });

  it("leaves an element alone unless disabled is true", async () => {
    for (const disabled of [undefined, false, "true"]) {
      const onAction = renderElement({ type: "button", text: text("Deploy"), disabled });
      const button = screen.getByRole("button");
      expect(button.hasAttribute("aria-disabled")).toBe(false);
      await clickAsync(button);
      expect(onAction).toHaveBeenCalledTimes(1);
      cleanup();
    }
  });
});
