import type { KeyboardEvent } from "react";

/** The keys that move through a control's buttons, days or options. */
const MOVES = /^(Arrow(Up|Down|Left|Right)|Home|End)$/;

/**
 * Whether an arrow key, Home or End is pressed with Alt, Ctrl, Cmd or Shift. Those are the
 * browser's: Alt+Left and Cmd+Left go back a page, Ctrl+Home scrolls to the top, Shift+Home selects
 * the text in a field. With `opens`, for a closed list or calendar, Alt alone doesn't count:
 * Alt+ArrowDown opens those, as it does the browser's own.
 */
export function isShortcut(e: KeyboardEvent, { opens = false } = {}): boolean {
  if (!MOVES.test(e.key)) return false;
  return e.ctrlKey || e.metaKey || e.shiftKey || (e.altKey && !opens);
}
