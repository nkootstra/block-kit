/**
 * Where to crop an open-state comparison. A reference with a popover (a select list, the
 * calendar, the time list, the overflow menu) shows the message with the popover laid over it;
 * both sides are cropped to one box, relative to the message, that holds both sides' message and
 * popovers, so a popover a few pixels off shows as a diff instead of shifting the whole image.
 */

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A frozen popover or dialog, as snapshot.js records it in the reference's meta. */
export interface Layer extends Box {
  kind: "popover" | "dialog";
  /** A fullscreen modal, sized by the window it was captured in (the meta's `window`). */
  fullscreen?: boolean;
}

/** The union of each side's boxes (message first, then its popovers), relative to the message. */
export function cropBox(reference: Box[], ours: Box[]): Box {
  const all = [...reference, ...ours];
  const left = Math.min(...all.map((b) => b.x));
  const top = Math.min(...all.map((b) => b.y));
  const right = Math.max(...all.map((b) => b.x + b.width));
  const bottom = Math.max(...all.map((b) => b.y + b.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Our popovers keep this far from the window's edges (Popover.tsx). */
const EDGE = 8;

/**
 * How far to move our message from the page's top-left corner so a popover that sticks out of it
 * in Slack has room, and isn't pushed inward by our window-edge clamp. A popover that starts less
 * than EDGE inside the message's left edge needs the room too: at the page's edge the clamp would
 * push it right to EDGE.
 */
export function roomFor(layers: Layer[]): { left: number; top: number } {
  const popovers = layers.filter((l) => l.kind === "popover");
  if (popovers.length === 0) return { left: 0, top: 0 };
  const leftmost = Math.min(...popovers.map((l) => l.x));
  const overhangTop = Math.max(0, ...popovers.map((l) => -l.y));
  return {
    left: leftmost < EDGE ? -leftmost + 2 * EDGE : 0,
    top: overhangTop + 2 * EDGE,
  };
}

/**
 * The window to draw ours in, when it shapes the reference. A fullscreen modal is as large as the
 * window. A centred dialog's top falls on the quarter pixel the window's height leaves, and Slack
 * places a list it opens over the dialog on a whole pixel, so the list's offset from the dialog
 * depends on it (`contexts/multi_static_select/accessory@open-pick-option-1`: 117 or 118px).
 */
export function windowFor(meta: {
  layers?: Layer[];
  window?: { width: number; height: number };
}): { width: number; height: number } | undefined {
  return meta.layers?.some((l) => l.kind === "dialog") ? meta.window : undefined;
}
