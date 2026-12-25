import type { ConfirmationDialog } from "@slack/types";
import { useCallback, useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "./ConfirmDialog";
import { useCloseWhenDisabled } from "../elements/disabled";
import { useInInputBlock } from "../elements/inputBlockContext";

/**
 * What the action of an element with a `confirm` sends back: the object, but in an `input` block
 * nothing. Recorded for a static select, a date picker and a date-time picker in a modal
 * (extra/modal/input-confirm, datetime-confirm); inferred for the others, and for input blocks of a
 * message or App Home.
 */
export function useConfirmEcho(confirm: ConfirmationDialog | undefined) {
  const inInputBlock = useInInputBlock();
  return confirm && !inInputBlock ? { confirm } : {};
}

/**
 * Wires up a confirm-before-acting flow for an element's `confirm` object. `ask()` resolves
 * `true` immediately when there is no `confirm` object; otherwise it opens the dialog and
 * resolves once the user picks confirm or deny. `focusDeny` is for a dialog that takes the place of
 * another one. Render the returned `dialog` next to the element so it can appear when open. An open
 * dialog keeps the texts it was opened with: the answer goes to the element that was pressed, also
 * when an update puts another one in its place meanwhile.
 * `closed()` resolves once the answered dialog is gone and has handed back the focus, for an element
 * that moves the focus itself. `echo` is `useConfirmEcho`'s.
 */
export function useConfirm(confirm: ConfirmationDialog | undefined) {
  const [open, setOpen] = useState<{
    confirm: ConfirmationDialog;
    focusDeny: boolean;
    resolve: (ok: boolean) => void;
  } | null>(null);

  const closing = useRef<{ promise: Promise<void>; done: () => void }>(undefined);
  // After the dialog's own cleanup, which hands back the focus.
  useEffect(() => {
    if (!open) closing.current?.done();
  }, [open]);
  useEffect(() => () => closing.current?.done(), []);
  const closed = useCallback(() => closing.current?.promise ?? Promise.resolve(), []);

  const ask = useCallback(
    ({ focusDeny = false } = {}) => {
      if (!confirm) return Promise.resolve(true);
      let done = () => {};
      const promise = new Promise<void>((resolve) => (done = resolve));
      closing.current = { promise, done };
      return new Promise<boolean>((resolve) => setOpen({ confirm, focusDeny, resolve }));
    },
    [confirm],
  );

  useCloseWhenDisabled(() => {
    open?.resolve(false);
    setOpen(null);
  });

  const dialog = open ? (
    <ConfirmDialog
      confirm={open.confirm}
      focusDeny={open.focusDeny}
      onConfirm={() => {
        open.resolve(true);
        setOpen(null);
      }}
      onDeny={() => {
        open.resolve(false);
        setOpen(null);
      }}
    />
  ) : null;

  const echo = useConfirmEcho(confirm);

  return { ask, closed, dialog, echo };
}
