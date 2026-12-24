/**
 * Takes back the width snapshot.js adds to a wrapping flex row, where it moved the row's items.
 * The snapshot freezes such a row 1/64px per item wider than Slack laid it out, so its last item
 * doesn't drop to a second line on replay. A row packed from its start draws the same either way,
 * but a centered one moves its items by half of that and a right-aligned one by all of it: every
 * chart legend sat a fraction of a pixel right of Slack's, a pie's twelve entries by 6/64px
 * (extra/charts/pie-twelve-segments).
 *
 * Only a row that sticks out of its parent by exactly that allowance is narrowed, to its parent's
 * width, which is what it had live. One whose items then land on other lines keeps the allowance.
 * Returns how many rows it narrowed. Runs in the page through `page.evaluate`, so it must stay
 * self-contained.
 */
export function undoRowAllowance(): number {
  const UNIT = 64;
  const px = (value: string) => Number.parseFloat(value) || 0;
  let narrowed = 0;
  for (const row of document.body.querySelectorAll<HTMLElement>("*")) {
    const style = getComputedStyle(row);
    if (!style.display.endsWith("flex") || style.flexWrap === "nowrap") continue;
    if (!style.flexDirection.startsWith("row")) continue;
    // Computed `flex-start` and `flex-end` read back as `flow-start` and `flow-end`.
    if (!/center|end|right|space/.test(style.justifyContent)) continue;
    const parent = row.parentElement!;
    const around = getComputedStyle(parent);
    const available =
      parent.getBoundingClientRect().width -
      px(around.paddingLeft) -
      px(around.paddingRight) -
      px(around.borderLeftWidth) -
      px(around.borderRightWidth);
    const items = ([...row.children] as HTMLElement[]).filter(
      (item) => !/^(absolute|fixed)$/.test(getComputedStyle(item).position),
    );
    const excess = (row.getBoundingClientRect().width - available) * UNIT;
    if (items.length === 0 || Math.abs(excess - items.length) > 0.1) continue;

    // The attribute, not `row.style`, which reads sizes back rounded to six digits.
    const frozen = row.getAttribute("style")!;
    const lines = items.map((item) => item.offsetTop);
    row.style.width = `${available}px`;
    if (row.style.flexBasis) row.style.flexBasis = `${available}px`;
    if (items.some((item, i) => item.offsetTop !== lines[i])) {
      row.setAttribute("style", frozen);
      continue;
    }
    narrowed++;
  }
  return narrowed;
}
