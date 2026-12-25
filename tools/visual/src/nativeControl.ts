import type { Page } from "playwright";

/**
 * Lets the browser draw a native radio or checkbox of the reference as it drew the live one. Slack
 * styles its radio's size and place and leaves the drawing to the browser, which also draws what
 * the frozen copy can't hold (catalog/actions/radio-buttons@focus-radio-1 and @hover-radio-1):
 *
 * - The keyboard's focus ring takes the platform's color, and the snapshot holds the one of the
 *   macOS it was captured on. Only that exact color, in the theme it belongs to, is put back to the
 *   browser's own, so a ring in a color of Slack's stays.
 * - The ring follows the control's round shape, unless a border color is set. snapshot.js writes the
 *   one that follows the text's color, which made the ring square in the dark theme. A native
 *   control draws no border, so nothing else changes.
 * - Under the pointer the control gets darker, so the pointer rests on the copy too, which has no
 *   hover rules of Slack's left to answer it.
 *
 * A control Slack draws itself (`appearance: none`, as its checkbox) is left alone.
 */
export async function drawNativeControl(
  page: Page,
  { hovered, focused }: { hovered?: string; focused?: string },
): Promise<void> {
  await page.evaluate(releaseRing, focused);
  const center = await page.evaluate(nativeCenter, hovered);
  if (center) await page.mouse.move(center.x, center.y);
}

/** Runs in the page, so it must stay self-contained, as must the next. */
export function releaseRing(ref: string | undefined): boolean {
  const control = ref && document.querySelector<HTMLElement>(`[data-ref="${ref}"]`);
  if (!control || !control.matches('input:is([type="radio"], [type="checkbox"])')) return false;
  const { appearance, colorScheme, outlineColor, outlineStyle } = getComputedStyle(control);
  const macOS = colorScheme === "dark" ? "rgb(153, 200, 255)" : "rgb(0, 95, 204)";
  if (appearance === "none" || outlineStyle !== "auto" || outlineColor !== macOS) return false;
  control.style.outlineColor = "-webkit-focus-ring-color";
  for (const side of ["top", "right", "bottom", "left"])
    control.style.removeProperty(`border-${side}-color`);
  return true;
}

function nativeCenter(ref: string | undefined): { x: number; y: number } | undefined {
  const control = ref && document.querySelector(`[data-ref="${ref}"]`);
  if (!control || !control.matches('input:is([type="radio"], [type="checkbox"])')) return;
  if (getComputedStyle(control).appearance === "none") return;
  const { x, y, width, height } = control.getBoundingClientRect();
  return { x: x + width / 2, y: y + height / 2 };
}
