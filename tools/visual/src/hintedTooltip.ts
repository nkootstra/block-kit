import type { Release } from "./hintedSizes";

/** How a tooltip was sized by its text and placed over its control, read from the reference. */
export interface TooltipRule {
  /** `center`: its middle over the control's. `end`: its right edge on the control's. */
  align: "center" | "end";
  /** What frees its width and lets its arrow follow it, for `releaseSizes`. */
  sizes: Release[];
}

/**
 * A selector for the control the reference's tooltip belongs to: the one that had the recorded input
 * (its `data-ref`), or else the only one Slack marked with its tooltip's id, as after recorded steps.
 * When Slack marked none, as for a link's card, or several, it is the one those steps left the pointer
 * on (`hoveredRef`). Undefined when nothing says. Runs in the page through `page.evaluate`, so it must stay
 * self-contained.
 */
export function tooltipControl([inputRef, hoveredRef]: readonly [
  inputRef?: string,
  hoveredRef?: string,
]): string | undefined {
  if (inputRef) return `[data-ref="${inputRef}"]`;
  const marked = '[aria-describedby^="sk-tooltip-"]';
  const controls = document.getElementById("sbk-reference")?.querySelectorAll(marked);
  if (controls?.length === 1) return marked;
  return hoveredRef && `[data-ref="${hoveredRef}"]`;
}

/**
 * The rule that sized and placed the reference's tooltip, or null when none explains it. `sizes`
 * are the boxes `contentSizes` found. Runs in a page without font hinting through `page.evaluate`,
 * so it must stay self-contained; it leaves the page as it was.
 *
 * As in hintedSizes.ts, this is read from the reference alone: nothing of ours is looked at. A
 * tooltip follows a rule only if, without hinting, all of these hold:
 *
 * - Its width is its text's: with it and the boxes in it free, nothing in it moves. A menu Slack
 *   gave a width shrinks to its longest item then. A card without an arrow may have a width of its
 *   own, such as a citation's 340px. It keeps that, and only its place follows its link, which moves
 *   with the text before it.
 * - Its arrow points at its middle, or, where it lines up with the control's right edge, stands at
 *   its own distance from the right.
 * - It stands where that puts it, on the whole pixel a snapshot records.
 *
 * Anything else stays frozen: a tooltip the window's edge pushed aside, a menu, a list as wide as
 * its field, a card lined up with the left of its link. An edge that pushed it by half a pixel or
 * less leaves it where the rule would, so with `room`, the window's edges as the meta records them
 * from December 2026, a tooltip within 10px of one stays frozen too.
 */
export function tooltipRule([control, sizes, room]: readonly [
  control: string | undefined,
  sizes: Release[],
  room?: { left: number; right: number },
]): TooltipRule | null {
  const root = document.getElementById("sbk-reference");
  const layers = document.querySelectorAll<HTMLElement>('[data-sbk-layer="popover"]');
  const tip = layers[0]?.firstElementChild as HTMLElement | null | undefined;
  const anchor = control && root?.querySelector(control);
  if (!root || !anchor || !tip?.style?.width.endsWith("px") || layers.length !== 1) return null;
  if (tip.contains(anchor) || !/\S/.test(tip.textContent)) return null;

  const all = [...document.body.querySelectorAll<HTMLElement>("*")];
  const parts = [tip, ...tip.querySelectorAll<HTMLElement>("*")];
  const boxes = () => parts.map((el) => el.getBoundingClientRect());
  const frozen = boxes();
  // The snapshot rounds a width up to 1/64px.
  const same = (a: number, b: number) => Math.abs(a - b) < 0.07;
  const inPlace = () =>
    boxes().every((now, i) =>
      (["x", "y", "width", "height"] as const).every((k) => same(now[k], frozen[i]![k])),
    );
  const before = parts.map((el) => el.getAttribute("style"));
  const add = (el: Element, css: string) =>
    el.setAttribute("style", `${el.getAttribute("style")};${css}`);
  const freed: Release[] = [];
  /** Frees a box if nothing in the tooltip moves by it. */
  const free = (el: HTMLElement, css: string) => {
    const own = el.getAttribute("style")!;
    add(el, css);
    const ok = inPlace();
    if (ok) freed.push({ at: all.indexOf(el), css });
    else el.setAttribute("style", own);
    return ok;
  };

  const box = frozen[0]!;
  const arrow = parts.find(
    (el) => getComputedStyle(el).position === "absolute" && !/\S/.test(el.textContent),
  );
  // Always in place, for an arrow at its own distance from the right edge.
  const centered = !arrow || free(arrow, "left:50%;right:auto");
  if (!centered) free(arrow, "left:auto");
  // contentSizes leaves a box without text frozen: an emoji's picture sits in one that fills the
  // tooltip. Freed while the tooltip isn't, it stays as wide only if it does.
  for (const el of [...tip.children] as HTMLElement[])
    if (el !== arrow && !/\S/.test(el.textContent) && getComputedStyle(el).display === "block")
      free(el, "width:auto");
  for (const { at, css } of sizes) if (tip.contains(all[at]!)) add(all[at]!, css);
  const byText = free(tip, "width:max-content");
  parts.forEach((el, i) => {
    if (before[i] !== null) el.setAttribute("style", before[i]!);
  });
  // Only a card keeps a width of its own: a tooltip has an arrow, which would have to follow it.
  if (!byText && arrow) return null;

  const { x } = root.getBoundingClientRect();
  if (room && (box.x - x - room.left < 10 || room.right - (box.right - x) < 10)) return null;
  const over = anchor.getBoundingClientRect();
  const exact = centered ? over.x + (over.width - box.width) / 2 : over.right - box.width;
  // Half a pixel of rounding, and the 1/64px.
  if (Math.abs(exact - box.x) > 0.57) return null;
  // As wide as its control, it lines up with the edges as much as with the middle: a field's list.
  if (!byText && Math.abs(over.width - box.width) < 1.2) return null;
  return { align: centered ? "center" : "end", sizes: byText ? freed : [] };
}

/**
 * Places the reference's tooltip by its rule once its sizes are free, in the same reference with
 * font hinting. Runs in the page through `page.evaluate`, so it must stay self-contained.
 *
 * Slack measures a tooltip's text, then places it. Hinted, "Remove" makes it 71px wide where macOS
 * made it 70.625px, so with the frozen width its arrow stood a fraction of a pixel, and with a
 * longer label its text up to 2px, beside ours. Paddings, font size, height, the gap to the control
 * and the arrow's own size and offset stay as recorded.
 */
export function placeTooltip([align, selector]: readonly [
  align: TooltipRule["align"],
  selector: string,
]): void {
  const root = document.getElementById("sbk-reference")!;
  const layer = document.querySelector<HTMLElement>('[data-sbk-layer="popover"]')!;
  const { width } = layer.firstElementChild!.getBoundingClientRect();
  const control = root.querySelector(selector)!.getBoundingClientRect();
  const exact =
    align === "center" ? control.x + (control.width - width) / 2 : control.right - width;
  const left = Math.round(exact - root.getBoundingClientRect().x);
  layer.style.left = `${left}px`;
  // snapshot.js pads the page for a layer that sticks out to the left of the message.
  const padding = Number.parseFloat(getComputedStyle(document.body).paddingLeft);
  document.body.style.paddingLeft = `${Math.max(padding, -left)}px`;
}
