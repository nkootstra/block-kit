import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AnyBlock } from "@slack/types";
import { Blocks } from "../Blocks";
import { BlockKitProvider, type StateValues } from "../context";
import { TextInput, type TextInputElement } from "./TextInput";

afterEach(cleanup);

describe("<TextInput>", () => {
  it("defaults the placeholder to 'Write something' when none is specified", () => {
    render(
      <BlockKitProvider>
        <TextInput
          element={{ type: "plain_text_input", action_id: "a1" } as TextInputElement}
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(screen.getByPlaceholderText("Write something")).toBeTruthy();
  });

  // Block Kit Builder: `contexts/email_text_input/modal-input` and `extra/payloads/dispatch-email`
  // set no placeholder, and Slack's field reads "Enter an email address" in a modal and a message.
  it("defaults an email input's placeholder to 'Enter an email address'", () => {
    render(
      <BlockKitProvider>
        <TextInput
          element={{ type: "email_text_input", action_id: "a1" } as TextInputElement}
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(screen.getByPlaceholderText("Enter an email address")).toBeTruthy();
  });

  it("uses the configured placeholder when one is specified", () => {
    render(
      <BlockKitProvider>
        <TextInput
          element={
            {
              type: "plain_text_input",
              action_id: "a1",
              placeholder: { type: "plain_text", text: "Type here" },
            } as TextInputElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(screen.getByPlaceholderText("Type here")).toBeTruthy();
  });

  it("reports state.values on every change, in Slack's {type, value} shape", () => {
    let state: StateValues = {};
    render(
      <BlockKitProvider onStateChange={(s) => (state = s)}>
        <TextInput
          element={{ type: "plain_text_input", action_id: "a1" } as TextInputElement}
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    fireEvent.change(screen.getByPlaceholderText("Write something"), {
      target: { value: "hello" },
    });
    expect(state.b1?.a1).toEqual({ type: "plain_text_input", value: "hello" });
  });

  it("dispatches on Enter when dispatch_action is set with the default on_enter_pressed trigger", () => {
    const onAction = vi.fn();
    render(
      <BlockKitProvider onAction={onAction}>
        <TextInput
          element={
            {
              type: "plain_text_input",
              action_id: "a1",
              __dispatchAction: true,
            } as TextInputElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    const input = screen.getByPlaceholderText("Write something");
    fireEvent.change(input, { target: { value: "abc" } });
    expect(onAction).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "plain_text_input",
        action_id: "a1",
        block_id: "b1",
        value: "abc",
      }),
      expect.anything(),
    );
  });

  /** A plain text input that dispatches on the given triggers, and its field. */
  function dispatching(
    onAction: NonNullable<Parameters<typeof BlockKitProvider>[0]["onAction"]>,
    triggers: ("on_enter_pressed" | "on_character_entered")[],
  ) {
    render(
      <BlockKitProvider onAction={onAction}>
        <TextInput
          element={
            {
              type: "plain_text_input",
              action_id: "a1",
              __dispatchAction: true,
              dispatch_action_config: { trigger_actions_on: triggers },
            } as TextInputElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    return screen.getByPlaceholderText("Write something");
  }

  // Block Kit Builder sent one action with the full value after "hi" was typed: Slack coalesces
  // keystrokes rather than sending one per character.
  it("dispatches once with the full value after typing pauses, for on_character_entered", async () => {
    vi.useFakeTimers();
    try {
      const onAction = vi.fn();
      const field = dispatching(onAction, ["on_character_entered"]);
      fireEvent.change(field, { target: { value: "h" } });
      fireEvent.change(field, { target: { value: "hi" } });
      expect(onAction).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(300);
      expect(onAction).toHaveBeenCalledTimes(1);
      expect(onAction.mock.calls[0]![0]).toMatchObject({ value: "hi" });
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends nothing for an input that is gone before typing paused", async () => {
    vi.useFakeTimers();
    try {
      const onAction = vi.fn();
      const tree = (blocks: unknown[]) => (
        <BlockKitProvider onAction={onAction}>
          <Blocks blocks={blocks as AnyBlock[]} />
        </BlockKitProvider>
      );
      const { rerender } = render(
        tree([
          {
            type: "input",
            label: { type: "plain_text", text: "Name" },
            dispatch_action: true,
            element: {
              type: "plain_text_input",
              action_id: "a1",
              dispatch_action_config: { trigger_actions_on: ["on_character_entered"] },
            },
          },
        ]),
      );
      fireEvent.change(screen.getByRole("textbox"), { target: { value: "hi" } });
      rerender(tree([]));
      await vi.advanceTimersByTimeAsync(1000);
      expect(onAction).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends Enter's action at once and drops the pending character one", async () => {
    vi.useFakeTimers();
    try {
      const onAction = vi.fn();
      const field = dispatching(onAction, ["on_character_entered", "on_enter_pressed"]);
      fireEvent.change(field, { target: { value: "hi" } });
      fireEvent.keyDown(field, { key: "Enter" });
      await vi.advanceTimersByTimeAsync(0);
      expect(onAction).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(300);
      expect(onAction).toHaveBeenCalledTimes(1);
      expect(onAction.mock.calls[0]![0]).toMatchObject({ value: "hi" });
    } finally {
      vi.useRealTimers();
    }
  });

  // Slack's docs give number, email and URL inputs the same dispatch_action_config as plain text.
  for (const type of ["number_input", "email_text_input", "url_text_input"] as const) {
    it(`dispatches on Enter from a ${type}`, async () => {
      const onAction = vi.fn();
      render(
        <BlockKitProvider onAction={onAction}>
          <TextInput
            element={{ type, action_id: "a1", __dispatchAction: true } as TextInputElement}
            blockId="b1"
          />
        </BlockKitProvider>,
      );
      const field = screen.getByRole(type === "number_input" ? "spinbutton" : "textbox");
      fireEvent.change(field, { target: { value: type === "number_input" ? "42" : "x@y.z" } });
      fireEvent.keyDown(field, { key: "Enter" });
      await Promise.resolve();
      expect(onAction).toHaveBeenCalledTimes(1);
    });
  }

  /** A field with text that is no number, which only a browser makes: its value is empty. */
  function holdText(field: HTMLElement) {
    Object.defineProperty(field, "validity", { value: { badInput: true } });
    fireEvent.change(field, { target: { value: "" } });
  }

  it.each([
    ["text that is no number", false, holdText],
    [
      "a decimal where only whole numbers are allowed",
      false,
      (field: HTMLElement) => fireEvent.change(field, { target: { value: "12.5" } }),
    ],
  ])("sends no number_input action for %s", (_what, decimal, fill) => {
    vi.useFakeTimers();
    try {
      const onAction = vi.fn();
      render(
        <BlockKitProvider onAction={onAction}>
          <TextInput
            element={
              {
                type: "number_input",
                action_id: "a1",
                is_decimal_allowed: decimal,
                __dispatchAction: true,
                dispatch_action_config: {
                  trigger_actions_on: ["on_enter_pressed", "on_character_entered"],
                },
              } as TextInputElement
            }
            blockId="b1"
          />
        </BlockKitProvider>,
      );
      const field = screen.getByRole("spinbutton");
      fireEvent.change(field, { target: { value: "12" } });
      fill(field);
      vi.advanceTimersByTime(1000);
      fireEvent.keyDown(field, { key: "Enter" });
      expect(onAction.mock.calls.filter(([action]) => action.value !== "12")).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports the number a number_input shows, for the modal to check", () => {
    let state: StateValues = {};
    render(
      <BlockKitProvider onStateChange={(s) => (state = s)}>
        <TextInput
          element={
            { type: "number_input", action_id: "a1", is_decimal_allowed: false } as TextInputElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "12.5" } });
    expect(state.b1?.a1).toEqual({ type: "number_input", value: "12.5" });
  });

  it.each([
    ["5.", ""],
    ["+5", ""],
    [" 7 ", ""],
    ["0x10", ""],
    ["1,5", ""],
    ["1e999", ""],
    ["-1.50", "-1.50"],
    [7, "7"],
    [0, "0"],
  ])("shows and reports the same for a number_input's initial_value %j", (initial_value, value) => {
    let state: StateValues = {};
    render(
      <BlockKitProvider onStateChange={(s) => (state = s)}>
        <TextInput
          element={
            {
              type: "number_input",
              action_id: "a1",
              is_decimal_allowed: true,
              initial_value,
            } as never
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(screen.getByRole<HTMLInputElement>("spinbutton").value).toBe(value);
    expect(state.b1?.a1).toEqual({ type: "number_input", value });
  });

  it("sends no empty action while a number_input shows a lone minus", () => {
    vi.useFakeTimers();
    try {
      const onAction = vi.fn();
      render(
        <BlockKitProvider onAction={onAction}>
          <TextInput
            element={
              {
                type: "number_input",
                action_id: "a1",
                __dispatchAction: true,
                dispatch_action_config: { trigger_actions_on: ["on_character_entered"] },
              } as TextInputElement
            }
            blockId="b1"
          />
        </BlockKitProvider>,
      );
      const field = screen.getByRole("spinbutton");
      const show = (value: string, badInput: boolean) => {
        Object.defineProperty(field, "validity", { value: { badInput }, configurable: true });
        fireEvent.input(field, { target: { value } });
      };
      const sent = () => onAction.mock.calls.map(([action]) => action.value);
      show("5", false);
      vi.advanceTimersByTime(1000);
      show("", false);
      show("", true);
      vi.advanceTimersByTime(1000);
      expect(sent()).toEqual(["5"]);
      show("", false);
      vi.advanceTimersByTime(1000);
      expect(sent()).toEqual(["5", ""]);
    } finally {
      vi.useRealTimers();
    }
  });

  // contexts/number_input/modal-input, extra/input/text-inputs. What its keys do needs a browser: tools/visual/src/interaction/input.browser.ts, "number input".
  it("is a number field between min_value and max_value", () => {
    render(
      <TextInput
        element={{ type: "number_input", action_id: "a1", min_value: "1", max_value: "99" }}
        blockId="b1"
      />,
    );
    const input = screen.getByRole("spinbutton") as HTMLInputElement;
    expect([input.type, input.min, input.max]).toEqual(["number", "1", "99"]);
  });

  it("takes a decimal as valid where they are allowed, so a form around it can submit", () => {
    render(
      <form>
        <TextInput
          element={{
            type: "number_input",
            action_id: "a1",
            is_decimal_allowed: true,
            initial_value: "2.75",
          }}
          blockId="b1"
        />
      </form>,
    );
    expect((screen.getByRole("spinbutton") as HTMLInputElement).checkValidity()).toBe(true);
  });

  it("renders a textarea for multiline plain_text_input", () => {
    render(
      <BlockKitProvider>
        <TextInput
          element={
            { type: "plain_text_input", action_id: "a1", multiline: true } as TextInputElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(screen.getByRole("textbox").tagName).toBe("TEXTAREA");
  });

  it("renders a leading icon for email_text_input and url_text_input", () => {
    const { container: emailContainer } = render(
      <BlockKitProvider>
        <TextInput
          element={{ type: "email_text_input", action_id: "a1" } as TextInputElement}
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(emailContainer.querySelector(".sbk-text-input__icon")).toBeTruthy();
    cleanup();
    const { container: urlContainer } = render(
      <BlockKitProvider>
        <TextInput
          element={{ type: "url_text_input", action_id: "a1" } as TextInputElement}
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(urlContainer.querySelector(".sbk-text-input__icon")).toBeTruthy();
  });

  it("draws the email and URL icons in Slack's secondary content colour", () => {
    const css = readFileSync(join(__dirname, "TextInput.css"), "utf8");
    const icon = /\.sbk-text-input__icon\s*\{([^}]*)\}/.exec(css)?.[1];
    expect(icon).toContain("color: var(--sbk-content-sec)");
  });

  it("reports the initial_value on mount", () => {
    let state: StateValues = {};
    render(
      <BlockKitProvider onStateChange={(s) => (state = s)}>
        <TextInput
          element={
            { type: "plain_text_input", action_id: "a1", initial_value: "hi" } as TextInputElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(state.b1?.a1).toEqual({ type: "plain_text_input", value: "hi" });
  });

  describe("length limits", () => {
    /** A text input with these limits, dispatching on Enter like an `input` block with `dispatch_action`. */
    function limited(limits: Partial<TextInputElement>, onAction = vi.fn()) {
      render(
        <BlockKitProvider onAction={onAction}>
          <TextInput
            element={
              {
                type: "plain_text_input",
                action_id: "a1",
                __dispatchAction: true,
                ...limits,
              } as TextInputElement
            }
            blockId="b1"
          />
        </BlockKitProvider>,
      );
      return screen.getByPlaceholderText("Write something") as HTMLInputElement;
    }
    const counter = () => document.querySelector(".sbk-text-input__count")?.textContent ?? null;

    it("lets typing run past max_length instead of cutting it off, as Slack does", () => {
      const input = limited({ max_length: 3 });
      expect(input.hasAttribute("maxlength")).toBe(false);
      fireEvent.change(input, { target: { value: "abcde" } });
      expect(input.value).toBe("abcde");
    });

    it("shows no counter until something is typed", () => {
      limited({ max_length: 10 });
      expect(counter()).toBeNull();
    });

    it("shows no count for an untouched initial_value, but keeps the room and the description", () => {
      const input = limited({ max_length: 10, initial_value: "abcd" });
      expect(counter()).toBeNull();
      expect(screen.queryByText(/characters remaining/)).toBeNull();
      // Slack keeps `--with_character_count` and points aria-describedby at the count's id.
      expect(input.classList.contains("sbk-text-input--counted")).toBe(true);
      expect(input.getAttribute("aria-describedby")).toBeTruthy();
    });

    it("counts once an initial_value has been edited", () => {
      const input = limited({ max_length: 10, initial_value: "abcd" });
      fireEvent.change(input, { target: { value: "abcde" } });
      expect(counter()).toBe("5");
      const described = document.getElementById(input.getAttribute("aria-describedby") ?? "");
      expect(described?.textContent).toBe("5 characters remaining");
    });

    it("still marks an untouched initial_value past max_length invalid", () => {
      const input = limited({ max_length: 3, initial_value: "abcde" });
      expect(counter()).toBeNull();
      expect(input.getAttribute("aria-invalid")).toBe("true");
    });

    it("counts the characters left while typing", () => {
      const input = limited({ max_length: 10 });
      fireEvent.change(input, { target: { value: "abcd" } });
      expect(counter()).toBe("6");
      expect(input.getAttribute("aria-invalid")).toBeNull();
    });

    // extra/modal/emoji-length@count-*: what Slack shows for each kind with a max_length of 10.
    it.each([
      ["a plain emoji", "🎉", "8"],
      ["a joined emoji", "👩‍⚕️", "5"],
      ["a flag", "🇳🇱", "6"],
      ["an emoji with a skin tone", "👍🏽", "6"],
    ])("counts %s as Slack does", (_, emoji, left) => {
      const input = limited({ max_length: 10 });
      fireEvent.change(input, { target: { value: emoji } });
      expect(counter()).toBe(left);
      expect(screen.getByText(`${left} characters remaining`)).toBeTruthy();
    });

    it("holds an emoji to both limits by that length, and keeps it whole past the last one", () => {
      const onAction = vi.fn();
      const input = limited({ min_length: 2, max_length: 3 }, onAction);
      const enter = (value: string) => {
        fireEvent.change(input, { target: { value } });
        fireEvent.keyDown(input, { key: "Enter" });
        return input.getAttribute("aria-invalid");
      };
      expect(enter("🎉")).toBeNull();
      expect(onAction).toHaveBeenCalledTimes(1);
      expect(enter("🎉🎉")).toBe("true");
      expect(counter()).toBe("-1");
      expect(input.value).toBe("🎉🎉");
      expect(onAction).toHaveBeenCalledTimes(1);
    });

    it("counts below zero past max_length and marks the field invalid", () => {
      const input = limited({ max_length: 3 });
      fireEvent.change(input, { target: { value: "abcde" } });
      expect(counter()).toBe("-2");
      expect(input.getAttribute("aria-invalid")).toBe("true");
    });

    it("sends nothing on Enter while the text is past max_length", () => {
      const onAction = vi.fn();
      const input = limited({ max_length: 3 }, onAction);
      fireEvent.change(input, { target: { value: "abcde" } });
      fireEvent.keyDown(input, { key: "Enter" });
      expect(onAction).not.toHaveBeenCalled();
    });

    it("marks the field invalid and sends nothing on Enter while under min_length", () => {
      const onAction = vi.fn();
      const input = limited({ min_length: 5 }, onAction);
      fireEvent.change(input, { target: { value: "ab" } });
      expect(input.getAttribute("aria-invalid")).toBe("true");
      fireEvent.keyDown(input, { key: "Enter" });
      expect(onAction).not.toHaveBeenCalled();
    });

    it("sends on Enter once the text is within both limits", () => {
      const onAction = vi.fn();
      const input = limited({ min_length: 2, max_length: 5 }, onAction);
      fireEvent.change(input, { target: { value: "abc" } });
      fireEvent.keyDown(input, { key: "Enter" });
      expect(onAction).toHaveBeenCalledWith(
        expect.objectContaining({ value: "abc" }),
        expect.anything(),
      );
    });

    it("counts in a multiline input too", () => {
      render(
        <BlockKitProvider>
          <TextInput
            element={
              {
                type: "plain_text_input",
                action_id: "a1",
                multiline: true,
                max_length: 10,
              } as TextInputElement
            }
            blockId="b1"
          />
        </BlockKitProvider>,
      );
      fireEvent.change(screen.getByPlaceholderText("Write something"), {
        target: { value: "abc" },
      });
      expect(counter()).toBe("7");
    });
  });

  it.each([
    ["number_input", "Enter a number"],
    ["url_text_input", "Enter a URL"],
  ] as const)("defaults %s's placeholder to Slack's %j", (type, text) => {
    render(
      <BlockKitProvider>
        <TextInput element={{ type, action_id: "a1" } as TextInputElement} blockId="b1" />
      </BlockKitProvider>,
    );
    expect(screen.getByPlaceholderText(text)).toBeTruthy();
  });
});
