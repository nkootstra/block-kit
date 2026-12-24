import type { InputBlock } from "@slack/types";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlockKitProvider } from "../context";
import { Input } from "./Input";
import { cssRule } from "../cssRule";

afterEach(cleanup);

function block(extra: Record<string, unknown>): InputBlock {
  return {
    type: "input",
    label: { type: "plain_text", text: "Label" },
    element: { type: "plain_text_input", action_id: "a1" },
    ...extra,
  } as unknown as InputBlock;
}

const plain = (text: string) => ({ type: "plain_text", text });

function control(role: "textbox" | "button" | "combobox") {
  // The select trigger is the only button that opens a popup; the time picker types into a combobox.
  return role === "textbox"
    ? screen.getByRole("textbox")
    : role === "combobox"
      ? screen.getByRole("combobox")
      : screen.getByRole("button", { expanded: false });
}

describe("<Input> block", () => {
  it("renders the label and, when optional, an '(optional)' suffix on a modal surface", () => {
    render(
      <BlockKitProvider surface="modal">
        <Input block={block({ optional: true })} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    expect(screen.getByText("Label")).toBeTruthy();
    expect(screen.getByText("(optional)")).toBeTruthy();
  });

  // Block Kit Builder: Slack's field in an input block is labelled by the block's label
  // (catalog/input/* references), not by its action_id or placeholder.
  it.each([
    ["plain_text_input", "textbox"],
    ["email_text_input", "textbox"],
    ["url_text_input", "textbox"],
    ["number_input", "spinbutton"],
    ["rich_text_input", "textbox"],
    ["timepicker", "combobox"],
  ] as const)("names its %s by the block's label", (type, role) => {
    render(
      <BlockKitProvider surface="modal">
        <Input
          block={block({
            label: plain("Arrival"),
            element: {
              type,
              action_id: "a1",
              placeholder: plain("Type here"),
              is_decimal_allowed: false,
            },
          })}
          blockId="b1"
          index={0}
        />
      </BlockKitProvider>,
    );
    expect(screen.getByRole(role, { name: "Arrival" })).toBeTruthy();
  });

  it("names a multiline field by the block's label", () => {
    render(
      <BlockKitProvider surface="modal">
        <Input
          block={block({
            label: plain("Notes"),
            element: { type: "plain_text_input", action_id: "a1", multiline: true },
          })}
          blockId="b1"
          index={0}
        />
      </BlockKitProvider>,
    );
    expect(screen.getByRole("textbox", { name: "Notes" })).toBeTruthy();
  });

  describe("a required field", () => {
    const options = [{ text: plain("Mint"), value: "mint" }];
    function requiredIn(
      element: Record<string, unknown>,
      { optional, surface = "modal" }: { optional?: boolean; surface?: "modal" | "message" } = {},
    ) {
      const { container } = render(
        <BlockKitProvider surface={surface}>
          <Input
            block={block({ optional, element: { action_id: "a1", ...element } })}
            blockId="b1"
            index={0}
          />
        </BlockKitProvider>,
      );
      return [...container.querySelectorAll("[aria-required]")].map((el) => [
        el.getAttribute("role") ?? el.tagName.toLowerCase(),
        el.getAttribute("aria-required"),
      ]);
    }

    // contexts/*/modal-input, extra/modal/form (checkboxes).
    it.each([
      ["plain_text_input", {}, ["input"]],
      ["plain_text_input", { multiline: true }, ["textarea"]],
      ["email_text_input", {}, ["input"]],
      ["url_text_input", {}, ["input"]],
      ["number_input", { is_decimal_allowed: false }, ["input"]],
      ["static_select", { options }, ["combobox"]],
      ["users_select", {}, ["combobox"]],
      ["datepicker", {}, ["input"]],
      ["timepicker", {}, ["combobox"]],
      ["datetimepicker", {}, ["input", "combobox"]],
      ["checkboxes", { options }, ["input"]],
      // Slack marks each radio, where ARIA has no such state; a radio group does.
      ["radio_buttons", { options }, ["radiogroup"]],
    ])("says so on its %s %j", (type, extra, marked) => {
      expect(requiredIn({ type, ...extra })).toEqual(marked.map((name) => [name, "true"]));
    });

    // contexts/multi_static_select/modal-input
    it("says nothing on a multi-select, as in Slack", () => {
      expect(requiredIn({ type: "multi_static_select", options })).toEqual([]);
    });

    // extra/modal/optional-inputs; extra/input/text-inputs for the message.
    it("is not one that may stay empty: an optional block, or any in a message", () => {
      expect(requiredIn({ type: "plain_text_input" }, { optional: true })).toEqual([]);
      expect(requiredIn({ type: "plain_text_input" }, { surface: "message" })).toEqual([]);
    });
  });

  // Slack's label is the `legend` of these (contexts/{checkboxes,radio_buttons,file_input}/
  // modal-input), and names the group around a date's field (contexts/datepicker/modal-input).
  it.each([
    ["checkboxes", "group", "checkbox"],
    ["radio_buttons", "radiogroup", "radio"],
    ["file_input", "group", "button"],
    ["datepicker", "group", "textbox"],
  ])("names the group around its %s by the block's label", (type, group, inside) => {
    render(
      <BlockKitProvider surface="modal">
        <Input
          block={block({
            label: plain("Delivery"),
            element: { type, action_id: "a1", options: [{ text: plain("Mint"), value: "mint" }] },
          })}
          blockId="b1"
          index={0}
        />
      </BlockKitProvider>,
    );
    expect(
      within(screen.getByRole(group, { name: "Delivery" })).getAllByRole(inside)[0],
    ).toBeTruthy();
  });

  // contexts/datetimepicker/modal-input: the block's label, then the same with "Date".
  it("names the groups around its datetimepicker's fields by the block's label", () => {
    render(
      <BlockKitProvider surface="modal">
        <Input
          block={block({
            label: plain("Delivery"),
            element: { type: "datetimepicker", action_id: "a1" },
          })}
          blockId="b1"
          index={0}
        />
      </BlockKitProvider>,
    );
    const both = within(screen.getByRole("group", { name: "Delivery" }));
    expect(both.getByRole("combobox", { name: "Delivery Time" })).toBeTruthy();
    expect(
      within(both.getByRole("group", { name: "Delivery Date" })).getByRole("textbox"),
    ).toBeTruthy();
  });

  // contexts/*/modal-input: Slack's `label` points at these fields. The click itself is in
  // tools/visual/src/interaction/input.browser.ts, "input label".
  it.each([
    ["plain_text_input", "textbox", {}],
    ["plain_text_input", "textbox", { multiline: true }],
    ["email_text_input", "textbox", {}],
    ["url_text_input", "textbox", {}],
    ["number_input", "spinbutton", {}],
    ["static_select", "combobox", { options: [{ text: plain("Mint"), value: "mint" }] }],
    ["users_select", "combobox", {}],
    ["datepicker", "textbox", {}],
    ["timepicker", "combobox", {}],
  ])("ties the label to its %s", (type, role, extra) => {
    render(
      <BlockKitProvider surface="modal">
        <Input
          block={block({ label: plain("Arrival"), element: { type, action_id: "a1", ...extra } })}
          blockId="b1"
          index={0}
        />
      </BlockKitProvider>,
    );
    const label = screen.getByText("Arrival").closest("label");
    expect(label?.control).toBe(screen.getByRole(role));
  });

  it("has no label element where the label names a group or several fields", () => {
    render(
      <BlockKitProvider surface="modal">
        <Input
          block={block({
            label: plain("Arrival"),
            element: { type: "datetimepicker", action_id: "a1" },
          })}
          blockId="b1"
          index={0}
        />
      </BlockKitProvider>,
    );
    expect(screen.getByText("Arrival").closest("label")).toBeNull();
  });

  it("does not render '(optional)' when the block is required", () => {
    render(
      <BlockKitProvider surface="modal">
        <Input block={block({})} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    expect(screen.queryByText("(optional)")).toBeNull();
  });

  // Slack's Builder preview never shows "(optional)" on the message surface, even when the
  // block is marked optional (see extra/input/text-inputs fixture).
  it("does not render '(optional)' on the message surface, even when optional", () => {
    render(
      <BlockKitProvider surface="message">
        <Input block={block({ optional: true })} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    expect(screen.queryByText("(optional)")).toBeNull();
  });

  it("renders an explicit hint below the element", () => {
    render(
      <BlockKitProvider>
        <Input
          block={block({ hint: { type: "plain_text", text: "Some help text" } })}
          blockId="b1"
          index={0}
        />
      </BlockKitProvider>,
    );
    expect(screen.getByText("Some help text.")).toBeTruthy();
  });

  it("synthesizes \"Press 'enter' to submit\" when dispatch_action defaults to on_enter_pressed", () => {
    render(
      <BlockKitProvider>
        <Input block={block({ dispatch_action: true })} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    expect(screen.getByText("Press 'enter' to submit")).toBeTruthy();
  });

  it("does not synthesize a hint for on_character_entered-only dispatch", () => {
    render(
      <BlockKitProvider>
        <Input
          block={block({
            dispatch_action: true,
            element: {
              type: "plain_text_input",
              action_id: "a1",
              dispatch_action_config: { trigger_actions_on: ["on_character_entered"] },
            },
          })}
          blockId="b1"
          index={0}
        />
      </BlockKitProvider>,
    );
    expect(screen.queryByText("Press 'enter' to submit")).toBeNull();
  });

  it("ends the hint with a period and adds \"Press 'enter' to submit\" on the same line", () => {
    render(
      <BlockKitProvider>
        <Input
          block={block({
            dispatch_action: true,
            hint: { type: "plain_text", text: "Custom hint" },
          })}
          blockId="b1"
          index={0}
        />
      </BlockKitProvider>,
    );
    const hints = document.querySelectorAll(".sbk-input__hint");
    expect(hints.length).toBe(1);
    expect(hints[0]!.textContent?.replace(/\s+/g, " ").trim()).toBe(
      "Custom hint. Press 'enter' to submit",
    );
  });

  // extra/modal/typed-emoji
  it("ends the hint with a period without the enter hint too", () => {
    render(
      <BlockKitProvider>
        <Input
          block={block({ hint: { type: "plain_text", text: "Pick one of these" } })}
          blockId="b1"
          index={0}
        />
      </BlockKitProvider>,
    );
    expect(document.querySelector(".sbk-input__hint")?.textContent).toBe("Pick one of these.");
  });

  // extra/modal/hint-endings
  it.each([
    ["Really?", "Really?"],
    ["Done!", "Done!"],
    ["Wait...", "Wait..."],
    ["終わり。", "終わり。"],
    ["Wait…", "Wait…."],
    ["Pick one:", "Pick one:."],
    ["(like this)", "(like this)."],
    ["Ship it 🎉", "Ship it 🎉."],
    ["Ship it :tada:", "Ship it :tada:."],
  ])("shows the hint %s as %s", (text, shown) => {
    const hint = { type: "plain_text", text, emoji: false };
    render(
      <BlockKitProvider>
        <Input block={block({ hint })} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    expect(document.querySelector(".sbk-input__hint")?.textContent).toBe(shown);
  });

  // extra/modal/hint-endings-scripts
  it.each([
    ["هل هذا صحيح؟", "هل هذا صحيح؟."],
    ["これは正しいですか？", "これは正しいですか？."],
    ["終わりました！", "終わりました！."],
    ["Ends in a “closing quote”", "Ends in a “closing quote”."],
    ['Ends in "a question?"', 'Ends in "a question?".'],
    ["Ends in two spaces  ", "Ends in two spaces."],
    ["Ends in a period and two spaces.  ", "Ends in a period and two spaces."],
  ])("shows the hint '%s' as '%s'", (text, shown) => {
    const hint = { type: "plain_text", text, emoji: true };
    render(
      <BlockKitProvider>
        <Input block={block({ hint })} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    expect(document.querySelector(".sbk-input__hint")?.textContent).toBe(shown);
  });

  it("keeps a hint that already ends in a period as it is", () => {
    render(
      <BlockKitProvider>
        <Input
          block={block({ dispatch_action: true, hint: { type: "plain_text", text: "Done." } })}
          blockId="b1"
          index={0}
        />
      </BlockKitProvider>,
    );
    expect(document.querySelector(".sbk-input__hint")?.textContent).toContain("Done. ");
    expect(document.querySelector(".sbk-input__hint")?.textContent).not.toContain("Done..");
  });

  // extra/payloads/dispatch-inputs: Slack's number and URL inputs dispatch on Enter without the
  // hint; only a plain text input gets it (catalog/input/dispatches-actions).
  it.each(["number_input", "url_text_input", "email_text_input"])(
    "does not synthesize a hint for a dispatching %s",
    (type) => {
      render(
        <BlockKitProvider>
          <Input
            block={block({ dispatch_action: true, element: { type, action_id: "a1" } })}
            blockId="b1"
            index={0}
          />
        </BlockKitProvider>,
      );
      expect(screen.queryByText("Press 'enter' to submit")).toBeNull();
    },
  );

  it("does not synthesize a hint for multiline inputs", () => {
    render(
      <BlockKitProvider>
        <Input
          block={block({
            dispatch_action: true,
            element: { type: "plain_text_input", action_id: "a1", multiline: true },
          })}
          blockId="b1"
          index={0}
        />
      </BlockKitProvider>,
    );
    expect(screen.queryByText("Press 'enter' to submit")).toBeNull();
  });

  it("shows a validation error from context and marks the field as erroring", () => {
    render(
      <BlockKitProvider errors={{ b1: "This field is required" }}>
        <Input block={block({})} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    expect(screen.getByText("This field is required")).toBeTruthy();
  });

  describe("an invalid field", () => {
    const controls = [
      ["a text input", { type: "plain_text_input", action_id: "a1" }, "textbox"],
      ["a textarea", { type: "plain_text_input", action_id: "a1", multiline: true }, "textbox"],
      ["an email input", { type: "email_text_input", action_id: "a1" }, "textbox"],
      ["a date picker", { type: "datepicker", action_id: "a1" }, "textbox"],
      ["a rich text input", { type: "rich_text_input", action_id: "a1" }, "textbox"],
      [
        "a select",
        {
          type: "static_select",
          action_id: "a1",
          placeholder: plain("Pick one"),
          options: [{ text: plain("One"), value: "1" }],
        },
        "combobox",
      ],
      [
        "a multi-select",
        {
          type: "multi_static_select",
          action_id: "a1",
          placeholder: plain("Pick some"),
          options: [{ text: plain("One"), value: "1" }],
        },
        "combobox",
      ],
      ["a time picker", { type: "timepicker", action_id: "a1" }, "combobox"],
    ] as const;

    it.each(controls)("marks %s invalid and describes it with the error", (_, element, role) => {
      render(
        <BlockKitProvider errors={{ b1: "That won't work" }}>
          <Input block={block({ element })} blockId="b1" index={0} />
        </BlockKitProvider>,
      );
      const field = control(role);
      expect(field.getAttribute("aria-invalid")).toBe("true");
      const description = document.getElementById(field.getAttribute("aria-describedby") ?? "");
      expect(description?.textContent).toBe("That won't work");
    });

    it.each(controls)("leaves %s unmarked without an error", (_, element, role) => {
      render(
        <BlockKitProvider>
          <Input block={block({ element })} blockId="b1" index={0} />
        </BlockKitProvider>,
      );
      const field = control(role);
      expect(field.hasAttribute("aria-invalid")).toBe(false);
      expect(field.hasAttribute("aria-describedby")).toBe(false);
    });

    it("marks both fields of a datetime picker invalid and describes them with the error", () => {
      render(
        <BlockKitProvider errors={{ b1: "That won't work" }}>
          <Input
            block={block({ element: { type: "datetimepicker", action_id: "a1" } })}
            blockId="b1"
            index={0}
          />
        </BlockKitProvider>,
      );
      for (const field of [screen.getByRole("textbox"), screen.getByRole("combobox")]) {
        expect(field.getAttribute("aria-invalid")).toBe("true");
        const description = document.getElementById(field.getAttribute("aria-describedby") ?? "");
        expect(description?.textContent).toBe("That won't work");
      }
    });
  });

  describe("dispatch_action", () => {
    const checkboxes = {
      type: "checkboxes",
      action_id: "notify",
      options: [{ text: { type: "plain_text", text: "Email me" }, value: "email" }],
    };

    async function clickCheckbox(extra: Record<string, unknown>) {
      const onAction = vi.fn();
      render(
        <BlockKitProvider onAction={onAction}>
          <Input block={block({ element: checkboxes, ...extra })} blockId="prefs" index={0} />
        </BlockKitProvider>,
      );
      // Toggling awaits the (absent) confirm dialog before it reports the change.
      await act(async () => {
        fireEvent.click(screen.getByRole("checkbox", { name: "Email me" }));
      });
      return onAction;
    }

    it("sends no block_actions for its element by default, like Slack", async () => {
      expect(await clickCheckbox({})).not.toHaveBeenCalled();
    });

    it("sends block_actions for its element when dispatch_action is true", async () => {
      expect(await clickCheckbox({ dispatch_action: true })).toHaveBeenCalledWith(
        expect.objectContaining({ type: "checkboxes", action_id: "notify", block_id: "prefs" }),
        expect.anything(),
      );
    });
  });
});

describe("<Input> label styles", () => {
  it("sets the label on Slack's 22.5px lines", () => {
    expect(cssRule("blocks/Input.css", ".sbk-input__label")).toContain("font: 700 15px / 22.5px");
  });
});
