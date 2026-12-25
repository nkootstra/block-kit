import type { ConfirmationDialog } from "@slack/types";
import { useCallback, useState } from "react";
import { ConfirmDialog } from "./ConfirmDialog";
import { useCloseWhenDisabled } from "../elements/disabled";

/**
 * Wires up a confirm-before-acting flow for an element's `confirm` object. `ask()` resolves
 * `true` immediately when there is no `confirm` object; otherwise it opens the dialog and
 * resolves once the user picks confirm or deny. Render the returned `dialog` next to the
 * element so it can appear when open. An open dialog keeps the texts it was opened with: the answer
 * goes to the element that was pressed, also when an update puts another one in its place meanwhile.
 */
export function useConfirm(confirm: ConfirmationDialog | undefined) {
  const [open, setOpen] = useState<{
    confirm: ConfirmationDialog;
    resolve: (ok: boolean) => void;
  } | null>(null);

  const ask = useCallback(() => {
    if (!confirm) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => setOpen({ confirm, resolve }));
  }, [confirm]);

  useCloseWhenDisabled(() => {
    open?.resolve(false);
    setOpen(null);
  });

  const dialog = open ? (
    <ConfirmDialog
      confirm={open.confirm}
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

  return { ask, dialog };
}
