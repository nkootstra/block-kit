import type { RefObject } from "react";
import { useClientLayoutEffect } from "../useClientLayoutEffect";

/**
 * Scrolls an opened time list to the chosen time, to the nearest edge of the list and without
 * highlighting it, as Slack does (`scrollTop` 124 in contexts/datetimepicker/actions@keyboard, 96 in
 * its modal-input@submit and in extra/actions/timepicker-on-the-hour@keyboard).
 */
export function useChosenInView(open: boolean, listRef: RefObject<HTMLElement | null>) {
  useClientLayoutEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView?.({ block: "nearest" });
  }, [open, listRef]);
}
