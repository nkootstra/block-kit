import { type KeyboardEvent, useState } from "react";
import { isComposing } from "./isComposing";
import { isShortcut } from "./isShortcut";

/**
 * The chip Slack marks in a multi-select's empty field, in an input block and in the selection dialog
 * of a section accessory. The first Backspace or ArrowLeft only closes the list and marks the last
 * chip (extra/actions/clear-confirm@backspace-marks,
 * contexts/multi_static_select/accessory@dialog-backspace). ArrowLeft then marks the one before it,
 * until there is none (extra/actions/clear-confirm@mark-stays), and ArrowRight marks none
 * (@mark-moves). Backspace, Delete or a typed character takes the marked chip, as it would a
 * selection (@backspace-yes, @mark-delete, @mark-typed). Backspace then marks the one before it, so
 * the next press takes that (contexts/multi_static_select/modal-input@backspaces), if there is one
 * (@mark-pick there). A list ArrowDown opened closes as the chip goes (accessory@dialog-mark-open).
 */
export function useChipMark({
  ids,
  typed,
  closeList,
  onMove,
  remove,
}: {
  /** The chips' ids, in the order they're drawn. */
  ids: string[];
  /** What's typed in the field: the keys are the text's own while there is any. */
  typed: string;
  closeList: () => void;
  /** Called as a key moves the mark or takes it away without removing a chip. */
  onMove: () => void;
  /** Takes a chip away; `byTyping` when a typed character does. */
  remove: (id: string, byTyping: boolean) => void;
}) {
  const [markedId, setMarkedId] = useState<string>();
  const marked = markedId === undefined ? -1 : ids.indexOf(markedId);
  const clear = () => setMarkedId(undefined);

  /** Takes the marked chip, if there is one. */
  function removeMarked(byTyping = false) {
    clear();
    if (marked >= 0) remove(ids[marked]!, byTyping);
  }

  /** Answers a key for the chips, and says whether it was one. */
  function onKey(e: KeyboardEvent<HTMLInputElement>): boolean {
    if (typed !== "" || ids.length === 0 || isComposing(e)) return false;
    if (e.key === "ArrowRight" && marked >= 0 && !isShortcut(e)) {
      clear();
      onMove();
      return true;
    }
    const removes = e.key === "Backspace" || (e.key === "Delete" && marked >= 0);
    if (!removes && (e.key !== "ArrowLeft" || isShortcut(e))) return false;
    // Holding the key to empty the field stops there.
    if (removes && e.repeat) return true;
    closeList();
    if (removes && marked >= 0) {
      removeMarked();
      if (e.key === "Backspace") setMarkedId(ids[marked - 1]);
    } else {
      onMove();
      setMarkedId(ids[(marked < 0 ? ids.length : marked) - 1]);
    }
    return true;
  }

  return { marked, clear, removeMarked, onKey };
}

/** What a screen reader hears of the chip that went and the one that is marked. */
export function chipStatusText(removed?: string, marked?: string) {
  const says = marked !== undefined && `${marked} marked, press Backspace to remove`;
  if (removed === undefined) return says || undefined;
  return says ? `${removed} removed. ${says}` : `${removed} removed`;
}
