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
 * extra/section/cjk-text 0.08px wider. That alone moves the button and what shares its row, so there
 * a box may be off by as much as the label is. A label further off than half a pixel says nothing
 * about where its button's width came from, and allows nothing.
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
  /** The most a label may be off for its font to explain it. */
  const LIMIT = 0.5;
  /** How far the font of a label may move each box in its button's row sideways. */
  const moved = new Map<Element, number>();
  for (const label of document.body.querySelectorAll<HTMLElement>("button *")) {
    if (!label.style.width.endsWith("px") || !otherScript.test(label.textContent)) continue;
    const own = label.getAttribute("style")!;
    label.setAttribute("style", `${own};width:max-content`);
    const off = Math.abs(label.getBoundingClientRect().width - frozen.get(label)!.width);
    label.setAttribute("style", own);
    if (off > LIMIT) continue;
    // Up to the first box that holds other text as well: a section, with its text and its button.
    let around: HTMLElement = label.closest("button")!;
    while (around.textContent === label.textContent && around.parentElement !== document.body)
      around = around.parentElement!;
    for (const el of around.querySelectorAll("*")) moved.set(el, (moved.get(el) ?? 0) + off);
  }

  // The snapshot rounds a width up to 1/64px, and gives each item of a wrapping row 1/64px more.
  const inPlace = (el: Element) => {
    const [was, now] = [frozen.get(el as HTMLElement)!, el.getBoundingClientRect()];
    const sideways = 0.07 + (moved.get(el) ?? 0);
    return (
      (["x", "width"] as const).every((k) => Math.abs(now[k] - was[k]) < sideways) &&
      (["y", "height"] as const).every((k) => Math.abs(now[k] - was[k]) < 0.07)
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
