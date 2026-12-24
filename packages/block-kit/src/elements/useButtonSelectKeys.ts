import { type KeyboardEvent, useEffect, useRef } from "react";
import { isComposing } from "./isComposing";
import { isShortcut } from "./isShortcut";
import type { useCombobox } from "./useCombobox";

/** How long a pause between two letters may be for them to be looked up together. */
const TYPE_AHEAD_MS = 500;

/**
 * The keys of a static select without search (Slack's `c-select_button`), which works as a
 * browser's own select does: the arrow keys stop at the ends, Space and Tab pick the highlighted
 * option too, and a letter goes to the option that starts with it, opening a closed list
 * (`extra/fidelity/static-select/no-search@ends`, `@keys-open`, `@arrows-tab`, `@closed-letter`).
 */
export function useButtonSelectKeys({
  open,
  labels,
  combo,
  asks,
  openAt,
  onPick,
}: {
  open: boolean;
  /** The options' texts, in the list's order. */
  labels: string[];
  combo: Pick<ReturnType<typeof useCombobox>, "active" | "highlight" | "onKeyDown">;
  /** Whether a confirm dialog opens for a pick, and takes the focus. */
  asks: boolean;
  /** Opens the list with the option at `index` highlighted, else the chosen or first one. */
  openAt: (index?: number) => void;
  onPick: (index: number) => void;
}) {
  const typed = useRef("");
  /** The option highlighted before the first of those letters. */
  const before = useRef(-1);
  const pause = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(pause.current), []);

  /**
   * The option the letters typed so far go to: the next one that starts with them, or the one
   * highlighted before them when none does (`no-search@letters`).
   */
  function find(letter: string): number {
    clearTimeout(pause.current);
    pause.current = setTimeout(() => (typed.current = ""), TYPE_AHEAD_MS);
    if (typed.current === "") before.current = combo.active;
    typed.current += letter.toLowerCase();
    const starts = (from: number, text: string) => {
      for (let i = 0; i < labels.length; i++) {
        const index = (from + i) % labels.length;
        if (labels[index]?.toLowerCase().startsWith(text)) return index;
      }
      return before.current;
    };
    // The same letter again goes on to the next option with it.
    if ([...typed.current].every((l) => l === typed.current[0]))
      return starts(combo.active + 1, typed.current[0] ?? "");
    return starts(Math.max(combo.active, 0), typed.current);
  }

  function onKeyDown(e: KeyboardEvent<HTMLButtonElement>) {
    if (isComposing(e) || isShortcut(e, { opens: !open })) return;
    const { active } = combo;
    const last = labels.length - 1;
    if (e.key === " " && typed.current === "") {
      e.preventDefault();
      if (!open) openAt();
      else if (active >= 0) onPick(active);
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      const index = find(e.key);
      if (!open) openAt(index < 0 ? undefined : index);
      else if (index >= 0) combo.highlight(index);
    } else if (open && e.key === "Tab" && !e.shiftKey && active >= 0) {
      // The focus moves on by itself, but not past the dialog that opens.
      if (asks) e.preventDefault();
      onPick(active);
    } else if (
      open &&
      ((e.key === "ArrowUp" && active === 0) || (e.key === "ArrowDown" && active === last))
    ) {
      e.preventDefault();
    } else if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      openAt();
    } else combo.onKeyDown(e);
  }

  return {
    onKeyDown,
    // Space presses a button as it's let go, which would close or open the list again.
    onKeyUp: (e: KeyboardEvent) => {
      if (e.key === " ") e.preventDefault();
    },
  };
}
