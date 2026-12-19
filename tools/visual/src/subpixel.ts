/**
 * Both sides of a comparison render in the same Chromium, which snaps borders and glyphs to whole
 * pixels from where each box lands. A reference's root and ours can start at different fractions
 * of a pixel (a dialog Slack drew 166.5px tall, centred on a whole pixel, while ours is centred in
 * our window and starts at .75), so identical layouts snap to opposite pixels and the images
 * differ by a pixel row along every edge. compare.ts moves our root by less than a pixel, so it
 * starts at the same fraction as the reference's root; nothing inside it moves relative to it,
 * nothing is scaled, and no element is nudged on its own.
 */

/** A root's top-left corner in the page, in CSS pixels. */
export interface Origin {
  x: number;
  y: number;
}

/**
 * How far to move a coordinate (`ours`) so it has the same fraction of a pixel as `reference`:
 * the smallest such move, so in (-0.5, 0.5]. Zero when they already agree.
 */
export function subpixelShift(reference: number, ours: number): number {
  const fraction = (n: number) => n - Math.floor(n);
  let shift = fraction(reference) - fraction(ours);
  if (shift > 0.5) shift -= 1;
  if (shift <= -0.5) shift += 1;
  // Below a 64th of a pixel (Chromium's layout unit) the two already land on the same pixels.
  return Math.abs(shift) < 1 / 64 ? 0 : shift;
}

/**
 * The top-left corner of the first element `selector` matches. Runs in the page through
 * `page.evaluate`, so it must stay self-contained.
 */
export function rootOrigin(selector: string): Origin {
  const root = document.querySelector(selector);
  if (!root) throw new Error(`no element matches ${selector}`);
  const { x, y } = root.getBoundingClientRect();
  return { x, y };
}

/**
 * Moves the first element `selector` matches by `dx`, `dy` CSS pixels through its `left` and
 * `top`, positioning it relatively if it isn't positioned yet, so it moves without changing the
 * layout around it or inside it. Returns where it starts afterwards. Runs in the page through
 * `page.evaluate`, so it must stay self-contained.
 *
 * Only the first match moves, as `rootOrigin` measures only the first: every fixture has one
 * root. A selector list matching two sibling roots would leave the second where it was, up to
 * half a pixel off the first.
 */
export function moveRoot([selector, dx, dy]: [string, number, number]): Origin {
  const root = document.querySelector<HTMLElement>(selector);
  if (!root) throw new Error(`no element matches ${selector}`);
  const style = getComputedStyle(root);
  if (style.position === "static") root.style.position = "relative";
  const offset = (value: string) => (value === "auto" ? 0 : Number.parseFloat(value) || 0);
  root.style.left = `${offset(style.left) + dx}px`;
  root.style.top = `${offset(style.top) + dy}px`;
  const { x, y } = root.getBoundingClientRect();
  return { x, y };
}

/** What alignRoot needs of a page: running a function in it, as Playwright's Page does. */
interface Evaluates {
  evaluate<R, A>(fn: (arg: A) => R, arg: A): Promise<R>;
}

/**
 * Moves our root (the first element `selector` matches) so it starts at the same fraction of a
 * pixel as the reference's root at `reference`. Anything else the selector matches stays where it
 * is: our popovers sit on whole pixels, as Slack's do, so a dialog centred on a half pixel had its
 * list half a pixel off it until the dialog moved onto the reference's whole pixel
 * (contexts/multi_static_select/accessory@open-hover-option-1). Returns the move.
 */
export async function alignRoot(
  page: Evaluates,
  selector: string,
  reference: Origin,
): Promise<{ dx: number; dy: number }> {
  const ours = await page.evaluate(rootOrigin, selector);
  const dx = subpixelShift(reference.x, ours.x);
  const dy = subpixelShift(reference.y, ours.y);
  if (dx || dy) await page.evaluate(moveRoot, [selector, dx, dy] as [string, number, number]);
  return { dx, dy };
}
