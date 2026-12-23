// Interaction tests, run in every engine: see helpers.ts.
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Page } from "playwright";
import { settle, tabTo } from "./harness";
import { fixture, inEachEngine, style } from "./helpers";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

inEachEngine((engine, harness) => {
  describe("data table and caret icon drawings", () => {
    // Where each icon shows in a reference fixture: the fixture, the svg and, for the filter box's
    // and the sort menu's icons, the clicks that open them (and sort, so the check shows).
    type Spot = { fixture: string; svg: string; nth?: number; open?: string[] };
    const SPOTS: Record<string, Spot> = {
      search: { fixture: "catalog/table/basic-data-table", svg: '[aria-label="Search table"] svg' },
      "search small": {
        fixture: "catalog/table/basic-data-table",
        svg: ".sbk-data-table__filter svg",
        open: ["Search table"],
      },
      expand: { fixture: "catalog/table/basic-data-table", svg: '[aria-label^="View"] svg' },
      "expand cell": {
        fixture: "extra/fidelity/data-table/long-content",
        svg: ".sbk-data-table__expand svg",
      },
      kebab: { fixture: "catalog/table/basic-data-table", svg: '[aria-label="More actions"] svg' },
      sort: { fixture: "catalog/table/basic-data-table", svg: ".sbk-data-table__sort-caret svg" },
      container: { fixture: "catalog/container/collapsible", svg: ".sbk-container__chevron svg" },
      "page left": {
        fixture: "catalog/table/paginated-data-table",
        svg: '[aria-label="Previous page"] svg',
      },
      "page right": {
        fixture: "catalog/table/paginated-data-table",
        svg: '[aria-label="Next page"] svg',
      },
      "plan caret": { fixture: "catalog/agents/plan", svg: ".sbk-plan__pill-chevron svg" },
      "carousel left": {
        fixture: "catalog/card-and-carousel/carousel",
        svg: ".sbk-carousel__arrow svg",
      },
      "carousel right": {
        fixture: "catalog/card-and-carousel/carousel",
        svg: ".sbk-carousel__arrow svg",
        nth: 1,
      },
      "arrow up": {
        fixture: "catalog/table/numeric-sort-data-table",
        svg: ".sbk-data-table__sort-icon svg",
        open: ["Amount"],
      },
      "arrow down": {
        fixture: "catalog/table/numeric-sort-data-table",
        svg: ".sbk-data-table__sort-icon svg",
        nth: 1,
        open: ["Amount"],
      },
      check: {
        fixture: "catalog/table/numeric-sort-data-table",
        svg: ".sbk-data-table__sort-check svg",
        open: ["Amount", "Ascending", "Amount"],
      },
    };
    const SHAPES = "path, circle, rect";
    const svgOf = async (name: string) => {
      const spot = SPOTS[name]!;
      const page = await harness.open(await fixture(spot.fixture));
      for (const label of spot.open ?? []) {
        const role = ["Amount", "Search table"].includes(label) ? "button" : "menuitemradio";
        await page.getByRole(role, { name: label }).click();
        await settle(page);
      }
      return page.locator(spot.svg).nth(spot.nth ?? 0);
    };
    /** An icon's shapes, without strokes: their left, top, right and bottom in its 20-unit box. */
    const extents = (svg: Awaited<ReturnType<typeof svgOf>>) =>
      svg.evaluate((el, shapes) => {
        const root = el as SVGSVGElement;
        const corners = [...root.querySelectorAll<SVGGraphicsElement>(shapes)].flatMap((shape) => {
          const b = shape.getBBox();
          // The shape's own transform (the expand icon's turned arrows), not the svg's CSS turn.
          const m = shape.transform.baseVal.consolidate()?.matrix ?? root.createSVGMatrix();
          return [
            [b.x, b.y],
            [b.x + b.width, b.y],
            [b.x, b.y + b.height],
            [b.x + b.width, b.y + b.height],
          ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
        });
        const xs = corners.map((p) => +p.x.toFixed(3));
        const ys = corners.map((p) => +p.y.toFixed(3));
        return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      }, SHAPES);

    // Our own drawings, tuned against Slack's pixels. These are each icon's shapes inside its
    // 20-unit box, without strokes, so a shape that moves, grows, shrinks or goes fails.
    const EXTENTS: [string, number[]][] = [
      ["search", [2.35, 2.35, 17.7, 17.7]],
      ["search small", [6.25, 7.23, 14, 15.03]],
      ["expand", [2.3, 2.3, 17.7, 17.7]],
      ["kebab", [8.16, 2.06, 11.84, 17.94]],
      ["sort", [6.3, 8.05, 13.7, 11.67]],
      ["container", [6.3, 8.05, 13.7, 11.67]],
      ["page left", [7.86, 6.56, 11.2, 13.44]],
      ["page right", [8.55, 6.56, 11.95, 13.44]],
      ["plan caret", [7.542, 5.654, 12.253, 14.346]],
      ["carousel left", [7.542, 5.654, 12.253, 14.346]],
      ["carousel right", [7.542, 5.654, 12.253, 14.346]],
      ["arrow up", [5.2, 4.4, 14.8, 16]],
      ["arrow down", [5.2, 4, 14.8, 15.6]],
      ["check", [3.6, 4.4, 16.4, 14.6]],
    ];
    for (const [name, expected] of EXTENTS) {
      it(`draws the ${name} icon at its tuned size`, async () => {
        const box = await extents(await svgOf(name));
        box.forEach((v, i) => expect(Math.abs(v - expected[i]!)).toBeLessThan(0.02));
      });
    }

    // Since 23 December 2026 Slack draws these at 20px in the buttons they had (16px, and 18px for a
    // cell's expand button and the previous page's caret); the next page's caret stayed at 18px. Each is centered in its button.
    for (const [name, size, button] of [
      ["search", 20, 30],
      ["expand", 20, 30],
      ["kebab", 20, 30],
      ["expand cell", 20, 32],
      ["page left", 20, 20],
      ["page right", 18, 20],
    ] as const) {
      it(`draws the ${name} icon ${size}px in its ${button}px button`, async () => {
        const drawn = await (
          await svgOf(name)
        ).evaluate((el) => {
          const glyph = el.getBoundingClientRect();
          const box = el.closest("button")!.getBoundingClientRect();
          return {
            glyph: [glyph.width, glyph.height],
            button: [box.width, box.height],
            offCenter: [
              glyph.left + glyph.right - box.left - box.right,
              glyph.top + glyph.bottom - box.top - box.bottom,
            ].map((v) => Math.abs(v) > 0.05),
          };
        });
        expect(drawn).toEqual({
          glyph: [size, size],
          button: [button, button],
          offCenter: [false, false],
        });
      });
    }

    // The edges the extents can't see, including each stroke's width. Each pair of points sits
    // just inside and just outside one tuned edge, in the shape's own units: 0.07 from a straight
    // edge or a dot, and 0.15 from a round cap or join, whose hit-testing engines approximate.
    // Each entry is a shape's index, whether its fill or stroke is probed, and pairs of
    // [x, y inside, x, y outside].
    type Edges = [number, "fill" | "stroke", number[][]][];
    const PROBES: Record<string, Edges> = {
      search: [
        [
          0,
          "stroke",
          [
            [15.07, 9.05, 14.93, 9.05],
            [16.43, 9.05, 16.57, 9.05],
            [9.05, 1.67, 9.05, 1.53],
            [9.05, 3.03, 9.05, 3.17],
          ],
        ],
        [
          1,
          "stroke",
          [
            [15.26, 16.23, 15.17, 16.32],
            [16.23, 15.26, 16.32, 15.17],
            [13.37, 13.37, 13.15, 13.15],
            [18.12, 18.12, 18.34, 18.34],
          ],
        ],
      ],
      "search small": [
        [
          0,
          "stroke",
          [
            [5.57, 10.71, 5.43, 10.71],
            [12.53, 10.71, 12.39, 10.71],
            [9.73, 6.55, 9.73, 6.41],
            [9.73, 13.51, 9.73, 13.37],
          ],
        ],
        [
          1,
          "stroke",
          [
            [13.95, 14.01, 14.05, 13.91],
            [14.42, 15.45, 14.64, 15.67],
          ],
        ],
      ],
      expand: [
        [
          0,
          "stroke",
          [
            [15.26, 2.98, 15.26, 3.12],
            [15.26, 1.62, 15.26, 1.48],
            [17.02, 4.74, 16.88, 4.74],
            [18.38, 4.74, 18.52, 4.74],
            [12.22, 2.3, 11.92, 2.3],
            [17.7, 7.78, 17.7, 8.08],
            [18.12, 1.88, 18.34, 1.66],
            [13.88, 5.16, 13.78, 5.06],
            [14.84, 6.12, 14.94, 6.22],
            [11.55, 8.45, 11.33, 8.67],
          ],
        ],
        [
          1,
          "stroke",
          [
            [15.26, 2.98, 15.26, 3.12],
            [15.26, 1.62, 15.26, 1.48],
            [17.02, 4.74, 16.88, 4.74],
            [18.38, 4.74, 18.52, 4.74],
            [12.22, 2.3, 11.92, 2.3],
            [17.7, 7.78, 17.7, 8.08],
            [18.12, 1.88, 18.34, 1.66],
            [13.88, 5.16, 13.78, 5.06],
            [14.84, 6.12, 14.94, 6.22],
            [11.55, 8.45, 11.33, 8.67],
          ],
        ],
        [
          2,
          "stroke",
          [
            [15.26, 2.98, 15.26, 3.12],
            [15.26, 1.62, 15.26, 1.48],
            [17.02, 4.74, 16.88, 4.74],
            [18.38, 4.74, 18.52, 4.74],
            [12.22, 2.3, 11.92, 2.3],
            [17.7, 7.78, 17.7, 8.08],
            [18.12, 1.88, 18.34, 1.66],
            [13.88, 5.16, 13.78, 5.06],
            [14.84, 6.12, 14.94, 6.22],
            [11.55, 8.45, 11.33, 8.67],
          ],
        ],
        [
          3,
          "stroke",
          [
            [15.26, 2.98, 15.26, 3.12],
            [15.26, 1.62, 15.26, 1.48],
            [17.02, 4.74, 16.88, 4.74],
            [18.38, 4.74, 18.52, 4.74],
            [12.22, 2.3, 11.92, 2.3],
            [17.7, 7.78, 17.7, 8.08],
            [18.12, 1.88, 18.34, 1.66],
            [13.88, 5.16, 13.78, 5.06],
            [14.84, 6.12, 14.94, 6.22],
            [11.55, 8.45, 11.33, 8.67],
          ],
        ],
      ],
      kebab: [
        [
          0,
          "fill",
          [
            [10, 2.13, 10, 1.99],
            [10, 5.67, 10, 5.81],
            [11.77, 3.9, 11.91, 3.9],
            [8.23, 3.9, 8.09, 3.9],
          ],
        ],
        [
          1,
          "fill",
          [
            [10, 8.23, 10, 8.09],
            [10, 11.77, 10, 11.91],
            [11.77, 10, 11.91, 10],
            [8.23, 10, 8.09, 10],
          ],
        ],
        [
          2,
          "fill",
          [
            [10, 14.33, 10, 14.19],
            [10, 17.87, 10, 18.01],
            [11.77, 16.1, 11.91, 16.1],
            [8.23, 16.1, 8.09, 16.1],
          ],
        ],
      ],
      sort: [
        [
          0,
          "stroke",
          [
            [7.66, 10.36, 7.56, 10.46],
            [8.64, 9.36, 8.74, 9.26],
            [12.34, 10.36, 12.44, 10.46],
            [11.36, 9.36, 11.26, 9.26],
            [5.86, 7.62, 5.64, 7.41],
            [14.14, 7.62, 14.36, 7.41],
            [10.0, 12.29, 10.0, 12.59],
          ],
        ],
      ],
      container: [
        [
          0,
          "stroke",
          [
            [7.66, 10.36, 7.56, 10.46],
            [8.64, 9.36, 8.74, 9.26],
          ],
        ],
      ],
      "page left": [
        [
          0,
          "stroke",
          [
            [9.06, 7.82, 8.96, 7.73],
            [10.0, 8.74, 10.1, 8.83],
            [9.06, 12.18, 8.96, 12.27],
            [10.0, 11.26, 10.1, 11.17],
            [11.6, 6.15, 11.81, 5.93],
            [11.6, 13.85, 11.81, 14.07],
            [7.29, 10.0, 6.99, 10.0],
          ],
        ],
      ],
      "page right": [
        [
          0,
          "stroke",
          [
            [9.78, 8.74, 9.68, 8.84],
            [10.72, 7.82, 10.82, 7.72],
            [9.78, 11.26, 9.68, 11.16],
            [10.72, 12.18, 10.82, 12.28],
            [8.15, 6.15, 7.93, 5.94],
            [8.15, 13.85, 7.93, 14.06],
            [12.52, 10.0, 12.82, 10.0],
          ],
        ],
      ],
      "plan caret": [
        [
          0,
          "stroke",
          [
            [9.79, 8.73, 9.7, 8.84],
            [10.75, 7.68, 10.85, 7.57],
            [9.79, 11.27, 9.7, 11.16],
            [10.75, 12.32, 10.85, 12.43],
            [12.89, 10.0, 13.19, 10.0],
            [8.35, 6.45, 8.24, 6.36],
            [8.35, 13.55, 8.24, 13.64],
          ],
        ],
        [
          1,
          "fill",
          [
            [8.295, 5.72, 8.295, 5.58],
            [8.295, 7.09, 8.295, 7.23],
            [8.98, 6.407, 9.12, 6.407],
            [7.61, 6.407, 7.47, 6.407],
          ],
        ],
        [
          2,
          "fill",
          [
            [8.295, 12.91, 8.295, 12.77],
            [8.295, 14.28, 8.295, 14.42],
            [8.98, 13.593, 9.12, 13.593],
            [7.61, 13.593, 7.47, 13.593],
          ],
        ],
      ],
      "carousel left": [
        [
          0,
          "stroke",
          [
            [9.79, 8.73, 9.7, 8.84],
            [10.75, 7.68, 10.85, 7.57],
            [9.79, 11.27, 9.7, 11.16],
            [10.75, 12.32, 10.85, 12.43],
            [12.89, 10.0, 13.19, 10.0],
            [8.35, 6.45, 8.24, 6.36],
            [8.35, 13.55, 8.24, 13.64],
          ],
        ],
        [
          1,
          "fill",
          [
            [8.295, 5.72, 8.295, 5.58],
            [8.295, 7.09, 8.295, 7.23],
            [8.98, 6.407, 9.12, 6.407],
            [7.61, 6.407, 7.47, 6.407],
          ],
        ],
        [
          2,
          "fill",
          [
            [8.295, 12.91, 8.295, 12.77],
            [8.295, 14.28, 8.295, 14.42],
            [8.98, 13.593, 9.12, 13.593],
            [7.61, 13.593, 7.47, 13.593],
          ],
        ],
      ],
      "carousel right": [
        [
          0,
          "stroke",
          [
            [9.79, 8.73, 9.7, 8.84],
            [10.75, 7.68, 10.85, 7.57],
            [9.79, 11.27, 9.7, 11.16],
            [10.75, 12.32, 10.85, 12.43],
            [12.89, 10.0, 13.19, 10.0],
            [8.35, 6.45, 8.24, 6.36],
            [8.35, 13.55, 8.24, 13.64],
          ],
        ],
        [
          1,
          "fill",
          [
            [8.295, 5.72, 8.295, 5.58],
            [8.295, 7.09, 8.295, 7.23],
            [8.98, 6.407, 9.12, 6.407],
            [7.61, 6.407, 7.47, 6.407],
          ],
        ],
        [
          2,
          "fill",
          [
            [8.295, 12.91, 8.295, 12.77],
            [8.295, 14.28, 8.295, 14.42],
            [8.98, 13.593, 9.12, 13.593],
            [7.61, 13.593, 7.47, 13.593],
          ],
        ],
      ],
      "arrow up": [
        [
          0,
          "stroke",
          [
            [10.68, 10.2, 10.82, 10.2],
            [9.32, 10.2, 9.18, 10.2],
            [10.0, 16.6, 10.0, 16.9],
            [8.08, 7.28, 8.18, 7.38],
            [7.12, 6.32, 7.02, 6.22],
            [11.92, 7.28, 11.82, 7.38],
            [12.88, 6.32, 12.98, 6.22],
            [4.78, 9.62, 4.56, 9.84],
            [15.22, 9.62, 15.44, 9.84],
            [10.0, 3.8, 10.0, 3.5],
            [5.2, 9.8, 5.2, 10.1],
            [14.8, 9.8, 14.8, 10.1],
          ],
        ],
      ],
      "arrow down": [
        [
          0,
          "stroke",
          [
            [9.32, 9.8, 9.18, 9.8],
            [10.68, 9.8, 10.82, 9.8],
            [10.0, 3.4, 10.0, 3.1],
            [7.12, 13.68, 7.02, 13.78],
            [8.08, 12.72, 8.18, 12.62],
            [12.88, 13.68, 12.98, 13.78],
            [11.92, 12.72, 11.82, 12.62],
            [4.78, 10.38, 4.56, 10.16],
            [15.22, 10.38, 15.44, 10.16],
            [10.0, 16.2, 10.0, 16.5],
            [5.2, 10.2, 5.2, 9.9],
            [14.8, 10.2, 14.8, 9.9],
          ],
        ],
      ],
      check: [
        [
          0,
          "stroke",
          [
            [5.0, 12.96, 4.89, 13.05],
            [6.0, 12.04, 6.11, 11.95],
            [12.41, 9.95, 12.51, 10.04],
            [11.39, 9.05, 11.29, 8.96],
            [3.2, 9.96, 3.0, 9.73],
            [16.8, 3.95, 17.0, 3.73],
            [7.4, 15.2, 7.41, 15.5],
          ],
        ],
      ],
    };
    for (const [name, edges] of Object.entries(PROBES)) {
      it(`puts the ${name} icon's edges where they were tuned`, async () => {
        const svg = await svgOf(name);
        for (const [index, part, pairs] of edges) {
          const hits = await svg.evaluate(
            (el, [shapes, index, part, pairs]) => {
              const shape = el.querySelectorAll<SVGGeometryElement>(shapes)[index]!;
              return pairs.map(([ix, iy, ox, oy]) => {
                const hit = (x: number, y: number) =>
                  part === "fill"
                    ? shape.isPointInFill(new DOMPoint(x, y))
                    : shape.isPointInStroke(new DOMPoint(x, y));
                return [hit(ix!, iy!), hit(ox!, oy!)];
              });
            },
            [SHAPES, index, part, pairs] as const,
          );
          expect({ index, hits }).toEqual({ index, hits: pairs.map(() => [true, false]) });
        }
      });
    }

    // Slack's 20px box starts 5px into the filter box and 4px down it. Ours starts a hair higher, so
    // the browser rounds its half pixel up, the way it rounds Slack's glyph.
    it("puts the filter box's icon on the pixels Slack's is on", async () => {
      const box = await (
        await svgOf("search small")
      ).evaluate((svg) => {
        const icon = svg.getBoundingClientRect();
        const field = svg.closest(".sbk-data-table__filter")!.getBoundingClientRect();
        return {
          size: [icon.width, icon.height],
          left: icon.x - field.x,
          top: icon.y - field.y,
          rounded: Math.round(icon.y) - Math.floor(field.y),
        };
      });
      expect(box).toEqual({
        size: [20, 20],
        left: 5,
        top: expect.closeTo(3.9, 1),
        rounded: 4,
      });
    });

    // Slack's input doesn't take the message's line height (its captured style is `normal`): that
    // line is taller than the 16px input, and centering it there puts the text a pixel higher.
    it("sets the filter box's text on a line that fits its input", async () => {
      const icon = await svgOf("search small");
      const input = await icon.evaluate((svg) => {
        const box = svg.closest(".sbk-data-table__filter")!;
        const field = box.querySelector("input")!;
        const { height, fontSize, lineHeight } = getComputedStyle(field);
        return { height, fontSize, lineHeight, inherited: getComputedStyle(box).lineHeight };
      });
      expect(input).toMatchObject({ height: "16px", fontSize: "13px", lineHeight: "normal" });
      // Otherwise there is nothing to keep out.
      expect(input.inherited).not.toBe("normal");
    });

    // Which shapes are filled rather than stroked, in order; an icon not listed is all strokes.
    const FILLED: Record<string, boolean[]> = {
      kebab: [true, true, true],
      "plan caret": [false, true, true],
      "carousel left": [false, true, true],
      "carousel right": [false, true, true],
    };
    // Geometry can't see paint. Every shape paints with the icon's text color at full opacity,
    // stroke or fill (whichever it uses, and not the other), and every element from the shape up
    // to the svg is opaque and visible.
    for (const name of Object.keys(SPOTS)) {
      it(`paints the ${name} icon opaque, in the text color`, async () => {
        const paint = await (
          await svgOf(name)
        ).evaluate(
          (el, shapes) => ({
            color: getComputedStyle(el).color,
            shapes: [...el.querySelectorAll(shapes)].map((shape) => {
              const style = getComputedStyle(shape);
              let opacity = 1;
              for (
                let e: Element | null = shape;
                e && e !== el.parentElement;
                e = e.parentElement
              ) {
                opacity *= Number(getComputedStyle(e).opacity);
              }
              return {
                fill: style.fill === "none" ? null : [style.fill, Number(style.fillOpacity)],
                stroke:
                  style.stroke === "none" ? null : [style.stroke, Number(style.strokeOpacity)],
                visibility: style.visibility,
                opacity,
              };
            }),
          }),
          SHAPES,
        );
        expect(paint.color).toMatch(/^rgb\(/);
        expect(paint.shapes.length).toBeGreaterThan(0);
        // The kebab's dots and the caret's end dots are filled; every other shape is stroked.
        const filled = FILLED[name] ?? paint.shapes.map(() => false);
        expect(paint.shapes.length).toBe(filled.length);
        paint.shapes.forEach((shape, i) => {
          expect(shape).toEqual({
            fill: filled[i] ? [paint.color, 1] : null,
            stroke: filled[i] ? null : [paint.color, 1],
            visibility: "visible",
            opacity: 1,
          });
        });
      });
    }

    // The caret is drawn pointing right and turned by CSS: down for an open plan, left for a
    // carousel's previous arrow.
    it("turns the caret to point down in an expanded plan and left on a carousel", async () => {
      const turn = (svg: Awaited<ReturnType<typeof svgOf>>) =>
        svg.evaluate((el) => getComputedStyle(el).transform);
      expect(await turn(await svgOf("plan caret"))).toBe("none");
      expect(await turn(await svgOf("carousel right"))).toBe("none");
      expect(await turn(await svgOf("carousel left"))).toBe("matrix(-1, 0, 0, -1, 0, 0)");
      const page = await harness.open(await fixture("catalog/agents/plan"));
      await page.locator(".sbk-plan__pill-chevron").first().click();
      await settle(page);
      expect(
        await page
          .locator(".sbk-plan__pill-chevron svg")
          .first()
          .evaluate((el) => getComputedStyle(el).transform),
      ).toBe("matrix(0, 1, -1, 0, 0, 0)");
    });
  });

  // A tap leaves :hover stuck on a touch screen, so hover styles apply only where the pointer can
  // hover.
  describe("hover on touch screens", () => {
    it("keeps a data table's sort caret hidden under a touch pointer", async () => {
      const page = await harness.open(await fixture("catalog/table/numeric-sort-data-table"), {
        touch: true,
      });
      await page.hover(".sbk-data-table__col-header button");
      await settle(page);
      expect((await style(page, ".sbk-data-table__sort-caret")).opacity).toBe("0");
    });
  });

  // catalog/table/numeric-sort-data-table@sort-asc: the sorted column carries the sort menu's arrow
  // after its label, centered in the 28px header button.
  describe("data table sort arrow", () => {
    it("shows the sorted column's direction after its label", async () => {
      const page = await harness.open(await fixture("catalog/table/numeric-sort-data-table"));
      const header = page.getByRole("columnheader", { name: "Amount" }).getByRole("button");
      const choice = (name: string) => page.getByRole("menuitemradio", { name });
      const icons = () =>
        header.evaluate((el) =>
          [...el.querySelectorAll("svg")].map((svg) => {
            const box = svg.getBoundingClientRect();
            const top = box.top - el.getBoundingClientRect().top;
            return { drawing: svg.innerHTML, top, width: box.width };
          }),
        );
      const [caret, ...others] = await icons();
      expect(others).toEqual([]);
      for (const name of ["Ascending", "Descending"]) {
        await header.click();
        const drawing = await choice(name).locator("svg").first().innerHTML();
        await choice(name).click();
        expect(await icons()).toEqual([{ drawing, top: 6, width: 16 }, caret!]);
      }
    });

    it("keeps its size after a column name too long for the column", async () => {
      const text = (value: string) => ({ type: "raw_text", text: value });
      const page = await harness.open({
        blocks: [
          {
            type: "data_table",
            caption: "Deals",
            rows: [[text("A column name far too long for its column ".repeat(6))], [text("One")]],
          },
        ],
      });
      const header = page.getByRole("columnheader").first().getByRole("button");
      await header.click();
      await page.getByRole("menuitemradio", { name: "Ascending" }).click();
      const arrow = (await header.locator("svg").first().boundingBox())!;
      const label = (await header.locator(".sbk-data-table__col-label").boundingBox())!;
      expect(arrow.width).toBe(16);
      expect(arrow.x).toBeGreaterThanOrEqual(label.x + label.width);
    });
  });

  describe("data table column header", () => {
    // extra/fidelity/data-table/empty: Slack sets a header's 13px label on a 16.25px line, and its
    // 16px sort caret inline on that line, 2px below the baseline (`span.NgnZV4`, 17.25px tall,
    // holding an inline-block `svg.is-inline`). Measured from the top of the 28px header button,
    // Slack's reference puts the label's text and the caret here in each engine.
    const SLACK: Record<string, { label: number; caret: number }> = {
      chromium: { label: 5.875, caret: 5.375 },
      firefox: { label: 5.9833, caret: 5.3667 },
      webkit: { label: 6.2, caret: 5.375 },
    };
    it("sets a column header's label and sort caret where Slack does", async () => {
      const page = await harness.open(await fixture("extra/fidelity/data-table/empty"));
      const got = await page.evaluate(() => {
        const button = document.querySelector(".sbk-data-table__col-header button")!;
        const top = button.getBoundingClientRect().y;
        const range = document.createRange();
        range.selectNodeContents(button.querySelector(".sbk-data-table__col-label")!);
        const caret = button.querySelector(".sbk-data-table__sort-caret")!;
        const icon = caret.querySelector("svg")!;
        const label = getComputedStyle(button.querySelector(".sbk-data-table__col-label")!);
        return {
          labelTop: range.getBoundingClientRect().y - top,
          caretTop: icon.getBoundingClientRect().y - top,
          caretHeight: caret.getBoundingClientRect().height,
          styles: {
            label: [label.fontSize, label.lineHeight],
            caret: getComputedStyle(caret).display,
            icon: [getComputedStyle(icon).display, getComputedStyle(icon).verticalAlign],
          },
        };
      });
      const engine = page.context().browser()!.browserType().name();
      const slack = SLACK[engine]!;
      // Chromium, which the comparison renders with, matches Slack's page to a tenth of a pixel.
      // The other engines lay out to their own sub-pixel grid and font metrics, which differ by
      // platform (WebKit on Linux sets the label 0.2px higher than on macOS), so they get 0.3px.
      // A pixel's shift misses either.
      const tolerance = engine === "chromium" ? 0.1 : 0.3;
      expect(Math.abs(got.labelTop - slack.label)).toBeLessThan(tolerance);
      expect(Math.abs(got.caretTop - slack.caret)).toBeLessThan(tolerance);
      expect(got.caretHeight).toBeCloseTo(17.25, 0);
      expect(got.styles).toEqual({
        label: ["13px", "16.25px"],
        caret: "block",
        icon: ["inline-block", "-2px"],
      });
    });
  });

  // catalog/table/paginated-data-table: Slack sets the pager's numbers on 16.25px lines, as it does
  // the table's other 13px text.
  describe("data table pager", () => {
    it("sets the page numbers on Slack's 16.25px line", async () => {
      const page = await harness.open(await fixture("catalog/table/paginated-data-table"));
      const line = await page
        .locator(".sbk-data-table__page-btn")
        .first()
        .evaluate((el) => [getComputedStyle(el).fontSize, getComputedStyle(el).lineHeight]);
      expect(line).toEqual(["13px", "16.25px"]);
    });
  });

  describe("data table cell text", () => {
    // extra/fidelity/data-table/mixed: Slack underlines a link in a rich text cell
    // (`c-link c-link--underline`), in the link color.
    it("underlines a link in a rich text cell, as Slack does", async () => {
      const page = await harness.open(await fixture("extra/fidelity/data-table/mixed"));
      const link = await page
        .getByRole("link", { name: "a link" })
        .evaluate((el) => [getComputedStyle(el).textDecorationLine, getComputedStyle(el).color]);
      expect(link).toEqual(["underline", "rgb(18, 100, 163)"]);
    });

    // The expanded cell shows the same rich text, in a popover outside the table, so its link is
    // underlined too. No reference shows a `url` cell or a link in a header: they keep the
    // underline for hover only, as before.
    it("underlines a rich text link in the expanded cell, and no url cell or header link", async () => {
      const link = (text: string) => ({
        type: "rich_text",
        elements: [
          {
            type: "rich_text_section",
            elements: [{ type: "link", url: "https://example.com", text }],
          },
        ],
      });
      const page = await harness.open({
        blocks: [
          {
            type: "data_table",
            caption: "Links",
            rows: [
              [link("Header link"), { type: "raw_text", text: "Kind" }],
              [
                link(`A long link ${"that keeps going ".repeat(12)}`),
                { type: "url", url: "https://example.com", text: "A url cell" },
              ],
            ],
          },
        ],
      });
      await page.hover(".sbk-data-table__body .sbk-data-table__cell");
      await page.getByRole("button", { name: "Expand cell" }).click();
      const decoration = (locator: ReturnType<Page["locator"]>) =>
        locator.evaluate((el) => getComputedStyle(el).textDecorationLine);
      expect([
        await decoration(page.getByRole("dialog", { name: "Cell content" }).getByRole("link")),
        await decoration(page.getByRole("link", { name: "A url cell" })),
        await decoration(page.getByRole("link", { name: "Header link" })),
      ]).toEqual(["underline", "none", "none"]);
    });

    // Slack's `c-truncate--break_words` in a data table cell (fixtures/extra/fidelity/data-table/
    // long-content.reference.html.br): the text breaks anywhere and only its first 22.5px line shows.
    it("wraps a long cell mid-word and clamps it to one 22.5px line", async () => {
      const page = await harness.open(await fixture("extra/fidelity/data-table/long-content"));
      const cells = await page.evaluate(() =>
        [
          ...document.querySelectorAll<HTMLElement>(
            ".sbk-data-table__body .sbk-data-table__truncate",
          ),
        ].map((el) => {
          const s = getComputedStyle(el);
          const box = el.parentElement!.getBoundingClientRect();
          const r = el.getBoundingClientRect();
          return {
            text: el.textContent!.slice(0, 5),
            height: Math.round(r.height),
            // Slack's text box is only as wide as its text, up to the cell's content box.
            fits: r.width <= box.width - 24 + 0.5,
            // scrollHeight is a whole number: a single 22.5px line reports 23.
            wraps: el.scrollHeight > Math.ceil(r.height),
            lineHeight: s.lineHeight,
            overflow: s.overflowY,
            whiteSpace: s.whiteSpaceCollapse,
            wordBreak: s.wordBreak,
            clamp: s.webkitLineClamp,
          };
        }),
      );
      const rule = {
        height: 23,
        fits: true,
        lineHeight: "22.5px",
        overflow: "hidden",
        whiteSpace: "break-spaces",
        wordBreak: "break-all",
        clamp: "1",
      };
      expect(cells).toEqual([
        { text: "Alpha", ...rule, wraps: false },
        { text: "This ", ...rule, wraps: true },
        { text: "Bravo", ...rule, wraps: false },
        { text: "Short", ...rule, wraps: false },
      ]);
    });

    // extra/fidelity/data-table/mixed@mobile: a mention doesn't break, so one too wide for its cell
    // runs past the side instead of onto a second line. Slack offers to expand that cell too.
    it("offers Expand cell on a cell whose mention runs past its side", async () => {
      const page = await harness.open(await fixture("extra/fidelity/data-table/mixed"), {
        viewport: { width: 400, height: 700 },
      });
      const expandable = await page
        .locator(".sbk-data-table__body .sbk-data-table__cell")
        .evaluateAll((cells) => cells.map((cell) => cell.querySelector("button") !== null));
      // Alpha's name, amount and owner, a mention; then Bravo's, whose text wraps.
      expect(expandable).toEqual([false, false, true, false, false, true]);
    });

    // Slack's `.c-truncate` sets `display: -webkit-box`, so the clamp ends the cut line with an
    // ellipsis ("This sentence is h…"); Chrome reports the box as flow-root either way.
    it("ends a clamped cell with an ellipsis, as a -webkit-box clamp does", async () => {
      const page = await harness.open(await fixture("extra/fidelity/data-table/long-content"));
      const display = await page.evaluate(() => {
        for (const sheet of document.styleSheets)
          for (const rule of sheet.cssRules)
            if (rule instanceof CSSStyleRule && rule.selectorText === ".sbk-data-table__truncate")
              return rule.style.display;
        return undefined;
      });
      expect(display).toBe("-webkit-box");
    });
  });

  describe("data table filter", () => {
    // catalog/table/basic-data-table@filter-match
    it("underlines Clear before the pointer is on it, as Slack does", async () => {
      const page = await harness.open(await fixture("catalog/table/basic-data-table"));
      await page.getByRole("button", { name: "Search table" }).click();
      await page.locator(".sbk-data-table__filter-input").fill("a");
      await page.mouse.move(0, 0);
      const { textDecorationLine } = await style(page, ".sbk-data-table__filter-clear");
      expect(textDecorationLine).toBe("underline");
    });
  });

  describe("table actions", () => {
    // catalog/table/basic-data-table@menu+mobile: 16px icons, 6px from the top of their 28px rows.
    it("centers the More actions menu's icons in their rows", async () => {
      const page = await harness.open(await fixture("catalog/table/basic-data-table"));
      await page.getByRole("button", { name: "More actions" }).click();
      await settle(page);
      const icons = await page.locator('[role="menuitem"]').evaluateAll((rows) =>
        rows.map((row) => {
          const icon = row.querySelector("svg")!.getBoundingClientRect();
          return [icon.height, +(icon.top - row.getBoundingClientRect().top).toFixed(2)];
        }),
      );
      expect(icons).toEqual([
        [16, 6],
        [16, 6],
      ]);
    });

    for (const theme of ["light", "dark"] as const) {
      for (const width of [390, 800]) {
        it(`keeps the buttons at the message edge for a narrow ${theme} table at ${width}px`, async () => {
          const page = await harness.open(
            { ...(await fixture("catalog/table/simple-table")), theme },
            { viewport: { width, height: 700 } },
          );
          const table = page.getByRole("table");
          const actions = page.locator(".sbk-hover-actions");
          await page.getByRole("cell", { name: "Datum 1" }).hover();
          const message = (await page.locator(".sbk-message").boundingBox())!;
          const grid = (await table.boundingBox())!;
          const bar = (await actions.boundingBox())!;
          expect(message.x + message.width - (bar.x + bar.width)).toBe(12);
          expect(bar.y - grid.y).toBe(12);
          expect(grid.x + grid.width).toBeLessThan(bar.x);

          const download = page.getByRole("button", { name: "Download table" });
          const button = (await download.boundingBox())!;
          await page.mouse.move(button.x + button.width / 2, button.y + button.height / 2, {
            steps: 10,
          });
          expect(await download.evaluate((el) => el.matches(":hover"))).toBe(true);
          expect((await style(page, ".sbk-hover-actions")).opacity).toBe("1");
          await page.mouse.move(0, 0);
          await tabTo(page, '[aria-label="Copy table"]');
          expect((await style(page, ".sbk-hover-actions")).opacity).toBe("1");
        });
      }
    }
  });
});
