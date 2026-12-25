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
export function useUndrawnRows(open: boolean, listRef: RefObject<HTMLElement | null>) {
  useClientLayoutEffect(() => {
    const list = listRef.current;
    if (!open || !list) return;
    const findRows = () =>
      Array.from(
        list.querySelectorAll<HTMLElement>(
          '[role="option"], .sbk-select__group-label, .sbk-select__divider',
        ),
      );
    let rows: HTMLElement[] = [];
    let sizes: { top: number; guess: number }[] = [];
    let room = 0;
    let seen = 0;
    let drawn = 0;
    const draw = () => {
      const bottom = list.scrollTop + list.clientHeight - 2 * PADDING;
      while (seen < sizes.length && sizes[seen]!.top < bottom) seen++;
      while (drawn < Math.min(sizes.length, seen + DRAWN_AHEAD)) room -= sizes[drawn++]!.guess;
      // A page's own CSS can make rows taller than the guess.
      list.style.setProperty("--sbk-list-undrawn", `${Math.max(0, room)}px`);
    };
    const measure = () => {
      const now = findRows();
      // A check that comes or goes inside a row leaves the rows as they were.
      if (now.length === rows.length && now.every((row, i) => row === rows[i])) return;
      rows = now;
      sizes = rows.map((row) => ({
        top: row.offsetTop - PADDING,
        guess: GUESSED_HEIGHT - row.offsetHeight,
      }));
      room = sizes.reduce((sum, { guess }) => sum + guess, 0);
      seen = 0;
      drawn = 0;
      draw();
    };
    measure();
    // A search or an app's answer can bring other rows, also as many as before in other groups.
    const changes = new MutationObserver(measure);
    changes.observe(list, { childList: true, subtree: true });
    list.addEventListener("scroll", draw, { passive: true });
    return () => {
      changes.disconnect();
      list.removeEventListener("scroll", draw);
    };
  }, [open, listRef]);
}
