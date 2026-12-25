import { type ReactNode, type RefObject, useRef } from "react";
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
 * Ours draws every row and keeps that room below the last one. Render the returned element in the
 * list: it lies over the rows and is as tall as they are with the room. As padding, the room would
 * make a list of 140 rows or more taller than its `max-height`, and as a custom property on the list
 * each scroll would style every row again.
 */
export function useUndrawnRows(open: boolean, listRef: RefObject<HTMLElement | null>): ReactNode {
  const roomRef = useRef<HTMLDivElement>(null);
  useClientLayoutEffect(() => {
    const list = listRef.current;
    if (!open || !list) return;
    let rows: HTMLElement[] = [];
    let end = 0;
    let seen = 0;
    let drawn = 0;
    const bottomOf = (row: HTMLElement | undefined) => (row ? row.offsetTop + row.offsetHeight : 0);
    const draw = () => {
      if (!roomRef.current) return;
      const bottom = list.scrollTop + list.clientHeight - PADDING;
      while (seen < rows.length && rows[seen]!.offsetTop < bottom) seen++;
      drawn = Math.min(rows.length, seen + DRAWN_AHEAD);
      const undrawn = end - bottomOf(rows[drawn - 1]);
      const room = GUESSED_HEIGHT * (rows.length - drawn) - undrawn;
      // A page's own CSS can make rows taller than the guess.
      roomRef.current.style.height = `${room > 0 ? end + PADDING + room : 0}px`;
    };
    const onScroll = () => {
      if (drawn < rows.length) draw();
    };
    const measure = () => {
      const now = Array.from(
        list.querySelectorAll<HTMLElement>(
          '[role="option"], .sbk-select__group-label, .sbk-select__divider',
        ),
      );
      // A check that comes or goes inside a row leaves the rows as they were.
      if (now.length === rows.length && now.every((row, i) => row === rows[i])) return;
      rows = now;
      end = bottomOf(rows.at(-1));
      seen = 0;
      draw();
    };
    measure();
    // A search or an app's answer can bring other rows, also as many as before in other groups.
    const changes = new MutationObserver(measure);
    changes.observe(list, { childList: true, subtree: true });
    list.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      changes.disconnect();
      list.removeEventListener("scroll", onScroll);
    };
  }, [open, listRef]);
  return <div ref={roomRef} className="sbk-list-room" aria-hidden="true" />;
}
