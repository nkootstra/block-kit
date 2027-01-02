import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { BlockKitProvider } from "../context";
import type { Json } from "../types";
import { Message } from "../Message";
import { Modal } from "../surfaces/Modal";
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

  // Slack shows the reason as soon as a link button's address, sooner than its other tooltips.
  it.each(controls)("shows its reason after 150ms under the pointer: a %s", (_, element, role) => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    renderElement({ ...element, disabled: true, disabled_reason: text(reason) });
    fireEvent.mouseEnter(screen.getByRole(role));
    act(() => vi.advanceTimersByTime(149));
    expect(screen.queryByRole("tooltip")).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByRole("tooltip").textContent).toBe(reason);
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

/** A modal with `element` in an input block, which `update` draws again with more fields. */
function renderInModal(element: Json) {
  const onSubmit = vi.fn();
  const draw = (more: object) => (
    <BlockKitProvider onSubmit={onSubmit}>
      <Modal
        view={
          {
            type: "modal",
            title: text("Release plan"),
            submit: text("Save"),
            blocks: [
              {
                type: "input",
                block_id: "b1",
                label: text("Field"),
                element: { action_id: "a1", ...element, ...more },
              },
            ],
          } as never
        }
      />
    </BlockKitProvider>
  );
  const { rerender } = render(draw({}));
  return {
    update: (more: object) => rerender(draw(more)),
    submitted: async () => {
      await clickAsync(screen.getByRole("button", { name: "Save" }));
      return onSubmit.mock.lastCall?.[0].view.state.values.b1.a1;
    },
  };
}

describe("an update that disables an element, or enables it again", () => {
  it("keeps the text typed into it, and submits that", async () => {
    const { update, submitted } = renderInModal({
      type: "plain_text_input",
      initial_value: "init",
    });
    const field = screen.getByRole<HTMLInputElement>("textbox");
    fireEvent.change(field, { target: { value: "typed" } });
    act(() => field.focus());

    update({ disabled: true });
    expect(screen.getByRole("textbox")).toBe(field);
    expect(field.value).toBe("typed");
    expect(field.readOnly).toBe(true);
    expect(await submitted()).toMatchObject({ value: "typed" });

    update({ disabled: false });
    expect(field.value).toBe("typed");
    expect(field.readOnly).toBe(false);
    expect(await submitted()).toMatchObject({ value: "typed" });
  });

  it.each([
    ["overflow menu", { type: "overflow", options }],
    ["selection dialog", { type: "multi_static_select", options }],
  ])("gives the focus in an open %s back to its button", async (_, element) => {
    const draw = (disabled: boolean) => (
      <BlockKitProvider>
        <Message
          blocks={
            [
              {
                type: "section",
                text: text("Release"),
                accessory: { action_id: "a1", ...element, disabled },
              },
            ] as never
          }
        />
      </BlockKitProvider>
    );
    const { rerender } = render(draw(false));
    const button = screen.getByRole("button");
    await clickAsync(button);
    const layer = document.querySelector(".sbk-popover, .sbk-select-dialog");
    expect(layer?.contains(document.activeElement)).toBe(true);
    rerender(draw(true));
    expect(document.activeElement).toBe(button);
  });

  it("keeps a ticked checkbox ticked", async () => {
    const { update, submitted } = renderInModal({ type: "checkboxes", options });
    await clickAsync(screen.getByRole("checkbox", { name: "Released" }));
    update({ disabled: true });
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Released" }).checked).toBe(true);
    expect(await submitted()).toMatchObject({ selected_options: [{ value: "released" }] });
    update({});
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "Released" }).checked).toBe(true);
  });

  it.each([
    ["button", { type: "button", text: text("Deploy") }],
    ["icon button", { type: "icon_button", icon: "trash", text: text("Delete") }],
    ["file input", { type: "file_input" }],
  ])("leaves the focus on a %s", (_, element) => {
    const draw = (disabled: boolean) => (
      <BlockKitProvider>
        <Element element={{ action_id: "a1", ...element, disabled }} blockId="b1" />
      </BlockKitProvider>
    );
    const { rerender } = render(draw(false));
    const button = screen.getByRole("button");
    act(() => button.focus());
    rerender(draw(true));
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(button);
    rerender(draw(false));
    expect(button.hasAttribute("aria-disabled")).toBe(false);
    expect(document.activeElement).toBe(button);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  // Button.tsx marks a pressed button aria-disabled for a second.
  it("leaves a button disabled when the second after its press ends", async () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    const draw = (disabled: boolean) => (
      <BlockKitProvider>
        <Element
          element={{ type: "button", action_id: "a1", text: text("Deploy"), disabled }}
          blockId="b1"
        />
      </BlockKitProvider>
    );
    const { rerender } = render(draw(false));
    const button = screen.getByRole("button");
    await clickAsync(button);
    rerender(draw(true));
    await act(async () => void vi.advanceTimersByTime(1000));
    expect(button.getAttribute("aria-disabled")).toBe("true");
    rerender(draw(false));
    expect(button.hasAttribute("aria-disabled")).toBe(false);
  });

  const confirm = {
    title: text("Sure?"),
    text: text("Really?"),
    confirm: text("Y"),
    deny: text("N"),
  };
  it.each([
    ["overflow menu", { type: "overflow", options }, "button", ".sbk-popover"],
    ["select", { type: "static_select", options }, "combobox", ".sbk-popover"],
    ["multi-select", { type: "multi_static_select", options }, "button", ".sbk-select-dialog"],
    ["time picker", { type: "timepicker" }, "combobox", ".sbk-popover"],
    ["date picker", { type: "datepicker" }, "textbox", ".sbk-popover"],
    ["date-time picker", { type: "datetimepicker" }, "textbox", ".sbk-popover"],
    ["button", { type: "button", text: text("Go"), confirm }, "button", ".sbk-confirm"],
  ])("closes what a %s has open", async (_, element, role, layer) => {
    const draw = (disabled: boolean) => (
      <BlockKitProvider>
        <Message
          blocks={
            [
              {
                type: "section",
                text: text("Release"),
                accessory: { action_id: "a1", ...element, disabled },
              },
            ] as never
          }
        />
      </BlockKitProvider>
    );
    const { rerender } = render(draw(false));
    await clickAsync(screen.getByRole(role));
    expect(document.querySelector(layer)).not.toBeNull();
    rerender(draw(true));
    expect(document.querySelector(layer)).toBeNull();
    rerender(draw(false));
    expect(document.querySelector(layer)).toBeNull();
  });

  it("closes the confirm dialog of an overflow menu, sends nothing and gives its button the focus", async () => {
    const onAction = vi.fn();
    const draw = (disabled: boolean) => (
      <BlockKitProvider onAction={onAction}>
        <Element
          element={{ type: "overflow", action_id: "a1", options, confirm, disabled }}
          blockId="b1"
        />
      </BlockKitProvider>
    );
    const { rerender } = render(draw(false));
    const button = screen.getByRole("button");
    await clickAsync(button);
    await clickAsync(screen.getAllByRole("menuitem")[0]!);
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    await act(async () => rerender(draw(true)));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(button);
    expect(onAction).not.toHaveBeenCalled();
  });
});

// Tab opens the list of one that works (catalog/input/multi-users-select@focus-field-1).
it.each(["static", "users", "external", "conversations", "channels"])(
  "a disabled multi_%s_select in an input block stays closed when Tab reaches it",
  (source) => {
    renderInModal({ type: `multi_${source}_select`, options, disabled: true });
    act(() => screen.getByRole("combobox").focus());
    expect(screen.getByRole("combobox").getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector(".sbk-popover")).toBeNull();
  },
);
