import type { Page } from "playwright";

/** What gives a box its own size back: its position among the body's elements, and the styles. */
export interface Release {
  at: number;
  css: string;
}

/**
 * The boxes in the page whose frozen width is only the width of their text, and the styles that let
 * them follow it. Runs in a page without font hinting through `page.evaluate`, so it must stay
 * self-contained; it leaves the page as it was.
 *
 * A snapshot freezes the width macOS gave every box, whether Slack set it or the text did. A box is
 * taken to follow its text when, without its frozen width, neither it nor its children move or
 * change size here, where text has the width it had on macOS. That is a fact about the reference
 * alone: nothing of ours is looked at. A box Slack gave another width than its text moves, and
 * stays frozen, and so do its paddings, borders, gaps and least width in every case.
 *
 * A button's label in Arabic, Japanese or another script Slack-Lato doesn't have is drawn by the
 * system's font, which isn't the one it had on macOS: Linux makes the label of
 * extra/section/cjk-text 0.08px wider. Such a button may be off by as much as its own label is, if
 * that is at most 1/8px: further off says nothing about where its width came from. The boxes in its
 * row may stand aside by what all those labels add up to, if that is at most half a pixel, and one
 * that fills the row may be narrower or wider by it. Any other box has to keep its own width, so one
 * Slack set beside such buttons stays as frozen.
 *
 * Boxes come innermost first, so that one is judged with the boxes in it already free. Two kinds of
 * box stay frozen: one without text, and the outermost of the message and of a layer over it, whose
 * place was measured along with their width.
 */
