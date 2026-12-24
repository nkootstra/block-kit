import type { KeyboardEvent } from "react";

const MIRRORED: Record<string, string> = { ArrowLeft: "ArrowRight", ArrowRight: "ArrowLeft" };

/**
 * The key pressed, with Left and Right swapped where the control runs from right to left: there the
 * next button or day stands to the left.
 */
export function sidewaysKey(e: KeyboardEvent): string {
  const swapped = MIRRORED[e.key];
  if (!swapped) return e.key;
  return getComputedStyle(e.currentTarget).direction === "rtl" ? swapped : e.key;
}
