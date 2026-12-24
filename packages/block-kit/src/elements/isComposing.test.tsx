import type { AnyBlock } from "@slack/types";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Blocks } from "../Blocks";
import { BlockKitProvider } from "../context";
import { clickAsync } from "./test-utils";

afterEach(cleanup);

/**
 * A key press an input method takes for itself. Browsers mark it as part of the composition, but
 * Safari has ended the composition by then, so there only the key code tells.
 */
const composing = [
  ["marked as composing", { isComposing: true }],
  ["marked by key code, as in Safari", { isComposing: false, keyCode: 229 }],
] as const;

const press = (element: HTMLElement, init: KeyboardEventInit) =>
  act(async () => {
    fireEvent.keyDown(element, init);
  });

function show(block: unknown) {
  const onAction = vi.fn();
  render(
    <BlockKitProvider onAction={onAction}>
      <Blocks blocks={[block as AnyBlock]} />
    </BlockKitProvider>,
  );
  return onAction;
}

const plain = (text: string) => ({ type: "plain_text", text });
const input = (type: string) => ({
  type: "input",
  block_id: "b1",
  label: plain("Name"),
  dispatch_action: true,
  element: { type, action_id: "a1" },
});

describe.each(composing)("Enter that accepts composed text, %s", (_how, key) => {
  it("sends no action from a text input until Enter is pressed again", async () => {
    const onAction = show(input("plain_text_input"));
    const field = screen.getByRole("textbox");
    fireEvent.change(field, { target: { value: "日本" } });

    await press(field, { key: "Enter", ...key });
    expect(onAction).not.toHaveBeenCalled();

    await press(field, { key: "Enter", keyCode: 13 });
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({ value: "日本" }),
      expect.anything(),
    );
  });

  it("sends no action from a rich text input until Enter is pressed again", async () => {
    const onAction = show(input("rich_text_input"));
    const field = screen.getByRole("textbox");

    await press(field, { key: "Enter", ...key });
    expect(onAction).not.toHaveBeenCalled();

    await press(field, { key: "Enter", keyCode: 13 });
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it("picks no option of a select until Enter is pressed again", async () => {
    const onAction = show({
      type: "actions",
      elements: [
        {
          type: "static_select",
          action_id: "a1",
          options: [
            { text: plain("東京"), value: "tokyo" },
            { text: plain("大阪"), value: "osaka" },
          ],
        },
      ],
    });
    const field = screen.getByRole("combobox");
    fireEvent.click(field);
    fireEvent.change(field, { target: { value: "大" } });

    await press(field, { key: "Enter", ...key });
    expect(onAction).not.toHaveBeenCalled();

    await press(field, { key: "Enter", keyCode: 13 });
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({ selected_option: expect.objectContaining({ value: "osaka" }) }),
      expect.anything(),
    );
  });
});

it("keeps a selection dialog open on the Escape that cancels a composition", async () => {
  show({
    type: "section",
    text: plain("Pick some"),
    accessory: {
      type: "multi_static_select",
      action_id: "a1",
      options: [{ text: plain("東京"), value: "tokyo" }],
    },
  });
  await clickAsync(screen.getByRole("button"));
  const field = screen.getByRole("combobox");

  await press(field, { key: "Escape", isComposing: true, keyCode: 229 });
  expect(screen.queryByRole("dialog")).not.toBeNull();

  await press(field, { key: "Escape", keyCode: 27 });
  expect(screen.queryByRole("dialog")).toBeNull();
});
