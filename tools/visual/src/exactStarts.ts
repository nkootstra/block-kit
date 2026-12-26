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
 * A table's columns are as wide as their text, which rounds up here as well, so they mostly come out
 * as frozen. Not where the text is a hair narrower here: Linux can draw a 15px emoji 14.998px wide
 * but not 15 (emojiWidth.ts), and then a column that ends on a half comes out a unit narrower, in
 * ours too (extra/fidelity/table/typed-emoji). The table is laid out again without its frozen
 * widths, and gets the widths it has then if every column is as frozen or, ending on a half, one
 * unit narrower. A table that is wider than its place, with columns that wrap, is laid out as narrow
 * as it goes (extra/fidelity/table/long-content); there the last column may be a unit off, as nothing
 * starts after it. One with any other column has widths of Slack's own, and keeps all of them.
 *
 * A table stretched to fill its place (a table's full view) shares the rest of the width among its
 * columns by how wide their text is. The half unit a text is wider here grows with that: stretched
 * from 223px to 1224px, the second column starts 2/64px later, and in Slack's own page as well
 * (extra/fidelity/table/rows-30@full-table, measured in the Builder at one and at two device
 * pixels). Its columns get the widths the reference's own table has here, if none is further from
 * the frozen one than the stretch makes of half a unit, and a unit of rounding on each screen.
 *
 * Everything else keeps its frozen width: a row with room to spare, a row whose text would break
 * differently, and one with two such boxes, where nothing tells which one was rounded (the columns
 * of catalog/reference/fallback-canary). Returns how many boxes and columns it changed.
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

  /**
   * Gives the columns of a stretched table the widths they have here, and returns how many changed,
   * or undefined where the table isn't stretched.
   */
  const stretch = (table: HTMLTableElement): number | undefined => {
    const cells = [...table.rows].flatMap((row) => [...row.cells]);
    if (!sized(table) || !cells.every((cell) => cell.colSpan === 1 && sized(cell))) return;
    const parts = [table, ...table.querySelectorAll<HTMLElement>("thead,tbody,tr,th,td")];
    const styles = parts.map((part) => part.getAttribute("style")!);
    const restore = () => parts.forEach((part, i) => part.setAttribute("style", styles[i]!));
    const tall = () => [...table.rows].map((row) => row.getBoundingClientRect().height).join();
    // As written, not as laid out: cells that are a unit too wide together are squeezed.
    const frozen = cells.map((cell) => px(cell.style.width));
    const before = tall();
    const width = widthOf(table);
    for (const part of parts) if (part !== table) part.style.width = "auto";
    const own = cells.map(widthOf);
    table.style.width = "max-content";
    const natural = widthOf(table);
    restore();
    // Not by rounding alone, up to a unit for each column.
    if ((width - natural) * UNIT <= table.rows[0]!.cells.length) return;
    const times = width / natural;
    const off = own.map((is, i) => Math.abs(is - frozen[i]!) * UNIT);
    if (off.some((units) => units > times / 2 + 2)) return 0;
    cells.forEach((cell, i) => (cell.style.width = `${own[i]!}px`));
    if (tall() === before && cells.every((cell, i) => Math.abs(widthOf(cell) - own[i]!) < 0.001))
      return new Set(cells.filter((_, i) => off[i]! > 0.5).map((cell) => cell.cellIndex)).size;
    restore();
    return 0;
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

  for (const table of document.body.querySelectorAll<HTMLTableElement>("table")) {
    const stretched = stretch(table);
    if (stretched !== undefined) {
      narrowed += stretched;
      continue;
    }
    const rows = [...table.rows];
    const cells = rows.flatMap((row) => [...row.cells]).filter((cell) => cell.colSpan === 1);
    if (!cells.some(endsOnHalf)) continue;
    const parts = [table, ...table.querySelectorAll<HTMLElement>("*")].filter(sized);
    const styles = parts.map((part) => part.getAttribute("style")!);
    const heights = () => rows.map((row) => row.getBoundingClientRect().height).join();
    const [frozen, tall] = [cells.map(widthOf), heights()];
    const half = cells.map(endsOnHalf);
    /** The widths the columns have by themselves, and how many units narrower that is. */
    const layOut = (width: "max-content" | "min-content") => {
      for (const part of parts) part.style.width = part.style.flexBasis = "auto";
      table.style.width = width;
      const own = cells.map(widthOf);
      const tableOwn = widthOf(table);
      parts.forEach((part, i) => part.setAttribute("style", styles[i]!));
      return { own, tableOwn, over: own.map((is, i) => (frozen[i]! - is) * UNIT) };
    };
    // 0 where a column is as wide as frozen, 1 where its half isn't rounded up here.
    const explains = (units: number, i: number) =>
      Math.abs(units) < 0.1 || (half[i]! && Math.abs(units - 1) < 0.1);

    let { own, tableOwn, over } = layOut("max-content");
    if (!over.every(explains)) {
      // One wider than its place, with columns that wrap: as narrow as its longest words. Nothing
      // starts after the last column, so it may be a unit off, and it ends where it did.
      ({ own, tableOwn, over } = layOut("min-content"));
      const last = cells.map((cell) => !cell.nextElementSibling);
      if (!over.every((units, i) => explains(units, i) || (last[i]! && Math.abs(units) < 1.1)))
        continue;
      own = own.map((is, i) => {
        if (!last[i]) return is;
        const given = cells.filter((_, n) => over[n]! > 0.5 && !last[n]);
        const before = given.filter((cell) => cell.parentElement === cells[i]!.parentElement);
        return frozen[i]! + before.length / UNIT;
      });
      over = over.map((units, i) => (last[i] ? 0 : units));
      tableOwn = widthOf(table);
    }
    if (over.every((units) => units < 0.5)) continue;
    cells.forEach((cell, i) => (cell.style.width = `${own[i]!}px`));
    if (sized(table)) table.style.width = `${tableOwn}px`;
    if (heights() === tall && cells.every((cell, i) => Math.abs(widthOf(cell) - own[i]!) < 0.001))
      narrowed += new Set(cells.filter((_, i) => over[i]! > 0.5).map((cell) => cell.cellIndex))
        .size;
    else parts.forEach((part, i) => part.setAttribute("style", styles[i]!));
  }
  return narrowed;
}
