import type { Page } from "playwright";
import { type Release, releaseSizes } from "./hintedSizes";

/**
 * How many lines the text of each box in the page takes, by the box's position among the body's
 * elements. A box is what lays its text out: a text's nearest ancestor that isn't inline. Runs in
 * the page through `page.evaluate`, so it must stay self-contained.
 */
export function lineCounts(): [number, number][] {
  const all = [...document.body.querySelectorAll("*")];
  const lines = new Map<Element, DOMRect[]>();
  const range = document.createRange();
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    if (!/\S/.test(texts.currentNode.nodeValue ?? "")) continue;
    let box = texts.currentNode.parentElement!;
    while (/^(inline|contents)$/.test(getComputedStyle(box).display)) box = box.parentElement!;
    const found = lines.get(box) ?? [];
    lines.set(box, found);
    range.selectNodeContents(texts.currentNode);
    for (const rect of range.getClientRects()) {
      const middle = rect.top + rect.height / 2;
      if (rect.width > 0 && !found.some((line) => middle > line.top && middle < line.bottom))
        found.push(rect);
    }
  }
  return [...lines].map(([box, found]) => [all.indexOf(box), found.length]);
}

/**
 * Of the boxes at the positions `from` and the boxes around them, those whose frozen height is only
 * the height of what they hold, and the styles that let them follow it. Runs in a page without font
 * hinting through `page.evaluate`, so it must stay self-contained; it leaves the page as it was.
 *
 * As with widths (hintedSizes.ts), that is read from the reference alone: without its frozen height
 * nothing in the page may move or change size here, where text breaks where it did on macOS. A box
 * Slack gave another height moves, and stays frozen. So does a layer over the message, whose place
 * was measured along with its height.
 */
export function contentHeights(from: number[]): Release[] {
  const all = [...document.body.querySelectorAll<HTMLElement>("*")];
  const before = all.map((el) => el.getAttribute("style"));
  const frozen = all.map((el) => el.getBoundingClientRect());
  const inPlace = () =>
    all.every((el, i) => {
      const [was, now] = [frozen[i]!, el.getBoundingClientRect()];
      return (["x", "y", "width", "height"] as const).every(
        (k) => Math.abs(now[k] - was[k]) < 0.07,
      );
    });
  const around = new Set<HTMLElement>();
  for (const at of from)
    for (
      let el: HTMLElement | null = all[at]!;
      el && !el.matches("#sbk-reference, [data-sbk-layer], body");
      el = el.parentElement
    )
      around.add(el);
  const released: Release[] = [];
  // Innermost first, so that a box is judged with the boxes in it already free.
  for (const el of all.toReversed()) {
    if (!around.has(el) || !el.style.height.endsWith("px")) continue;
    if (el.closest("[data-sbk-layer]")) continue;
    // In a column, the height is frozen as the item's basis as well.
    const { display, flexDirection } = getComputedStyle(el.parentElement!);
    const inColumn = display.endsWith("flex") && flexDirection.startsWith("column");
    const css = inColumn ? "height:auto;flex-basis:auto" : "height:auto";
    const own = el.getAttribute("style")!;
    el.setAttribute("style", `${own};${css}`);
    if (inPlace()) released.push({ at: all.indexOf(el), css });
    else el.setAttribute("style", own);
  }
  all.forEach((el, i) => {
    if (before[i] !== null) el.setAttribute("style", before[i]!);
  });
  return released;
}

/**
 * Makes room in `hinted` for text that takes more or fewer lines there than the same reference's
 * takes in `plain`, a page without font hinting, and returns how many texts did.
 *
 * Hinted text is up to a few pixels wider or narrower than on macOS, so a long label can take an
 * eighth line. The reference keeps the height macOS gave its seven, and the field under it stays
 * where it was, over the label's last line and a line above ours
 * (extra/fidelity/input/long-content@mobile). Only the boxes around such a text are looked at.
 */
export async function fitHeights(hinted: Page, plain: Page): Promise<number> {
  const [here, slack] = await Promise.all([
    hinted.evaluate(lineCounts),
    plain.evaluate(lineCounts),
  ]);
  const lines = new Map(slack);
  const changed = here.filter(([at, count]) => lines.get(at) !== count).map(([at]) => at);
  if (changed.length > 0) await releaseSizes(hinted, await plain.evaluate(contentHeights, changed));
  return changed.length;
}
