import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { ChevronDownIcon } from "../../../../packages/block-kit/src/icons";
import fits from "./fits.json";
import { SHAPES } from "./shapes";

const arrow = renderToStaticMarkup(<ChevronDownIcon />);
const selectStyles = await Bun.file(
  join(import.meta.dir, "../../../../packages/block-kit/src/elements/Select.css"),
).text();
const [, smallLine] = /\.sbk-select__chevron > path \{\s*stroke-width: ([\d.]+);/.exec(
  selectStyles,
)!;

/** Each shape as the package draws it. */
const DRAWN: Record<string, string> = {
  "chevron-down": arrow,
  "chevron-down-13px": arrow.replace(/stroke-width="[^"]*"/, `stroke-width="${smallLine}"`),
};

describe("fitted icons", () => {
  it("each have a record and a drawing", () => {
    expect(Object.keys(fits).toSorted()).toEqual(Object.keys(SHAPES).toSorted());
    expect(Object.keys(DRAWN).toSorted()).toEqual(Object.keys(SHAPES).toSorted());
  });

  // An icon changed by hand would leave a record of a fit that isn't its own.
  it.each(Object.entries(fits))("%s is drawn with the numbers of its record", (name, fit) => {
    const { units, draw } = SHAPES[name]!;
    const [, box, content] = /^<svg viewBox="([^"]*)"[^>]*>(.*)<\/svg>$/.exec(DRAWN[name]!)!;
    expect(box).toBe(`0 0 ${units} ${units}`);
    expect(content).toBe(draw(fit.numbers));
  });
});
