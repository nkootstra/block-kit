import type { AnyBlock } from "@slack/types";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Blocks } from "../Blocks";
import { BlockKitProvider } from "../context";
import { clickAsync } from "./test-utils";

afterEach(cleanup);

const plain = (text: string) => ({ type: "plain_text", text });
const options = ["Red", "Green", "Blue"].map((text) => ({ text: plain(text), value: text }));
const MODIFIERS = ["altKey", "ctrlKey", "metaKey", "shiftKey"] as const;

function show(block: unknown) {
  const onAction = vi.fn();
  render(
    <BlockKitProvider onAction={onAction}>
      <Blocks blocks={[block as AnyBlock]} />
    </BlockKitProvider>,
  );
  return onAction;
}
const actions = (element: object) => ({
  type: "actions",
  elements: [{ action_id: "a1", ...element }],
});
const focused = () => document.activeElement!;

/** Presses `key` where the focus is; whether the browser may still act on it. */
const press = (key: string, modifier?: (typeof MODIFIERS)[number]) =>
  fireEvent.keyDown(focused(), { key, ...(modifier && { [modifier]: true }) });

describe.each(MODIFIERS)("an arrow key, Home or End with %s", (modifier) => {
  /** The `keys` that move no focus and that the browser may still act on. */
  const leftAlone = (keys: string[]) => {
    const before = focused();
    return keys.filter((key) => press(key, modifier) && focused() === before);
  };

  it("is the browser's in a data table's pager", () => {
    show({
      type: "data_table",
      caption: "Numbers",
      rows: ["Number", "1", "2", "3", "4", "5", "6"].map((text) => [{ type: "raw_text", text }]),
    });
    act(() => screen.getByRole("button", { name: "2" }).focus());
    expect(leftAlone(["ArrowLeft", "ArrowRight", "Home", "End"])).toEqual([
      "ArrowLeft",
      "ArrowRight",
      "Home",
      "End",
    ]);
  });

  it("is the browser's on feedback buttons, and sends nothing", () => {
    const onAction = show({
      type: "context_actions",
      elements: [
        {
          type: "feedback_buttons",
          action_id: "a1",
          positive_button: { text: plain("Good"), value: "good" },
          negative_button: { text: plain("Bad"), value: "bad" },
        },
      ],
    });
    act(() => screen.getAllByRole("radio")[0]!.focus());
    expect(leftAlone(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"])).toEqual([
      "ArrowLeft",
      "ArrowRight",
      "ArrowUp",
      "ArrowDown",
    ]);
    expect(onAction).not.toHaveBeenCalled();
  });

  it("is the browser's in a calendar", async () => {
    show(actions({ type: "datepicker", initial_date: "2026-03-10" }));
    await clickAsync(screen.getByRole("button", { name: "Open calendar" }));
    act(() => document.querySelector<HTMLElement>('[data-date="2026-03-10"]')!.focus());
    expect(leftAlone(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"])).toEqual([
      "ArrowLeft",
      "ArrowRight",
      "ArrowUp",
      "ArrowDown",
    ]);
    act(() => screen.getByRole("button", { name: "Next month" }).focus());
    expect(leftAlone(["ArrowLeft", "ArrowRight", "Home", "End"])).toEqual([
      "ArrowLeft",
      "ArrowRight",
      "Home",
      "End",
    ]);
  });

  it("is the browser's in an open menu", async () => {
    show(actions({ type: "overflow", options }));
    await clickAsync(screen.getByRole("button", { name: "More options" }));
    press("ArrowDown");
    const active = () => document.querySelector("[data-active]")?.textContent;
    expect(active()).toBe("Red");
    expect(leftAlone(["ArrowDown", "ArrowUp", "Home", "End"])).toEqual([
      "ArrowDown",
      "ArrowUp",
      "Home",
      "End",
    ]);
    expect(active()).toBe("Red");
  });

  it("is the browser's in an open list", async () => {
    show(actions({ type: "static_select", placeholder: plain("Color"), options }));
    const field = screen.getByRole("combobox");
    act(() => field.focus());
    await clickAsync(field);
    press("ArrowDown");
    const active = () => document.querySelector("[data-active]")?.textContent;
    const before = active();
    expect(leftAlone(["ArrowDown", "ArrowUp", "Home", "End"])).toEqual([
      "ArrowDown",
      "ArrowUp",
      "Home",
      "End",
    ]);
    expect(active()).toBe(before);
  });
});

describe("ArrowDown on a closed list or calendar", () => {
  const closed = {
    select: { type: "static_select", placeholder: plain("Color"), options },
    datepicker: { type: "datepicker" },
  };
  for (const [name, element] of Object.entries(closed)) {
    it(`opens a ${name} with Alt, and not with Ctrl, Cmd or Shift`, () => {
      show(actions(element));
      const layer = () => document.querySelector(".sbk-popover");
      act(() => document.querySelector<HTMLElement>("input")!.focus());
      for (const modifier of ["ctrlKey", "metaKey", "shiftKey"] as const) {
        expect(press("ArrowDown", modifier)).toBe(true);
        expect(layer()).toBeNull();
      }
      expect(press("ArrowDown", "altKey")).toBe(false);
      expect(layer()).not.toBeNull();
    });
  }
});
