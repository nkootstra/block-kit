import type { Button as ButtonElement } from "@slack/types";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as React from "react";
import type { ComponentType, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BlockKitProvider } from "../context";
import { Button } from "./Button";
import { clickAsync } from "./test-utils";
import { cssRule } from "../cssRule";

afterEach(cleanup);

function textElement(text: string, extra: Record<string, unknown> = {}): ButtonElement {
  return {
    type: "button",
    text: { type: "plain_text", text, emoji: true },
    ...extra,
  } as unknown as ButtonElement;
}

describe("<Button>", () => {
  it("dispatches a block_actions button payload on click", async () => {
    const onAction = vi.fn();
    render(
      <BlockKitProvider onAction={onAction}>
        <Button
          element={textElement("Click me", { action_id: "btn1", value: "v1" })}
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    await clickAsync(screen.getByRole("button", { name: "Click me" }));
    expect(onAction).toHaveBeenCalledTimes(1);
    const [action] = onAction.mock.calls[0]!;
    expect(action).toMatchObject({
      type: "button",
      action_id: "btn1",
      block_id: "b1",
      value: "v1",
      text: { type: "plain_text", text: "Click me", emoji: true },
    });
    expect(typeof action.action_ts).toBe("string");
  });

  it("includes url and style in the payload when present, and opens the url", async () => {
    const onAction = vi.fn();
    const openSpy = vi.spyOn(window, "open").mockImplementation(() => null);
    render(
      <BlockKitProvider onAction={onAction}>
        <Button
          element={textElement("Go", {
            action_id: "link1",
            url: "https://example.com",
            style: "primary",
          })}
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    await clickAsync(screen.getByRole("button", { name: "Go" }));
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({ url: "https://example.com", style: "primary" }),
      expect.anything(),
    );
    expect(openSpy).toHaveBeenCalledWith("https://example.com", "_blank", "noopener,noreferrer");
    openSpy.mockRestore();
  });

  it("waits for confirmation before dispatching when a confirm dialog is configured", async () => {
    const onAction = vi.fn();
    render(
      <BlockKitProvider onAction={onAction}>
        <Button
          element={textElement("Delete", {
            action_id: "del1",
            confirm: {
              title: { type: "plain_text", text: "Are you sure?" },
              text: { type: "plain_text", text: "This cannot be undone." },
              confirm: { type: "plain_text", text: "Do it" },
              deny: { type: "plain_text", text: "Cancel" },
            },
          })}
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    await clickAsync(screen.getByRole("button", { name: "Delete" }));
    expect(onAction).not.toHaveBeenCalled();
    expect(screen.getByText("Are you sure?")).toBeTruthy();
    await clickAsync(screen.getByRole("button", { name: "Do it" }));
    expect(onAction).toHaveBeenCalledTimes(1);
  });

  it("uses accessibility_label as the accessible name when provided", () => {
    render(
      <BlockKitProvider>
        <Button
          element={textElement("👍", { action_id: "a1", accessibility_label: "Approve" })}
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();
  });

  // `extra/fidelity/button/long-content`: Slack cuts the label to 40 characters and "…".
  it("cuts a long label and still sends the full text", async () => {
    const onAction = vi.fn();
    const text = "This sentence is here to make the text long enough to wrap onto several lin";
    render(
      <BlockKitProvider onAction={onAction}>
        <Button element={textElement(text, { action_id: "a1" })} blockId="b1" />
      </BlockKitProvider>,
    );
    await clickAsync(
      screen.getByRole("button", { name: "This sentence is here to make the text l…" }),
    );
    expect(onAction.mock.calls[0]![0]).toMatchObject({ text: { type: "plain_text", text } });
  });

  // Slack leaves the focus on a pressed button, by pointer (interactive/update-message@click-button-1)
  // or keyboard (@enter-button-2, @space-button-2). A browser's click from Enter or Space has
  // `detail` 0.
  describe("focus after a press", () => {
    async function press(button: HTMLElement, detail: number) {
      button.focus();
      await act(async () => {
        fireEvent.click(button, { detail });
      });
    }

    it.each([
      ["a pointer click", 1],
      ["Enter or Space", 0],
    ])("stays on the button after %s", async (_, detail) => {
      const onAction = vi.fn();
      render(
        <BlockKitProvider onAction={onAction}>
          <Button element={textElement("Approve", { action_id: "a1" })} blockId="b1" />
        </BlockKitProvider>,
      );
      const button = screen.getByRole("button", { name: "Approve" });
      await press(button, detail);
      expect(document.activeElement).toBe(button);
      expect(onAction).toHaveBeenCalledTimes(1);
    });

    // extra/actions/more-elements@confirm-escape: the dialog hands the focus back to the button.
    it("gives the focus back to a clicked button whose confirm dialog is cancelled", async () => {
      const onAction = vi.fn();
      render(
        <BlockKitProvider onAction={onAction}>
          <Button
            element={textElement("Delete", {
              action_id: "a1",
              confirm: {
                title: { type: "plain_text", text: "Are you sure?" },
                text: { type: "plain_text", text: "This cannot be undone." },
                confirm: { type: "plain_text", text: "Do it" },
                deny: { type: "plain_text", text: "Cancel" },
              },
            })}
            blockId="b1"
          />
        </BlockKitProvider>,
      );
      const button = screen.getByRole("button", { name: "Delete" });
      await press(button, 1);
      expect(screen.getByRole("alertdialog")).toBeTruthy();
      await clickAsync(screen.getByRole("button", { name: "Cancel" }));
      expect(document.activeElement).toBe(button);
      expect(onAction).not.toHaveBeenCalled();
    });
  });

  // contexts/button/accessory@press-twice: a second quick press does nothing. @enter-button-1: a
  // later one, while the app hasn't answered the first, disables the button for another second.
  describe("a second press", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    function withResolvers() {
      let resolve = () => {};
      let reject = (_: Error) => {};
      const promise = new Promise<void>((ok, no) => {
        resolve = ok;
        reject = no;
      });
      return { promise, resolve, reject };
    }
    type Deferred = ReturnType<typeof withResolvers>;
    const never = () => new Promise<void>(() => {});
    const later = (ms: number) => act(async () => void vi.advanceTimersByTime(ms));

    function renderButton(onAction: () => unknown, extra: Record<string, unknown> = {}) {
      const { unmount } = render(
        <BlockKitProvider onAction={onAction as () => void}>
          <Button element={textElement("Approve", { action_id: "a1", ...extra })} blockId="b1" />
        </BlockKitProvider>,
      );
      return { button: screen.getByRole("button", { name: "Approve" }), unmount };
    }

    it("does nothing for a second, also when the handler returns nothing", async () => {
      const onAction = vi.fn();
      const { button } = renderButton(onAction);
      await clickAsync(button);
      expect(button.getAttribute("aria-disabled")).toBe("true");
      await later(999);
      await clickAsync(button);
      expect(onAction).toHaveBeenCalledTimes(1);
    });

    it("does nothing when both come before React renders", async () => {
      const onAction = vi.fn();
      const { button } = renderButton(onAction);
      await act(async () => {
        button.click();
        button.click();
      });
      expect(onAction).toHaveBeenCalledTimes(1);
    });

    it("sends a second action after that when the handler returns nothing", async () => {
      const onAction = vi.fn();
      const { button } = renderButton(onAction);
      await clickAsync(button);
      await later(1000);
      expect(button.hasAttribute("aria-disabled")).toBe(false);
      await clickAsync(button);
      expect(onAction).toHaveBeenCalledTimes(2);
    });

    // Measured in Block Kit Builder with the first request held open, 24 December 2026.
    it("sends nothing while the first is pending, but starts a new second", async () => {
      const onAction = vi.fn(never);
      const { button } = renderButton(onAction);
      await clickAsync(button);
      await later(1000);
      expect(button.hasAttribute("aria-disabled")).toBe(false);
      await clickAsync(button);
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(onAction).toHaveBeenCalledTimes(1);
    });

    it.each([
      ["resolves", (answer: Deferred) => answer.resolve()],
      ["rejects", (answer: Deferred) => answer.reject(new Error("No answer"))],
    ])("sends again once the first promise %s", async (_, settle) => {
      const answer = withResolvers();
      const onAction = vi.fn(() => answer.promise);
      const { button } = renderButton(onAction);
      await clickAsync(button);
      await act(async () => settle(answer));
      await later(1000);
      await clickAsync(button);
      expect(onAction).toHaveBeenCalledTimes(2);
    });

    it("sends another button's action within the second, and leaves the first one's alone", async () => {
      const onAction = vi.fn(never);
      render(
        <BlockKitProvider onAction={onAction}>
          <Button element={textElement("Approve", { action_id: "a1" })} blockId="b1" />
          <Button element={textElement("Deny", { action_id: "a2" })} blockId="b1" />
        </BlockKitProvider>,
      );
      const [first, second] = screen.getAllByRole("button") as [HTMLElement, HTMLElement];
      await clickAsync(first);
      await later(600);
      await clickAsync(second);
      expect(onAction).toHaveBeenCalledTimes(2);
      await later(400);
      expect(first.hasAttribute("aria-disabled")).toBe(false);
      expect(second.getAttribute("aria-disabled")).toBe("true");
    });

    it("leaves no timer behind when the button is gone", async () => {
      const { button, unmount } = renderButton(vi.fn());
      await clickAsync(button);
      expect(vi.getTimerCount()).toBe(1);
      unmount();
      expect(vi.getTimerCount()).toBe(0);
    });

    // <Activity> came with React 19.2, and the types of React 18 don't have it.
    const { Activity } = React as {
      Activity?: ComponentType<{ mode: "visible" | "hidden"; children?: ReactNode }>;
    };
    it.skipIf(!Activity)("counts again once a hidden button is shown", async () => {
      const onAction = vi.fn();
      const tree = (mode: "visible" | "hidden") => (
        <BlockKitProvider onAction={onAction}>
          {Activity && (
            <Activity mode={mode}>
              <Button element={textElement("Approve", { action_id: "a1" })} blockId="b1" />
            </Activity>
          )}
        </BlockKitProvider>
      );
      const { rerender } = render(tree("visible"));
      await clickAsync(screen.getByRole("button", { name: "Approve" }));
      rerender(tree("hidden"));
      rerender(tree("visible"));
      const button = screen.getByRole("button", { name: "Approve" });
      expect(button.hasAttribute("aria-disabled")).toBe(false);
      await clickAsync(button);
      expect(onAction).toHaveBeenCalledTimes(2);
    });

    it("opens the button's url once", async () => {
      const open = vi.spyOn(window, "open").mockImplementation(() => null);
      const { button } = renderButton(vi.fn(), { url: "https://example.com" });
      await clickAsync(button);
      await clickAsync(button);
      expect(open).toHaveBeenCalledTimes(1);
      open.mockRestore();
    });

    const confirm = {
      title: { type: "plain_text", text: "Are you sure?" },
      text: { type: "plain_text", text: "This cannot be undone." },
      confirm: { type: "plain_text", text: "Do it" },
      deny: { type: "plain_text", text: "Cancel" },
    };

    it("sends nothing for Yes in the dialog while the first is pending", async () => {
      const onAction = vi.fn(never);
      const { button } = renderButton(onAction, { confirm });
      await clickAsync(button);
      await clickAsync(screen.getByRole("button", { name: "Do it" }));
      await later(1000);
      await clickAsync(button);
      await clickAsync(screen.getByRole("button", { name: "Do it" }));
      expect(onAction).toHaveBeenCalledTimes(1);
    });

    it("opens the dialog again a second after the press that opened it, once dismissed", async () => {
      const { button } = renderButton(vi.fn(), { confirm });
      await clickAsync(button);
      await later(700);
      await clickAsync(screen.getByRole("button", { name: "Cancel" }));
      expect(button.getAttribute("aria-disabled")).toBe("true");
      await later(300);
      await clickAsync(button);
      expect(screen.getByRole("alertdialog")).toBeTruthy();
    });

    it("opens one confirm dialog, whose answer sends one action", async () => {
      const onAction = vi.fn();
      const { button } = renderButton(onAction, { confirm });
      await clickAsync(button);
      await clickAsync(button);
      expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
      await clickAsync(screen.getByRole("button", { name: "Do it" }));
      expect(onAction).toHaveBeenCalledTimes(1);
    });
  });
});

describe("focused button styles", () => {
  const OUTLINE_FOCUS =
    ".sbk-button:not(.sbk-button--primary, .sbk-button--danger):focus-visible,\n.sbk-confirm__button--deny:focus-visible,\n.sbk-overflow__button:focus-visible,\n.sbk-file-input__button:focus-visible";

  it("lets a focused button or overflow keep its corners, as Slack does", () => {
    const rule = cssRule("base.css", OUTLINE_FOCUS);
    expect(rule).toContain("border-color: transparent");
    expect(rule).not.toContain("border-radius");
  });

  it("still rounds a focused file input's button and a confirm dialog's Cancel button to 8px", () => {
    const rule = cssRule(
      "base.css",
      ".sbk-confirm__button--deny:focus-visible,\n.sbk-file-input__button:focus-visible",
    );
    expect(rule).toContain("border-radius: 8px");
  });
});
