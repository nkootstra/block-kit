import { describe, expect, it } from "bun:test";
import { DRAWN } from "./drawn";
import fits from "./fits.json";
import { SHAPES } from "./shapes";

describe("fitted icons", () => {
  it("each have a record and a drawing", () => {
    expect(Object.keys(fits).toSorted()).toEqual(Object.keys(SHAPES).toSorted());
    expect(Object.keys(DRAWN).toSorted()).toEqual(Object.keys(SHAPES).toSorted());
  });

  // An icon changed by hand would leave a record of a fit that isn't its own.
  it.each(Object.entries(fits))("%s is drawn with the numbers of its record", (name, fit) => {
    const { units, draw } = SHAPES[name]!;
    const content = draw(fit.numbers).replace(/(mask id="|url\(#)[^")]*/g, "$1mask");
    expect(DRAWN[name]).toEqual({ units, content });
  });
});
