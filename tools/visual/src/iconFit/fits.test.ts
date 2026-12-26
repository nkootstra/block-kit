import { describe, expect, it } from "bun:test";
import { PNG } from "pngjs";
import { DOWN, downIn, DRAWN } from "./drawn";
import { inPicture, limitsFor } from "./fit";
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

describe("inPicture", () => {
  // Black on the left, white on the right, and one smoothed pixel on the edge between them.
  const edge = (gray: number) => {
    const picture = new PNG({ width: 7, height: 7 });
    for (let i = 0; i < 49; i++) {
      const [x, y] = [i % 7, Math.floor(i / 7)];
      const value = x === 3 && y === 3 ? gray : x < 3 || (x === 3 && y < 3) ? 0 : 255;
      picture.data.set([value, value, value, 255], i * 4);
    }
    return picture;
  };

  it.each([
    [undefined, 0],
    [true, 1],
  ])("with edges %p counts %i smoothed pixel in the comparison's own score", (edges, scored) => {
    expect(inPicture({ picture: edge(90), edges }, edge(200), 0, 0)).toEqual({ differ: 1, scored });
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

  it("are moved down by the numbers of their record", async () => {
    expect(fits.clock.numbers).toMatchObject(DOWN.clock!);
    // A modal's time field has the 15px clock too.
    const medium = ".sbk-timepicker--medium .sbk-timepicker__icon svg";
    expect(await downIn("TimePicker.css", medium)).toBe(fits.clock.numbers.down15);
  });
});
