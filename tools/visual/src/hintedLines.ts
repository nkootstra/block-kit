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

/** A box turned on its side: its position among the body's elements and, in px, its sizes. */
interface Title {
  at: number;
  /** The width it has. */
  width: number;
  /** The width its text takes on one line. */
  text: number;
  /** How far from its left edge it turns. */
  pivot: number;
}

/**
 * The boxes with text in the page that `rotate` turns a quarter. Runs in the page through
 * `page.evaluate`, so it must stay self-contained.
 */
export function turnedTitles(): Title[] {
  return [...document.body.querySelectorAll<HTMLElement>("*")].flatMap((box, at) => {
    const style = getComputedStyle(box);
    if (!/^-?90deg$/.test(style.rotate) || !/\S/.test(box.textContent ?? "")) return [];
    const width = Number.parseFloat(style.width);
    const pivot = Number.parseFloat(style.transformOrigin);
    const own = box.getAttribute("style");
    box.style.width = "max-content";
    box.style.flexBasis = "auto";
    const text = Number.parseFloat(style.width);
    if (own === null) box.removeAttribute("style");
    else box.setAttribute("style", own);
    return [{ at, width, text, pivot }];
  });
}

/**
 * Gives a rotated title in `hinted` the width its text takes there and turns it around the middle
 * of that, and returns how many titles needed it. `plain` is the same reference in a page without
 * font hinting.
 *
 * A chart's axis title turns around its own middle, so its width decides where its first letter
 * lands. The reference keeps the width and middle macOS gave it, while hinted text has another
 * width, and ours turns around the middle of that: up to a pixel away
 * (catalog/data-visualization/line-negative-values@mobile). Only a title that without hinting
 * exactly fills its box and turns around its middle is refitted, so one that Slack sized or turned
 * differently is left alone, as is our rendering.
 */
export async function fitTitles(hinted: Page, plain: Page): Promise<number> {
  const [here, slack] = await Promise.all([
    hinted.evaluate(turnedTitles),
    plain.evaluate(turnedTitles),
  ]);
  // Layout works in 64ths of a pixel, and computed styles round those to six digits.
  const same = (a: number, b: number) => Math.abs(a - b) < 1 / 64;
  const misfits = here.filter((title) => {
    const live = slack.find((other) => other.at === title.at);
    return (
      live !== undefined &&
      same(live.width, live.text) &&
      same(live.pivot, live.width / 2) &&
      same(title.width, live.width) &&
      !same(title.text, title.width)
    );
  });
  await hinted.evaluate((titles) => {
    const all = document.body.querySelectorAll<HTMLElement>("*");
    for (const { at, text } of titles) {
      const { style } = all[at]!;
      const [, y] = getComputedStyle(all[at]!).transformOrigin.split(" ");
      style.width = `${text}px`;
      style.flexBasis = `${text}px`;
      style.transformOrigin = `50% ${y}`;
    }
  }, misfits);
  return misfits.length;
}
