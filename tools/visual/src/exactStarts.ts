/**
 * Takes back the 1/64px a frozen width was rounded up by, where that moved the box after it.
 *
 * References are captured on a screen with two device pixels to a CSS pixel, where Chromium lays
 * out in 1/128px. A width that ends on half of a 1/64px unit can't be laid out on the comparison's
 * own screen, so snapshot.js froze it half a unit too wide. Two of those make a full row a unit
 * longer than its parent, and what stands after the first starts 1/64px late: the label of such a
 * button in a section (catalog/section/multi-static-select).
 *
 * The exact width is in the reference: `transform-origin` is half of it, and later captures write
 * it down (`data-sbk-width`). Only a box whose own exact width ends on a half is narrowed, and only
 * where Chromium gives it the whole unit below that on this screen too: where it fills what the
 * other boxes in its row leave. Those are sized by their content, which Chromium rounds up, here as
 * in the frozen widths, so the row sticks out of its parent by exactly the halves they were rounded
 * up by. That is what the box gives back.
 *
 * Everything else keeps its frozen width: a row with room to spare, a table's cells, a row whose
 * text would break differently, and one with two such boxes, where nothing tells which one was
 * rounded (the columns of catalog/reference/fallback-canary). Returns how many boxes it narrowed.
 * Runs in the page through `page.evaluate`, so it must stay self-contained.
 */
export function exactStarts(): number {
  const UNIT = 64;
  const px = (value: string) => Number.parseFloat(value) || 0;
  const widthOf = (el: Element) => el.getBoundingClientRect().width;
  const sized = (el: HTMLElement) => Boolean(el.style?.width.endsWith("px"));

  const endsOnHalf = (el: HTMLElement) => {
    if (!sized(el)) return false;
    const middle = px(getComputedStyle(el).transformOrigin);
    // The origin is printed to six digits: from 1000px up they don't tell a half from a whole.
    if (!el.dataset.sbkWidth && middle >= 1000) return false;
    const exact = el.dataset.sbkWidth ? Number(el.dataset.sbkWidth) : middle * 2;
    return Math.abs((widthOf(el) - exact) * UNIT - 0.5) < 0.2;
  };
  /** Whether the box is as wide as what it holds, without the frozen widths in it. */
  const fitsContent = (el: HTMLElement) => {
    const parts = [el, ...el.querySelectorAll<HTMLElement>("*")].filter(sized);
    const styles = parts.map((part) => part.getAttribute("style")!);
    const width = widthOf(el);
    for (const part of parts) part.style.width = part.style.flexBasis = "auto";
    el.style.width = "max-content";
    const own = widthOf(el);
    parts.forEach((part, i) => part.setAttribute("style", styles[i]!));
    return Math.abs(own - width) * UNIT < 1.1;
  };
  const narrow = (el: HTMLElement, units: number) => {
    // The attribute, not `el.style`, which reads sizes back rounded to six digits.
    const frozen = /(?:^|;)\s*width:\s*([\d.]+)px/.exec(el.getAttribute("style")!)![1]!;
    const width = `${Number(frozen) - units / UNIT}px`;
    el.style.width = width;
    if (el.style.flexBasis.endsWith("px")) el.style.flexBasis = width;
  };

  let narrowed = 0;
  for (const row of document.body.querySelectorAll<HTMLElement>("*")) {
    const style = getComputedStyle(row);
    const { display, flexDirection, justifyContent } = style;
    // A row packed from its middle or its end moves by what is left over: rowAllowance.ts.
    // Computed `flex-start` reads back as `flow-start`.
    if (!display.endsWith("flex") || flexDirection !== "row") continue;
    if (!/^(normal|start|left|flex-start|flow-start|space-between)$/.test(justifyContent)) continue;
    const items = ([...row.children] as HTMLElement[]).filter(
      (item) =>
        item.style &&
        widthOf(item) > 0 &&
        !/^(absolute|fixed)$/.test(getComputedStyle(item).position),
    );
    const halves = items.filter(endsOnHalf);
    if (halves.length < 2) continue;

    const last = items.at(-1)!;
    const end =
      row.getBoundingClientRect().right - px(style.paddingRight) - px(style.borderRightWidth);
    const excess =
      (last.getBoundingClientRect().right + px(getComputedStyle(last).marginRight) - end) * UNIT;
    if (Math.abs(excess - halves.length / 2) > 0.1) continue;
    const fillers = halves.filter((item) => !fitsContent(item));
    if (fillers.length !== 1) continue;

    const frozen = items.map((item) => item.getAttribute("style")!);
    const lines = () => items.map((item) => `${item.offsetTop} ${item.scrollHeight}`).join();
    const before = lines();
    narrow(fillers[0]!, Math.round(excess));
    if (lines() === before) narrowed++;
    else items.forEach((item, i) => item.setAttribute("style", frozen[i]!));
  }
  return narrowed;
}