export function contentSizes(): Release[] {
  const all = [...document.body.querySelectorAll<HTMLElement>("*")];
  const before = all.map((el) => el.getAttribute("style"));
  const frozen = new Map(all.map((el) => [el, el.getBoundingClientRect()]));

  const otherScript =
    /[^\P{L}\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}]/u;
  /** The most the font explains of one label, and of all of them in a row. */
  const LABEL = 1 / 8;
  const ROW = 1 / 2;
  /** How far the fonts of labels may move a box sideways, and how much they may widen it. */
  const shift = new Map<Element, number>();
  const growth = new Map<Element, number>();
  for (const button of document.body.querySelectorAll<HTMLElement>("button")) {
    const text = button.textContent;
    if (!otherScript.test(text)) continue;
    // A label in a label is the same text, so the button is off by the most any of them is.
    let off = 0;
    for (const label of button.querySelectorAll<HTMLElement>("*")) {
      if (!label.style?.width.endsWith("px") || label.textContent !== text) continue;
      const own = label.getAttribute("style")!;
      label.setAttribute("style", `${own};width:max-content`);
      off = Math.max(off, Math.abs(label.getBoundingClientRect().width - frozen.get(label)!.width));
      label.setAttribute("style", own);
    }
    if (off === 0 || off > LABEL) continue;
    // Up to the first box that holds other text as well: a section, with its text and its button.
    let inner: HTMLElement = button;
    while (
      inner.parentElement!.textContent === text &&
      inner.parentElement!.parentElement !== document.body
    )
      inner = inner.parentElement!;
    for (const el of [inner, ...inner.querySelectorAll("*")]) growth.set(el, off);
    for (const el of inner.parentElement!.querySelectorAll("*"))
      shift.set(el, (shift.get(el) ?? 0) + off);
  }
  const shiftOf = (el: Element) => {
    const sum = shift.get(el) ?? 0;
    return sum > ROW ? 0 : sum;
  };

  /** Whether a box is as wide as the room its parent has for it. */
  const fills = (el: Element) => {
    const parent = el.parentElement!;
    const { paddingLeft, paddingRight, borderLeftWidth, borderRightWidth, columnGap } =
      getComputedStyle(parent);
    const px = (value: string) => Number.parseFloat(value) || 0;
    const outer = (item: Element) => {
      const { marginLeft, marginRight } = getComputedStyle(item);
      return item.getBoundingClientRect().width + px(marginLeft) + px(marginRight);
    };
    const room =
      parent.getBoundingClientRect().width -
      [paddingLeft, paddingRight, borderLeftWidth, borderRightWidth].reduce((n, v) => n + px(v), 0);
    const { display, flexDirection } = getComputedStyle(parent);
    const items =
      display.endsWith("flex") && flexDirection.startsWith("row") ? [...parent.children] : [el];
    const taken = items.reduce((n, item) => n + outer(item), px(columnGap) * (items.length - 1));
    return Math.abs(taken - room) < 0.03;
  };
  // Judged as frozen too: one Slack left a fraction of a pixel short would fill once let go.
  const fillers = new Set([...shift.keys()].filter((el) => !el.closest("button") && fills(el)));
  // The snapshot rounds a width up to 1/64px, and gives each item of a wrapping row 1/64px more.
  const ROUNDING = 0.07;
  const inPlace = (el: Element) => {
    const [was, now] = [frozen.get(el as HTMLElement)!, el.getBoundingClientRect()];
    const off = (k: "x" | "y" | "width" | "height") => Math.abs(now[k] - was[k]);
    if (off("y") >= ROUNDING || off("height") >= ROUNDING) return false;
    if (off("x") >= ROUNDING + shiftOf(el)) return false;
    const width = off("width");
    return (
      width < ROUNDING + (growth.get(el) ?? 0) ||
      (width < ROUNDING + shiftOf(el) && fillers.has(el) && fills(el))
    );
  };
  const released: Release[] = [];
  const release = (els: HTMLElement[], css: string) => {
    const own = els.map((el) => el.getAttribute("style")!);
    els.forEach((el, i) => el.setAttribute("style", `${own[i]};${css}`));
    const same = els.every((el) => inPlace(el) && [...el.children].every(inPlace));
    if (same) released.push(...els.map((el) => ({ at: all.indexOf(el), css })));
    else els.forEach((el, i) => el.setAttribute("style", own[i]!));
    return same;
  };

  // An automatic margin is recorded as the room it took. It has the fraction of a pixel that the text
  // beside it left of a whole number, which no margin Slack wrote in its CSS has.
  // It goes first: with that room frozen, the box around it looks sized by its text, and isn't.
  const whole = (px: number) => Math.abs(px - Math.round(px)) < 0.03;
  for (const el of all) {
    const margin = Number.parseFloat(el.style?.marginLeft);
    if (!(margin > 0) || whole(margin * 2)) continue;
    const { display: around, flexDirection } = getComputedStyle(el.parentElement!);
    if (!around.endsWith("flex") || flexDirection !== "row") continue;
    const widths = [...el.parentElement!.children].map(
      (item) => frozen.get(item as HTMLElement)!.width,
    );
    if (whole(widths.reduce((sum, width) => sum + width, margin)))
      release([el], "margin-left:auto");
  }

  const CONTENT = "width:max-content;flex-basis:auto";
  const REST = "width:auto;flex:1 1 0";
  for (const el of all.toReversed()) {
    if (!el.style?.width.endsWith("px") || !/\S/.test(el.textContent)) continue;
    const parent = el.parentElement!;
    if (parent.matches("#sbk-reference, [data-sbk-layer]")) continue;
    const { display } = getComputedStyle(el);
    if (display === "table") {
      // Its columns share one width, so they are only free together.
      const parts = [...el.querySelectorAll<HTMLElement>("*")].filter(
        (part) => part.style?.width && getComputedStyle(part).display.startsWith("table"),
      );
      if (!release([el, ...parts], "width:auto")) release(parts, "width:auto");
    }
    if (/^(inline|contents|none)$|^table/.test(display)) continue;
    // A grid's columns are frozen as well: the key in a list's highlighted row has one, as wide as
    // "Enter". Freed before the box is, a column Slack gave a width shows in the box's own width.
    if (display.endsWith("grid") && /^[\d.]+px$/.test(el.style.gridTemplateColumns))
      release([el], "grid-template-columns:auto");
    // A box that fills its room fits its text too while that is frozen, so filling is tried first
    // wherever a box usually fills: outside a row, and alone in one.
    const { display: around, flexDirection } = getComputedStyle(parent);
    const inRow = around.endsWith("flex") && flexDirection.startsWith("row");
    const alone = [...parent.children].every(
      (other) => other === el || !frozen.get(other as HTMLElement)!.width,
    );
    // `width:100%` for a box that fills a column whose items don't stretch by themselves.
    const tries = !inRow
      ? ["width:auto", CONTENT, "width:100%"]
      : alone
        ? [REST, CONTENT]
        : [CONTENT, REST];
    tries.some((css) => release([el], css));
  }
  // Each step looked no further than a box's children: if anything else moved, free nothing.
  const steady = all.every(inPlace);
  all.forEach((el, i) => {
    if (before[i] !== null) el.setAttribute("style", before[i]!);
  });
  return steady ? released : [];
}

/**
 * Lets the boxes `contentSizes` found follow their text in `hinted`, the same reference in a page
 * with font hinting.
 *
 * Hinted text on Linux is up to a few pixels wider or narrower than on macOS, and ours sizes its
 * boxes to it. With the width macOS gave them, an app's name keeps 62.06px where ours takes 63px,
 * and the APP badge and time after it stand a pixel to the left of ours, on every message.
 */
export async function releaseSizes(hinted: Page, sizes: Release[]): Promise<void> {
  await hinted.evaluate((boxes) => {
    const all = document.body.querySelectorAll("*");
    for (const { at, css } of boxes)
      all[at]!.setAttribute("style", `${all[at]!.getAttribute("style")};${css}`);
  }, sizes);
}
