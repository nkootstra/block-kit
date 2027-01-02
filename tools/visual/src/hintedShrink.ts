import type { Release } from "./hintedSizes";

/**
 * The columns that Slack's page shrank to fit their row, and the styles that let them shrink again
 * around the text they have with font hinting. `sizes` are the boxes `contentSizes` found
 * (hintedSizes.ts). Runs in the page without font hinting through `page.evaluate`, so it must stay
 * self-contained; it leaves the page as it was.
 *
 * In catalog/reference/fallback-canary two columns ask for the whole row and a third for the width
 * of its text, and all three shrink by the same share. Hinting makes that text 2px narrower, which
 * moves the third column by 0.67px in ours, while the recorded widths stay. `contentSizes` can't
 * free these columns: none is as wide as its text, and each depends on the others.
 *
 * The recording has the widths the columns ended up with, not what they shrank from, so that is
 * tried: a column narrower than its text started at the width of that text, and any other, or one
 * whose text is wider than the row, at the width of the row. The columns are freed only if they
 * then all shrink to their recorded widths, and nothing in the page moves by 0.07px, as for
 * `contentSizes`. Nothing of ours is looked at.
 *
 * At least two columns have to have shrunk, to different widths. Text that fills what a fixed box
 * leaves, or columns that share a row evenly, can come out the same way without having shrunk. So can
 * a select or time picker of 190px beside a section's text, where a least width stops it or the
 * numbers happen to fit (catalog/section/timepicker@mobile). So no least width may have stopped a
 * column, and none may be exactly as wide as what it holds.
 */
export function shrunkColumns(sizes: Release[]): Release[] {
  const TOLERANCE = 0.07;
  const all = [...document.body.querySelectorAll<HTMLElement>("*")];
  const before = all.map((el) => el.getAttribute("style"));
  const recorded = new Set(all.filter((el) => el.style?.width.endsWith("px")));
  const add = (el: HTMLElement, css: string) =>
    el.setAttribute("style", `${el.getAttribute("style")};${css}`);
  for (const { at, css } of sizes) add(all[at]!, css);
  const placed = all.map((el) => el.getBoundingClientRect());
  const inPlace = () =>
    all.every((el, i) => {
      const [was, now] = [placed[i]!, el.getBoundingClientRect()];
      return (["x", "y", "width", "height"] as const).every(
        (k) => Math.abs(now[k] - was[k]) < TOLERANCE,
      );
    });

  const released: Release[] = [];
  for (const row of all) {
    const { display, flexDirection, flexWrap } = getComputedStyle(row);
    if (!display.endsWith("flex") || flexDirection !== "row" || flexWrap !== "nowrap") continue;
    const columns = ([...row.children] as HTMLElement[]).filter(
      (el) => !/^(absolute|fixed)$/.test(getComputedStyle(el).position),
    );
    if (columns.length < 2 || !columns.every((el) => recorded.has(el))) continue;

    const own = columns.map((el) => el.getAttribute("style")!);
    const room = row.clientWidth;
    const shrunk = columns.map((el, i) => {
      const { width } = el.getBoundingClientRect();
      add(el, "width:max-content;flex:none");
      const text = el.getBoundingClientRect().width;
      el.setAttribute("style", own[i]!);
      const fromText = text > width + TOLERANCE && text < room;
      const fitted = Math.abs(text - width) < TOLERANCE;
      return { width, fromText, fitted, css: `width:${fromText ? "auto" : "100%"};flex:0 1 auto` };
    });
    const narrower = shrunk.filter(({ width }) => width < room - TOLERANCE);
    const even = narrower.every(({ width }) => Math.abs(width - narrower[0]!.width) < TOLERANCE);
    if (even || shrunk.some(({ fitted }) => fitted)) continue;

    const fits = (css = "") => {
      columns.forEach((el, i) => el.setAttribute("style", `${own[i]};${shrunk[i]!.css}${css}`));
      return inPlace();
    };
    if (fits(";min-width:0") && fits())
      released.push(...columns.map((el, i) => ({ at: all.indexOf(el), css: shrunk[i]!.css })));
    else columns.forEach((el, i) => el.setAttribute("style", own[i]!));
  }
  all.forEach((el, i) => {
    if (before[i] !== null) el.setAttribute("style", before[i]!);
  });
  return released;
}
