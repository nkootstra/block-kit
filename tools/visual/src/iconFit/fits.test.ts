import { describe, expect, it } from "bun:test";
import { PNG } from "pngjs";
import { DOWN, DRAWN } from "./drawn";
import { limitsFor } from "./fit";
import fits from "./fits.json";
import { SHAPES } from "./shapes";

describe("limitsFor", () => {
  // Without these, a second run would compare with the new icon and could end at other numbers.
  it("takes what may be off from the record, and nothing for a picture that isn't in it", () => {
    const picture = { left: 0, top: 0, color: "", background: "", pixels: [], picture: new PNG() };
    const samples = [
      { ...picture, name: "card", size: 24, scale: 1 },
      { ...picture, name: "menu", size: 15, scale: 1 },
      { ...picture, name: "menu", size: 15, scale: 2 },
    ];
    expect(limitsFor(samples, { "menu, 15px at 1x": { differ: 4, scored: 1 } })).toEqual([
      undefined,
      { differ: 4, scored: 1 },
      // Pixels are only counted on an ordinary screen.
      { differ: 0, scored: 0 },
    ]);
  });
});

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

  it("are moved down by the numbers of their record", () => {
    expect(fits.clock.numbers).toMatchObject(DOWN.clock!);
  });
});
