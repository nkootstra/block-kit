/**
 * Compares how large the boxes a picture shows are: the preview, a dialog and each open popover. The
 * pictures can't tell. The shorter one is padded with the page's background, and ours is taken at the
 * size of Slack's, so a message a few pixels too tall or short scores next to nothing.
 */
import type { Box } from "./layout";

/** How many CSS pixels apart two sizes have to be. */
const LEAST_PIXELS = 1;

export interface SizeDifference {
  /** `preview`, `dialog`, or `popover 1` and on, in the page's order. */
  box: string;
  side: "width" | "height";
  /** CSS pixels, to two decimals. */
  slack: number;
  ours: number;
}

/** What the baseline records of a difference: `preview height 56.5>62`, Slack's size first. */
export const sizeKey = (d: SizeDifference) => `${d.box} ${d.side} ${d.slack}>${d.ours}`;

/**
 * The sizes at least LEAST_PIXELS apart. Each side's boxes are the preview's or the dialog's, then
 * the popovers'. The preview's width isn't compared: the playground gives ours the width Slack's had,
 * without the room the Builder keeps free right of a message.
 */
export function sizeDifferences(
  slack: readonly Box[],
  ours: readonly Box[],
  { dialog }: { dialog: boolean },
): SizeDifference[] {
  return slack.flatMap((theirs, i) => {
    const mine = ours[i];
    if (!mine) return [];
    const box = i > 0 ? `popover ${i}` : dialog ? "dialog" : "preview";
    const sides = box === "preview" ? (["height"] as const) : (["width", "height"] as const);
    return sides
      .filter((side) => Math.abs(theirs[side] - mine[side]) >= LEAST_PIXELS)
      .map((side) => ({ box, side, slack: round(theirs[side]), ours: round(mine[side]) }));
  });
}

const round = (pixels: number) => Math.round(pixels * 100) / 100;
