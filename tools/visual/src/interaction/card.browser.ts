// Interaction tests, run in every engine: see helpers.ts.
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Page } from "playwright";
import { fixture, greenExtent, inEachEngine, WIDE_GREEN_ICON } from "./helpers";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

inEachEngine((_engine, harness) => {
  describe("card icon", () => {
    // Slack's sample icons are square, so no reference shows this: a 2:1 icon must letterbox
    // (36 x 18 in the 36px slot), not be cropped to fill it.
    it("shows a wide icon whole instead of cropping it", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "card",
            icon: { type: "image", image_url: WIDE_GREEN_ICON, alt_text: "Icon" },
            title: { type: "mrkdwn", text: "Title" },
          },
        ],
      });
      expect(await greenExtent(page, ".sbk-card__icon")).toEqual({ width: 36, height: 18 });
    });

    it("shows Slack's gray slot behind an image icon", async () => {
      const page = await harness.open(await fixture("catalog/card-and-carousel/card"));
      // Slack's rgba(29, 28, 29, 0.25), as the browser writes a mixed color.
      const [r, g, b, alpha] = (
        await page
          .locator("img.sbk-card__icon")
          .first()
          .evaluate((el) => getComputedStyle(el).backgroundColor)
      )
        .match(/[\d.]+/g)!
        .map(Number);
      expect([r! * 255, g! * 255, b! * 255].map(Math.round)).toEqual([29, 28, 29]);
      expect(alpha).toBeCloseTo(0.25, 2);
    });
  });

  // Every recorded hero image has `aspect-ratio: 4 / 3` and `object-fit: cover`, also one that is
  // 3:2 itself (catalog/card-and-carousel, extra/context/slack-file-landscape): 314 x 235.5.
  describe("card hero image", () => {
    const open = (file: string) =>
      harness.open({
        blocks: [
          {
            type: "card",
            hero_image: {
              type: "image",
              image_url: `https://cdn.block-kit.dev/samples/${file}`,
              alt_text: "A sample",
            },
            title: { type: "mrkdwn", text: "Title" },
          },
        ],
      });
    const drawn = (page: Page) =>
      page.locator(".sbk-card__hero").evaluate((el) => {
        const { width, height } = el.getBoundingClientRect();
        return { width, height, fit: getComputedStyle(el).objectFit };
      });
    const SLACK = { width: 314, height: 235.5, fit: "cover" };

    it.each([
      ["4:3", "mountain-lake.d12ac6fc.jpg"],
      ["3:2", "dinner-table.b8f41094.jpg"],
      ["square", "beagle.e3711bc4.jpg"],
      ["portrait", "palm-tree.3fcaecef.jpg"],
      ["broken", "missing.jpg"],
    ])("is 4:3 and filled by a %s image", async (_shape, file) => {
      expect(await drawn(await open(file))).toEqual(SLACK);
    });

    it("keeps its room while the image loads", async () => {
      const page = await open("mountain-lake.d12ac6fc.jpg");
      const slow = "https://example.com/slow.jpg";
      await page.route(slow, () => {});
      await page.locator(".sbk-card__hero").evaluate((el, url) => {
        // A new element: the old one would keep showing its image until the next has loaded.
        const image = el.cloneNode() as HTMLImageElement;
        image.src = url;
        el.replaceWith(image);
      }, slow);
      expect(await drawn(page)).toEqual(SLACK);
    });
  });

  describe("card slack icon drawings", () => {
    // extra/fidelity/slack-icon/mixed shows each icon once, in this order.
    const ORDER = ["rocket", "calendar", "bug", "lightbulb", "star-filled", "warning"];
    // extra/fidelity/card/slack-icons shows these, in this order: each icon's shapes inside its 24px
    // box, as EXTENTS below.
    const OTHERS: [string, number[]][] = [
      ["archive", [2.7, 2.7, 21.3, 21.3]],
      ["book", [3.896, 2.7, 20.1, 21.3]],
      ["bot", [3.9, 1.332, 20.1, 21.3]],
      ["check", [3.9, 5.1, 20.1, 18.9]],
      ["clipboard", [2.7, 2.7, 21.3, 21.3]],
      ["code", [2.1, 4.68, 21.9, 19.32]],
      ["email", [2.7, 3.9, 21.3, 20.1]],
      ["file", [3.9, 2.7, 20.1, 21.3]],
      ["flag", [3.9, 2.647, 20.1, 21.3]],
      ["folder", [2.7, 2.7, 21.3, 21.3]],
      ["gear", [2.174, 2.174, 21.826, 21.826]],
      ["globe", [2.1, 2.1, 21.9, 21.9]],
      ["heart", [2.7, 3.3, 21.3, 20.7]],
      ["info", [2.1, 2.1, 21.9, 21.9]],
      ["key", [0.235, -0.811, 24.775, 23.729]],
      ["link", [0.877, 0.877, 23.123, 23.123]],
      ["pin", [0.913, 0.913, 26.216, 26.216]],
      ["plus", [3.9, 3.9, 20.1, 20.1]],
      ["refresh", [2.7, 2.7, 21.3, 21.3]],
      ["sparkle", [2.436, 2.652, 21.912, 21.348]],
      ["star", [2.543, 2.508, 21.457, 20.984]],
      ["tag", [5.1, 2.58, 18.9, 21.3]],
      ["trash", [3.3, 2.1, 20.7, 21.324]],
    ];
    // The same for extra/fidelity/card/slack-icons-more.
    const MORE: [string, number[]][] = [
      ["bookmark", [6, 2.7, 18, 21.106]],
      ["call", [3.318, 3.39, 20.506, 20.736]],
      ["caret-left", [9.3, 7.5, 13.8, 16.5]],
      ["caret-right", [9.9, 7.5, 14.4, 16.5]],
      ["comment", [2.698, 2.698, 21.3, 21.3]],
      ["compass", [2.1, 2.1, 21.9, 21.9]],
      ["copy", [2.7, 2.7, 21.3, 21.3]],
      ["cube", [2.7, 3.9, 21.9, 20.1]],
      ["download", [7.188, 4.776, 16.812, 19.188]],
      ["edit", [2.7, 2.73, 21.27, 21.3]],
      ["eye-closed", [2.7, 9.3, 21.3, 18.3]],
      ["eye-open", [2.088, 4.5, 21.912, 19.5]],
      ["help", [2.1, 2.1, 21.9, 21.9]],
      ["image", [2.1, 3.3, 21.9, 20.7]],
      ["map", [2.7, 3.9, 21.3, 20.07]],
      ["mobile", [5.7, 2.1, 18.3, 21.9]],
      ["new-window", [3.3, 3.3, 20.7, 20.7]],
      ["refine", [4.5, 7.5, 19.5, 17.1]],
      ["save", [3.9, 2.7, 20.1, 21.3]],
      ["screen", [2.7, 3.6, 21.3, 20.4]],
      ["share", [3.9, 2.7, 20.1, 21.3]],
      ["thumbs-down", [2.7, 2.7, 21.536, 21.42]],
      ["thumbs-up", [2.1, 2.1, 20.936, 20.82]],
      ["upload", [3.24, 2.7, 20.1, 21.3]],
      ["user", [3.332, 3.312, 20.668, 20.7]],
    ];
    const opened = async () => harness.open(await fixture("extra/fidelity/slack-icon/mixed"));
    const namesOf = (icons: [string, number[]][]) => icons.map(([name]) => name);
    const icon = (page: Page, name: string) =>
      page
        .locator(".sbk-card__icon--slack svg")
        .nth([ORDER, namesOf(OTHERS), namesOf(MORE)].find((l) => l.includes(name))!.indexOf(name));
    /**
     * For every icon on the page, in page order, its shapes without strokes: their left, top, right
     * and bottom inside its box. One read for all of them, since a read per icon takes too long for
     * one test on a busy computer.
     */
    const extents = (page: Page) =>
      page.locator(".sbk-card__icon--slack svg").evaluateAll((svgs) =>
        svgs.map((svg) => {
          const box = svg.getBoundingClientRect();
          const corners = [
            ...svg.querySelectorAll<SVGGraphicsElement>("path, circle, ellipse, rect, polygon"),
          ].flatMap((shape) => {
            const b = shape.getBBox();
            const m = shape.getScreenCTM()!;
            return [
              [b.x, b.y],
              [b.x + b.width, b.y],
              [b.x, b.y + b.height],
              [b.x + b.width, b.y + b.height],
            ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
          });
          const xs = corners.map((p) => p.x - box.x);
          const ys = corners.map((p) => p.y - box.y);
          return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        }),
      );
    /** Whether each point `[x, y]`, in the shape's own units, is inside the fill or stroke of an icon's `index`th shape. */
    const inside = (
      page: Page,
      name: string,
      index: number,
      part: "fill" | "stroke",
      points: number[][],
    ) =>
      icon(page, name).evaluate(
        (svg, [index, part, points]) => {
          const shape = svg.querySelectorAll<SVGGeometryElement>(
            "path, circle, ellipse, rect, polygon",
          )[index]!;
          return points.map(([x, y]) =>
            part === "fill"
              ? shape.isPointInFill(new DOMPoint(x, y))
              : shape.isPointInStroke(new DOMPoint(x, y)),
          );
        },
        [index, part, points] as const,
      );

    // Our own drawings, tuned against Slack's pixels. These are each icon's shapes inside its
    // 24px box, without strokes (for the tilted rocket, the corners of each shape's own box), so a
    // shape that moves, grows, shrinks or goes fails.
    const EXTENTS: [string, number[]][] = [
      ["rocket", [0.516, -1.096, 25, 23.444]],
      ["calendar", [3.9, 3.78, 20.1, 20.04]],
      ["bug", [2.16, 2.376, 21.84, 21.096]],
      ["lightbulb", [5.628, 2.136, 18.372, 21.96]],
      ["star-filled", [3.6, 3.6, 20.4, 20.268]],
      ["warning", [2.312, 3.396, 21.689, 20.46]],
    ];
    for (const [payload, icons] of [
      ["extra/fidelity/slack-icon/mixed", EXTENTS],
      ["extra/fidelity/card/slack-icons", OTHERS],
      ["extra/fidelity/card/slack-icons-more", MORE],
    ] as const) {
      it(`draws the icons of ${payload} at their tuned sizes`, async () => {
        const boxes = await extents(await harness.open(await fixture(payload)));
        // Within 0.02px of the tuned size counts as that size.
        const drawn = boxes.map((box, i) => {
          const [name, tuned] = icons[i] ?? ["an icon more than expected", []];
          const same = box.every((v, k) => Math.abs(v - tuned[k]!) < 0.02);
          return [name, same ? tuned : box];
        });
        // By name, so a failure says which icon it is.
        expect(Object.fromEntries(drawn)).toEqual(Object.fromEntries(icons));
      });
    }

    // Geometry can't see paint: a star with no fill or a bulb filled in keeps its edges and box. At
    // a pixel of each icon's own ink, the 24px icon paints the text color, and at a pixel inside
    // its outline it leaves the card's background, in both themes.
    const PAINT: [string, [number, number][], [number, number][]][] = [
      // [name, ink pixels, empty pixels], as [x, y] in the icon's 24px box
      ["rocket", [[15, 8]], [[10, 12]]],
      ["calendar", [[3, 12]], [[10, 12]]],
      ["bug", [[12, 5]], [[11, 13]]],
      ["lightbulb", [[12, 21]], [[11, 8]]],
      ["star-filled", [[12, 12]], []],
      ["warning", [[12, 11]], [[8, 17]]],
    ];
    for (const theme of ["light", "dark"] as const) {
      it(`paints each icon's ink and leaves its inside empty in ${theme}`, async () => {
        const { PNG } = await import("pngjs");
        const page = await harness.open({
          ...(await fixture("extra/fidelity/slack-icon/mixed")),
          theme,
        });
        for (const [name, inks, empties] of PAINT) {
          const svg = icon(page, name);
          const ink = (await svg.evaluate((el) => getComputedStyle(el).color))
            .match(/\d+/g)!
            .slice(0, 3)
            .map(Number);
          const png = PNG.sync.read(await svg.screenshot({ animations: "disabled" }));
          const at = (x: number, y: number) => {
            const i = (y * png.width + x) * 4;
            return [png.data[i]!, png.data[i + 1]!, png.data[i + 2]!];
          };
          // The top-left corner is empty in every icon: the card's background.
          const background = at(0, 0);
          const near = (a: number[], b: number[], within: number) =>
            a.every((v, i) => Math.abs(v - b[i]!) <= within);
          // Ink is a stroke under 2px wide, whose fully covered pixel depends on the icon's subpixel
          // offset, so any pixel within one of the point will do.
          const inkNear = (x: number, y: number) =>
            [-1, 0, 1].some((dy) => [-1, 0, 1].some((dx) => near(at(x + dx, y + dy), ink, 60)));
          for (const [x, y] of inks) {
            expect({ name, x, y, ink: inkNear(x, y) }).toEqual({ name, x, y, ink: true });
          }
          for (const [x, y] of empties) {
            expect({ name, x, y, empty: near(at(x, y), background, 25) }).toEqual({
              name,
              x,
              y,
              empty: true,
            });
          }
        }
      });
    }

    // The pixel checks above allow some tolerance, so a half-transparent icon could pass them.
    // Every shape paints with the icon's text color at full opacity: its fill and its stroke,
    // whichever it uses, and every element from the shape up to the svg is opaque.
    for (const name of ORDER) {
      it(`paints every shape of the ${name} icon opaque, in the text color`, async () => {
        const paint = await icon(await opened(), name).evaluate((svg) => ({
          color: getComputedStyle(svg).color,
          shapes: [...svg.querySelectorAll("path, circle, ellipse, rect, polygon")].map((shape) => {
            const style = getComputedStyle(shape);
            let opacity = 1;
            for (
              let el: Element | null = shape;
              el && el !== svg.parentElement;
              el = el.parentElement
            ) {
              opacity *= Number(getComputedStyle(el).opacity);
            }
            return {
              fill: style.fill === "none" ? null : [style.fill, Number(style.fillOpacity)],
              stroke: style.stroke === "none" ? null : [style.stroke, Number(style.strokeOpacity)],
              visibility: style.visibility,
              opacity,
            };
          }),
        }));
        expect(paint.color).toMatch(/^rgb\(/);
        expect(paint.shapes.length).toBeGreaterThan(0);
        for (const shape of paint.shapes) {
          // A shape paints with at least one of the two, and each one it uses is the text color.
          expect(shape.fill ?? shape.stroke).not.toBeNull();
          expect(shape).toEqual({
            fill: shape.fill && [paint.color, 1],
            stroke: shape.stroke && [paint.color, 1],
            visibility: "visible",
            opacity: 1,
          });
        }
      });
    }

    // The edges inside each outline, which the extents can't see. Each pair of points sits just
    // inside and just outside one tuned edge: 0.07 units from a straight edge or a circle, and
    // 0.15 from a curve or round join, whose hit-testing engines approximate. An edge that moves
    // by more fails.
    // Each entry is a shape's index, whether its fill or stroke is probed, and pairs of
    // [x, y inside, x, y outside], in the shape's own units.
    type Edges = [number, "fill" | "stroke", number[][]][];
    const PROBES: Record<string, Edges> = {
      rocket: [
        [
          0,
          "stroke",
          [
            [2.57, 0, 2.43, 0],
            [3.93, 0, 4.07, 0],
            [0, 6.81, 0, 6.95],
            [0, 5.44, 0, 5.3],
            [5.61, 4.8, 5.75, 4.8],
            [0, -9.69, 0, -9.99],
          ],
        ],
        [1, "fill", [[0, -4.25, 0, -4.39]]],
        [
          2,
          "fill",
          [
            [1.86, 9.65, 2.16, 9.65],
            [-1.8, 9.71, -2.1, 9.71],
            [0.18, 12.74, 0.18, 13.04],
            [1.2, 9.5, 0, 8.7],
            [-0.69, 9, -0.53, 9],
            [0.48, 9, 0.31, 9],
            [-0.3, 10.3, -0.3, 9.9],
          ],
        ],
      ],
      calendar: [
        [
          0,
          "stroke",
          [
            [2.52, 12, 2.38, 12],
            [3.88, 12, 4.02, 12],
            [17.48, 12, 17.62, 12],
            [10, 2.47, 10, 2.33],
            [10, 17.38, 10, 17.52],
            [10, 16.02, 10, 15.88],
            [3.2, 3.15, 2.99, 2.94],
            [4.1, 4.05, 4.21, 4.16],
          ],
        ],
        [
          1,
          "fill",
          [
            [10, 6.12, 10, 5.98],
            [10, 7.38, 10, 7.52],
          ],
        ],
        [
          2,
          "fill",
          [
            [9.44, 9.27, 9.3, 9.27],
            [10, 8.71, 10, 8.57],
            [10.56, 9.27, 10.7, 9.27],
            [10, 9.83, 10, 9.97],
          ],
        ],
        [
          3,
          "fill",
          [
            [12.67, 9.27, 12.53, 9.27],
            [13.23, 8.71, 13.23, 8.57],
            [13.79, 9.27, 13.93, 9.27],
            [13.23, 9.83, 13.23, 9.97],
          ],
        ],
        [
          4,
          "fill",
          [
            [6.21, 11.77, 6.07, 11.77],
            [6.77, 11.21, 6.77, 11.07],
            [7.33, 11.77, 7.47, 11.77],
            [6.77, 12.33, 6.77, 12.47],
          ],
        ],
        [
          5,
          "fill",
          [
            [9.44, 11.77, 9.3, 11.77],
            [10, 11.21, 10, 11.07],
            [10.56, 11.77, 10.7, 11.77],
            [10, 12.33, 10, 12.47],
          ],
        ],
        [
          6,
          "fill",
          [
            [12.67, 11.77, 12.53, 11.77],
            [13.23, 11.21, 13.23, 11.07],
            [13.79, 11.77, 13.93, 11.77],
            [13.23, 12.33, 13.23, 12.47],
          ],
        ],
        [
          7,
          "fill",
          [
            [6.21, 14.27, 6.07, 14.27],
            [6.77, 13.71, 6.77, 13.57],
            [7.33, 14.27, 7.47, 14.27],
            [6.77, 14.83, 6.77, 14.97],
          ],
        ],
        [
          8,
          "fill",
          [
            [9.44, 14.27, 9.3, 14.27],
            [10, 13.71, 10, 13.57],
            [10.56, 14.27, 10.7, 14.27],
            [10, 14.83, 10, 14.97],
          ],
        ],
        [
          9,
          "fill",
          [
            [12.67, 14.27, 12.53, 14.27],
            [13.23, 13.71, 13.23, 13.57],
            [13.79, 14.27, 13.93, 14.27],
            [13.23, 14.83, 13.23, 14.97],
          ],
        ],
      ],
      bug: [
        [
          0,
          "stroke",
          [
            [16.08, 11.2, 16.22, 11.2],
            [14.7, 11.2, 14.56, 11.2],
            [10, 17.43, 10, 17.57],
            [10, 16.05, 10, 15.91],
            [10, 4.97, 10, 4.83],
            [10, 6.35, 10, 6.49],
            [4.59, 13.53, 4.31, 13.64],
            [5.72, 13.07, 6, 12.96],
          ],
        ],
        [
          1,
          "fill",
          [
            [10, 3.41, 10, 3.27],
            [10, 6.52, 10, 6.66],
            [7.68, 5.5, 7.54, 5.5],
            [12.32, 5.5, 12.46, 5.5],
            [12.1, 3.63, 12.2, 3.53],
          ],
        ],
        [
          2,
          "stroke",
          [
            [9.31, 2.26, 9.41, 2.16],
            [7.43, 1.42, 7.34, 1.32],
            [10.69, 2.26, 10.59, 2.16],
            [12.57, 1.42, 12.66, 1.32],
            [3.97, 8.03, 3.86, 8.12],
            [2.85, 5.36, 2.76, 5.25],
            [16.03, 8.03, 16.14, 8.12],
            [17.15, 5.36, 17.24, 5.25],
            [3.48, 12.18, 3.63, 12.44],
            [1.26, 13.14, 1.17, 13.24],
            [16.52, 12.18, 16.37, 12.44],
            [18.74, 13.14, 18.83, 13.24],
            [3.95, 15.67, 3.83, 15.6],
            [3.32, 18.25, 3.25, 18.37],
            [16.05, 15.67, 16.17, 15.6],
            [16.68, 18.25, 16.75, 18.37],
          ],
        ],
      ],
      lightbulb: [
        [
          0,
          "stroke",
          [
            [7.36, 14, 7.22, 14],
            [8.72, 14, 8.86, 14],
            [12.64, 14, 12.78, 14],
            [10, 15.93, 10, 16.07],
            [5.92, 11.39, 5.81, 11.48],
            [14.08, 11.39, 14.19, 11.48],
            [7.82, 15.47, 7.6, 15.69],
          ],
        ],
        [
          1,
          "stroke",
          [
            [10, 17.67, 10, 17.53],
            [11.85, 18.3, 12.15, 18.3],
          ],
        ],
      ],
      "star-filled": [
        [
          0,
          "stroke",
          [
            [10, 1.57, 10, 1.28],
            [18.4, 7.77, 18.68, 7.68],
            [15.48, 18.04, 15.65, 18.29],
            [4.52, 18.04, 4.35, 18.29],
            [1.6, 7.77, 1.32, 7.68],
            [10, 15.76, 10, 15.96],
            [13.05, 6.01, 13.17, 5.95],
          ],
        ],
      ],
      warning: [
        [
          0,
          "stroke",
          [
            [10, 16.37, 10, 16.23],
            [10, 17.73, 10, 17.87],
            [10, 2.23, 10, 1.93],
          ],
        ],
        [
          1,
          "fill",
          [
            [10, 6.77, 10, 6.63],
            [10, 11.63, 10, 11.77],
            [9.32, 9, 9.18, 9],
          ],
        ],
        [
          2,
          "fill",
          [
            [10, 12.8, 10, 12.66],
            [10, 14.6, 10, 14.74],
          ],
        ],
      ],
    };
    for (const [name, parts] of Object.entries(PROBES)) {
      it(`puts the ${name} icon's edges where they were tuned`, async () => {
        const page = await opened();
        for (const [index, part, pairs] of parts) {
          const points = pairs.flatMap(([ix, iy, ox, oy]) => [
            [ix!, iy!],
            [ox!, oy!],
          ]);
          expect({ index, part, hits: await inside(page, name, index, part, points) }).toEqual({
            index,
            part,
            hits: pairs.flatMap(() => [true, false]),
          });
        }
      });
    }
  });

  describe("salesforce data field", () => {
    // extra/fidelity/rich-text-salesforce-data-field/default: Slack's pill is its 22.5px text line
    // plus 1px of padding above and below, so it stands 24.5px tall.
    it("stands the pill 24.5px tall, around a 22.5px line", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "rich_text",
            elements: [
              {
                type: "rich_text_section",
                elements: [
                  { type: "text", text: "See " },
                  {
                    type: "salesforce_data_field",
                    salesforce_record_id: "001000000000001",
                    salesforce_field_label: "Amount",
                  },
                ],
              },
            ],
          },
        ],
      });
      const height = await page
        .locator(".sbk-rich-text__salesforce")
        .evaluate((el) => el.getBoundingClientRect().height);
      expect(height).toBe(24.5);
    });
  });

  describe("salesforce cloud drawing", () => {
    // The cloud before extra/fidelity/rich-text-salesforce-data-field/default's field: our own
    // drawing, tuned against Slack's pixels, six overlapping circles filled in the link color
    // (the pill greys it out). Each circle is [cx, cy, r] in the cloud's 20-unit box.
    const CIRCLES = [
      [4.66, 10.85, 3.72],
      [7.39, 6.61, 3.77],
      [14.29, 8.39, 4.55],
      [14.54, 12.11, 3.33],
      [8.37, 13, 3.66],
      [10.02, 9.87, 3.5],
    ];
    const cloud = async () => {
      const page = await harness.open(
        await fixture("extra/fidelity/rich-text-salesforce-data-field/default"),
      );
      return page.locator(".sbk-rich-text__salesforce svg").first();
    };

    it("draws the cloud from its six tuned circles, 15px on the page", async () => {
      const drawn = await (
        await cloud()
      ).evaluate((el) => {
        const box = el.getBoundingClientRect();
        const union = (el.querySelector("g") as SVGGElement).getBBox();
        return {
          circles: [...el.querySelectorAll("circle")].map((c) => {
            const b = c.getBBox();
            return [b.x + b.width / 2, b.y + b.height / 2, b.width / 2];
          }),
          union: [union.x, union.y, union.x + union.width, union.y + union.height],
          shapes: el.querySelectorAll("path, circle, rect, polygon, ellipse").length,
          size: [box.width, box.height],
        };
      });
      expect({ shapes: drawn.shapes, size: drawn.size }).toEqual({ shapes: 6, size: [15, 15] });
      drawn.circles.forEach((circle, i) =>
        circle.forEach((v, k) => expect(Math.abs(v - CIRCLES[i]![k]!)).toBeLessThan(0.02)),
      );
      // The cloud's outline, from its leftmost, topmost, rightmost and lowest circles.
      [0.94, 2.84, 18.84, 16.66].forEach((v, k) =>
        expect(Math.abs(drawn.union[k]! - v)).toBeLessThan(0.02),
      );
    });

    // Each circle's edge, 0.07 inside and outside it on each axis, which getBBox can't tell from a
    // circle drawn as a square or an ellipse.
    it("puts each circle's edge where it was tuned", async () => {
      const hits = await (
        await cloud()
      ).evaluate((el) =>
        [...el.querySelectorAll<SVGCircleElement>("circle")].map((c) => {
          const [x, y, r] = [c.cx.baseVal.value, c.cy.baseVal.value, c.r.baseVal.value];
          const at = (dx: number, dy: number) => c.isPointInFill(new DOMPoint(x + dx, y + dy));
          const d = r / Math.SQRT2;
          return [
            [at(r - 0.07, 0), at(r + 0.07, 0)],
            [at(0, r - 0.07), at(0, r + 0.07)],
            [at(-d + 0.05, -d + 0.05), at(-d - 0.05, -d - 0.05)],
          ];
        }),
      );
      expect(hits).toEqual(
        CIRCLES.map(() => [
          [true, false],
          [true, false],
          [true, false],
        ]),
      );
    });

    // Geometry can't see paint. Every circle fills with the svg's link color at full opacity,
    // unstroked and visible, and the pill draws the whole cloud grey, as Slack draws a record it
    // can't reach.
    it("fills each circle opaque in the link color, greyed with the pill", async () => {
      const paint = await (
        await cloud()
      ).evaluate((el) => ({
        color: getComputedStyle(el).color,
        filter: getComputedStyle(el.parentElement!).filter,
        circles: [...el.querySelectorAll("circle")].map((c) => {
          const style = getComputedStyle(c);
          let opacity = 1;
          for (let e: Element | null = c; e && e !== el.parentElement; e = e.parentElement) {
            opacity *= Number(getComputedStyle(e).opacity);
          }
          return {
            fill: [style.fill, Number(style.fillOpacity)],
            stroke: style.stroke,
            visibility: style.visibility,
            opacity,
          };
        }),
      }));
      const color = "rgb(18, 100, 163)";
      expect(paint).toEqual({
        color,
        filter: "grayscale(1)",
        circles: CIRCLES.map(() => ({
          fill: [color, 1],
          stroke: "none",
          visibility: "visible",
          opacity: 1,
        })),
      });
    });
  });

  describe("card subtitle", () => {
    // extra/fidelity/card/mixed: Slack clamps a card's title and subtitle to one line
    // (`-webkit-line-clamp: 1`) rather than cutting it with `nowrap`, so a long subtitle ends
    // after its last whole word ("two …"), not in the middle of one ("two ac…").
    it("cuts a long subtitle after its last whole word", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "card",
            title: { type: "mrkdwn", text: "Card" },
            subtitle: {
              type: "mrkdwn",
              text: "A subtitle with far more words than the card has room for on one line",
            },
          },
        ],
      });
      // The characters drawn inside the subtitle's box on its first line: a clamp either wraps
      // the rest onto hidden lines or drops it, and `nowrap` pushes it past the box's edge.
      const { text, shown } = await page.$eval(".sbk-card__subtitle", (el) => {
        const box = el.getBoundingClientRect();
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let text = "";
        let shown = 0;
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          for (let i = 0; i < node.textContent!.length; i++) {
            const range = document.createRange();
            range.setStart(node, i);
            range.setEnd(node, i + 1);
            const r = range.getBoundingClientRect();
            // A rect with no height is a character the clamp hides; one with no width isn't (WebKit
            // gives the "m" of "room" a zero-width rect next to Lato 3's kerning).
            const inside = r.height > 0 && r.top < box.top + 1 && r.right <= box.right + 0.5;
            if (inside && shown === text.length) shown++;
            text += node.textContent![i];
          }
        }
        return { text, shown };
      });
      expect(shown).toBeLessThan(text.length);
      // The cut falls on a space, not between two letters.
      expect(text.slice(shown - 1, shown + 1)).toMatch(/\s/);
    });

    // extra/fidelity/card/mixed@mobile: "two …", the space kept, not "two…".
    it("keeps the space before the ellipsis of a cut title and subtitle", async () => {
      const text = "Words with far more of them than the card has room for on one line";
      const page = await harness.open({
        blocks: [
          {
            type: "card",
            title: { type: "mrkdwn", text },
            subtitle: { type: "mrkdwn", text },
          },
        ],
      });
      const spaces = await page
        .locator(".sbk-card__title, .sbk-card__subtitle")
        .evaluateAll((lines) =>
          lines.map((el) => {
            const bottom = el.getBoundingClientRect().bottom;
            const node = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!;
            // The width of the last space on the first line.
            let width = 0;
            for (let i = 0; i < node.textContent!.length; i++) {
              if (node.textContent![i] !== " ") continue;
              const range = document.createRange();
              range.setStart(node, i);
              range.setEnd(node, i + 1);
              const r = range.getClientRects()[0];
              if (r && r.height > 0 && r.top < bottom - 1) width = r.width;
            }
            return width > 2;
          }),
        );
      expect(spaces).toEqual([true, true]);
    });
  });

  // catalog/card-and-carousel/card and its @dark
  it.each([
    ["light", "rgba(94, 93, 96, 0.13)"],
    ["dark", "rgba(121, 124, 129, 0.3)"],
  ] as const)("draws a card's edge as Slack does in %s", async (theme, color) => {
    const page = await harness.open({
      ...(await fixture("catalog/card-and-carousel/card")),
      theme,
    });
    const edge = await page
      .locator(".sbk-card__box")
      .first()
      .evaluate((el) => getComputedStyle(el).borderTopColor);
    // WebKit rounds the alpha of a hex color to steps of 1/255.
    expect(edge.replace(/0\.30\d+/, "0.3")).toBe(color);
  });
});
