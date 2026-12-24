import { act, fireEvent, waitFor } from "@testing-library/react";
import { expect } from "vitest";

/**
 * Every interactive element here funnels clicks through `useConfirm().ask()`, which always
 * returns a Promise (resolved immediately when there's no `confirm` dialog). Plain
 * `fireEvent.click` doesn't flush that microtask, so `dispatch`/`setValue` calls made after
 * `await ask()` are missed unless the click is wrapped in an async `act`.
 */
export async function clickAsync(element: Element | Node) {
  await act(async () => {
    fireEvent.click(element);
  });
}

/**
 * Presses a `button` element that was just pressed: it ignores presses for half a second, so this
 * waits until it takes one again.
 */
export async function clickAgainAsync(button: Element) {
  await waitFor(() => expect(button.hasAttribute("aria-disabled")).toBe(false), { timeout: 2000 });
  await clickAsync(button);
}

/** Same rationale as {@link clickAsync}, for a keydown-triggered async handler (e.g. Select's
 * "type an id and press Enter" fallback for directory-backed sources). Resolves to false when the
 * handler prevented the key's default, such as Tab moving the focus on. */
export async function keyDownAsync(element: Element | Node, key: string): Promise<boolean> {
  let allowed = true;
  await act(async () => {
    allowed = fireEvent.keyDown(element, { key });
  });
  return allowed;
}

/** Same rationale as {@link clickAsync}, for a handler that runs as focus leaves an element. */
export async function blurAsync(element: Element | Node) {
  await act(async () => {
    fireEvent.blur(element);
  });
}
