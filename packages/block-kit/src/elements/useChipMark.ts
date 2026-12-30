import { type KeyboardEvent, useRef, useState } from "react";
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
 * (@mark-pick there). A click on a chip marks that one while the list is closed
 * (extra/input/multi-select-backspace@chip-click), also with text in the field, which stays as
 * Backspace takes the chip (@chip-click-typed-closed) and marks the one before it
 * (@chip-click-typed-backspaces, @chip-click-typed-on).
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
  /** What's typed in the field: the keys are the text's own while there is any and no chip is marked. */
  typed: string;
  /** Called as a key marks a chip. */
  closeList: () => void;
  /** Called as a key moves the mark or takes it away without removing a chip. */
  onMove: () => void;
  /** Takes a chip away; `byTyping` when a typed character does. */
  remove: (id: string, byTyping: boolean) => void;
}) {
  const [markedId, setMarkedId] = useState<string>();
  const marked = markedId === undefined ? -1 : ids.indexOf(markedId);
  const clear = () => setMarkedId(undefined);
  /** Whether the key that is down took a chip. */
  const tookChip = useRef(false);

  /** Takes the marked chip, if there is one. */
  function removeMarked(byTyping = false) {
    clear();
    if (marked >= 0) remove(ids[marked]!, byTyping);
  }

  /** Answers a key for the chips, and says whether it was one. */
  function onKey(e: KeyboardEvent<HTMLInputElement>): boolean {
    // Ours: held on, the key that took a chip would delete the text too.
    if (!e.repeat) tookChip.current = false;
    else if (tookChip.current && (e.key === "Backspace" || e.key === "Delete")) {
      e.preventDefault();
      return true;
    }
    if ((typed !== "" && marked < 0) || ids.length === 0 || isComposing(e)) return false;
    if (typed !== "" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      clear();
      onMove();
      return false;
    }
    if (e.key === "ArrowRight" && marked >= 0 && !isShortcut(e)) {
      clear();
      onMove();
      return true;
    }
    const removes = e.key === "Backspace" || (e.key === "Delete" && marked >= 0);
    if (!removes && (e.key !== "ArrowLeft" || isShortcut(e))) return false;
    // The key takes the chip and not a character of the text.
    if (removes && typed !== "") e.preventDefault();
    // Holding the key to empty the field stops there.
    if (removes && e.repeat) return true;
    if (removes && marked >= 0) {
      removeMarked();
      tookChip.current = true;
      if (e.key === "Backspace") setMarkedId(ids[marked - 1]);
    } else {
      closeList();
      onMove();
      setMarkedId(ids[(marked < 0 ? ids.length : marked) - 1]);
    }
    return true;
  }

  /**
   * Marks the chip a press landed on, and says whether it did. Not on its "x", which takes the chip at
   * once.
   */
  function onPress(target: Element): boolean {
    const chip = target.closest(".sbk-select__chip");
    if (!chip || target.closest(".sbk-select__chip-remove")) return false;
    onMove();
    setMarkedId(ids[[...chip.parentElement!.querySelectorAll(".sbk-select__chip")].indexOf(chip)]);
    return true;
  }

  return { marked, clear, removeMarked, onKey, onPress };
}

/** What a screen reader hears of the chip that went and the one that is marked. */
export function chipStatusText(removed?: string, marked?: string) {
  const says = marked !== undefined && `${marked} marked, press Backspace to remove`;
  if (removed === undefined) return says || undefined;
  return says ? `${removed} removed. ${says}` : `${removed} removed`;
}
