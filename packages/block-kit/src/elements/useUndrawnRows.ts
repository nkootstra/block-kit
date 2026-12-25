import type { RefObject } from "react";
import { useClientLayoutEffect } from "../useClientLayoutEffect";

/** Rows Slack draws past the last one in view. */
const DRAWN_AHEAD = 10;
/** The height it gives a row it hasn't drawn yet. A row is 28px tall, and a group's divider 16px. */
const GUESSED_HEIGHT = 30;
/** The room above the first row and below the last. */
const PADDING = 12;

/**
 * Slack draws only the rows of a list that are in view and ten more, and takes 30px for each row it
 * hasn't drawn yet. So a long list opens a few pixels taller inside than its rows, which makes its
 * scrollbar shorter (24 times of 28px in 706px instead of 696px, contexts/timepicker/actions@open;
 * extra/fidelity/option-group/many-items@open). That room goes as the reader scrolls: at the end,
 * the list is as tall as its rows (extra/fidelity/static-select/many-items@list-end).
 *
 * Ours draws every row, and keeps that room below the last one in `--sbk-list-undrawn`.
 */
export function useUndrawnRows(
  open: boolean,
  count: number,
  listRef: RefObject<HTMLElement | null>,
) {
  useClientLayoutEffect(() => {
    const list = listRef.current;
    if (!open || !list) return;
    const rows = Array.from(
      list.querySelectorAll<HTMLElement>(
        '[role="option"], .sbk-select__group-label, .sbk-select__divider',
      ),
      (row) => ({ top: row.offsetTop - PADDING, guess: GUESSED_HEIGHT - row.offsetHeight }),
    );
    let room = rows.reduce((sum, { guess }) => sum + guess, 0);
    let seen = 0;
    let drawn = 0;
    const draw = () => {
      const bottom = list.scrollTop + list.clientHeight - 2 * PADDING;
      while (seen < rows.length && rows[seen]!.top < bottom) seen++;
      while (drawn < Math.min(rows.length, seen + DRAWN_AHEAD)) room -= rows[drawn++]!.guess;
      list.style.setProperty("--sbk-list-undrawn", `${room}px`);
    };
    draw();
    list.addEventListener("scroll", draw, { passive: true });
    return () => list.removeEventListener("scroll", draw);
  }, [open, count, listRef]);
}
