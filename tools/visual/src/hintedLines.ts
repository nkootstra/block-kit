import type { Page } from "playwright";

/**
 * Which boxes in the page draw their text on more than one line, as positions among the body's
 * elements. A box is what lays its text out: a text's nearest ancestor that isn't inline. The text
 * of a box includes that of the boxes inside it. Runs in the page through `page.evaluate`, so it
 * must stay self-contained.
 */
export function wrappedBoxes(): number[] {
  const all = [...document.body.querySelectorAll("*")];
  const boxes = new Set<Element>();
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    if (!/\S/.test(texts.currentNode.nodeValue ?? "")) continue;
    let box = texts.currentNode.parentElement;
    while (box && /^(inline|contents)$/.test(getComputedStyle(box).display))
      box = box.parentElement;
    if (box && box !== document.body) boxes.add(box);
  }
  const range = document.createRange();
  const wraps = (box: Element) => {
    let first: DOMRect | undefined;
    const inside = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
    while (inside.nextNode()) {
      if (!/\S/.test(inside.currentNode.nodeValue ?? "")) continue;
      range.selectNodeContents(inside.currentNode);
      for (const line of range.getClientRects()) {
        if (line.width === 0) continue;
        first ??= line;
        const middle = line.top + line.height / 2;
        if (middle < first.top || middle > first.bottom) return true;
      }
    }
    return false;
  };
  return [...boxes].filter(wraps).map((box) => all.indexOf(box));
}

/**
 * Keeps text on one line in `hinted` where the same reference draws it on one line in `plain`, a
 * page without font hinting, and returns how many boxes needed it.
 *
 * A reference's boxes have the widths macOS gave them. Linux's hinting makes text a fraction of a
 * pixel wider, so a label that filled its box wraps: "Your / App", and with it a tag's colored
 * background (extra/fidelity/rich-text-tag/default@mobile). Text that has several lines without
 * hinting too is Slack's own wrapping and is left alone, as is our rendering.
 */
export async function keepLines(hinted: Page, plain: Page): Promise<number> {
  const [here, slack] = await Promise.all([
    hinted.evaluate(wrappedBoxes),
    plain.evaluate(wrappedBoxes),
  ]);
  const onlyHinted = here.filter((box) => !slack.includes(box));
  await hinted.evaluate((boxes) => {
    const all = document.body.querySelectorAll<HTMLElement>("*");
    for (const box of boxes) all[box]!.style.setProperty("text-wrap-mode", "nowrap");
  }, onlyHinted);
  return onlyHinted.length;
}
