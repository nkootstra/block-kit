export function exactStarts(): number {
  const UNIT = 64;
  const px = (value: string) => Number.parseFloat(value) || 0;
  const widthOf = (el: Element) => el.getBoundingClientRect().width;
  const halved = (el: HTMLElement) => {
    if (!el.style?.width.endsWith("px")) return false;
    const middle = px(getComputedStyle(el).transformOrigin);
    // It is printed to six digits: from 1000px up they don't tell half a unit from a whole one.
    return middle < 1000 && Math.abs((widthOf(el) - middle * 2) * UNIT - 0.5) < 0.2;
  };
  const frozenWidth = (el: HTMLElement) =>
    Number(/(?:^|;)\s*width:\s*([\d.]+)px/.exec(el.getAttribute("style")!)![1]);
  const narrow = (el: HTMLElement) => {
    // The attribute, not `el.style`, which reads sizes back rounded to six digits.
    const width = `${frozenWidth(el) - 1 / UNIT}px`;
    el.style.width = width;
    if (el.style.flexBasis.endsWith("px")) el.style.flexBasis = width;
  };
  const fitsText = (el: HTMLElement) => {
    const parts = [el, ...el.querySelectorAll<HTMLElement>("*")].filter((part) =>
      part.style?.width.endsWith("px"),
    );
    const [styles, width] = [parts.map((part) => part.getAttribute("style")!), widthOf(el)];
    for (const part of parts) part.style.width = part.style.flexBasis = "auto";
    el.style.width = "max-content";
    const own = widthOf(el);
    parts.forEach((part, i) => part.setAttribute("style", styles[i]!));
    return Math.abs(own - width) * UNIT < 1.1;
  };
  let narrowed = 0;
  for (const row of document.body.querySelectorAll<HTMLElement>("*")) {
    const style = getComputedStyle(row);
    const items = ([...row.children] as HTMLElement[]).filter(
      (item) =>
        item.style && !/^(absolute|fixed)$/.test(getComputedStyle(item).position) && widthOf(item),
    );
    if (style.display === "table-row") {
      let half = false;
      for (const item of items) if (halved(item)) { if (!half) { narrow(item); narrowed++; } half = !half; }
      continue;
    }
    if (!style.display.endsWith("flex") || style.flexDirection !== "row" || items.length < 2) continue;
    if (!/^(normal|start|left|flex-start|flow-start|space-between)$/.test(style.justifyContent)) continue;
    const room = row.getBoundingClientRect().right - px(style.borderRightWidth) - px(style.paddingRight);
    const last = items.at(-1)!;
    const over = () => (last.getBoundingClientRect().right + px(getComputedStyle(last).marginRight) - room) * UNIT;
    const boxes = items.filter(halved);
    const spare = items.filter((item) => getComputedStyle(item).flexWrap !== "nowrap").reduce((n, item) => n + item.children.length, 0);
    if (over() > boxes.length + spare + 0.1) continue;
    const before = items.map((item) => item.getAttribute("style")!);
    const lines = () => items.map((item) => [item.offsetTop, item.scrollHeight].join()).join(";");
    const drawn = lines();
    let count = 0;
    for (const item of boxes) {
      if (over() < 0.9) break;
      if (fitsText(item)) continue;
      narrow(item);
      count++;
    }
    if (lines() !== drawn) items.forEach((item, i) => item.setAttribute("style", before[i]!));
    else narrowed += count;
  }
  return narrowed;
}
