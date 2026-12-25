import type { Checkboxes as CheckboxesElement, Option } from "@slack/types";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlockKitProvider, type StateValues } from "../context";
import { Checkboxes } from "./Checkboxes";
import { clickAsync } from "./test-utils";
import { cssRule } from "../cssRule";

afterEach(cleanup);

function option(value: string, text: string): Option {
  return { value, text: { type: "plain_text", text } } as unknown as Option;
}

/** The option as Slack sends it back in an action: its plain_text gains `emoji: true`. */
function sent(value: string, text: string) {
  return { value, text: { type: "plain_text", text, emoji: true } };
}

describe("<Checkboxes>", () => {
  it("reports initial_options as selected_options on mount", () => {
    let state: StateValues = {};
    render(
      <BlockKitProvider onStateChange={(s) => (state = s)}>
        <Checkboxes
          element={
            {
              type: "checkboxes",
              action_id: "a1",
              options: [option("a", "A"), option("b", "B")],
              initial_options: [option("a", "A")],
            } as unknown as CheckboxesElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(state.b1?.a1).toEqual({
      type: "checkboxes",
      selected_options: [sent("a", "A")],
    });
  });

  it("toggles an option on and off, dispatching selected_options each time", async () => {
    const onAction = vi.fn();
    render(
      <BlockKitProvider onAction={onAction}>
        <Checkboxes
          element={
            {
              type: "checkboxes",
              action_id: "a1",
              options: [option("a", "A"), option("b", "B")],
            } as unknown as CheckboxesElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    const first = screen.getAllByRole("checkbox")[0]!;
    await clickAsync(first);
    expect(onAction).toHaveBeenLastCalledWith(
      expect.objectContaining({
        type: "checkboxes",
        action_id: "a1",
        block_id: "b1",
        selected_options: [sent("a", "A")],
      }),
      expect.anything(),
    );
    await clickAsync(first);
    expect(onAction).toHaveBeenLastCalledWith(
      expect.objectContaining({ selected_options: [] }),
      expect.anything(),
    );
  });

  it("renders every option's text and optional description", () => {
    render(
      <BlockKitProvider>
        <Checkboxes
          element={
            {
              type: "checkboxes",
              action_id: "a1",
              options: [
                {
                  value: "a",
                  text: { type: "plain_text", text: "A" },
                  description: { type: "plain_text", text: "First option" },
                },
              ],
            } as unknown as CheckboxesElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(screen.getByText("A")).toBeTruthy();
    expect(screen.getByText("First option")).toBeTruthy();
  });

  // extra/actions/select-confirm@uncheck-asks
  describe("unchecking a box that has a confirm", () => {
    async function uncheck(answer: string) {
      const onAction = vi.fn();
      const element = {
        type: "checkboxes",
        action_id: "a1",
        options: [option("a", "A"), option("b", "B")],
        initial_options: [option("a", "A"), option("b", "B")],
        confirm: {
          title: { type: "plain_text", text: "Sure?" },
          text: { type: "plain_text", text: "This tells everyone." },
          confirm: { type: "plain_text", text: "Yes" },
          deny: { type: "plain_text", text: "No" },
        },
      } as unknown as CheckboxesElement;
      render(
        <BlockKitProvider onAction={onAction}>
          <Checkboxes element={element} blockId="b1" />
        </BlockKitProvider>,
      );
      const box = screen.getByRole<HTMLInputElement>("checkbox", { name: "A" });
      await clickAsync(box);
      const whileAsked = { checked: box.checked, sent: onAction.mock.calls.length };
      await clickAsync(screen.getByRole("button", { name: answer }));
      return { whileAsked, box, onAction };
    }

    it("asks first, and leaves the box checked when the reader says no", async () => {
      const { whileAsked, box, onAction } = await uncheck("No");
      expect(whileAsked).toEqual({ checked: true, sent: 0 });
      expect(box.checked).toBe(true);
      expect(onAction).not.toHaveBeenCalled();
    });

    it("unchecks the box and sends the rest once the reader says yes", async () => {
      const { whileAsked, box, onAction } = await uncheck("Yes");
      expect(whileAsked).toEqual({ checked: true, sent: 0 });
      expect(box.checked).toBe(false);
      expect(onAction).toHaveBeenCalledTimes(1);
      expect(onAction.mock.lastCall?.[0]).toMatchObject({
        selected_options: [sent("b", "B")],
        // Slack sends the dialog back in the action.
        confirm: { title: { text: "Sure?" } },
      });
    });
  });
});

describe("<Checkboxes> styles", () => {
  it("sets each option on Slack's 22.5px lines", () => {
    expect(cssRule("elements/Checkboxes.css", ".sbk-checkboxes__option")).toContain(
      "line-height: 22.5px",
    );
  });
});
