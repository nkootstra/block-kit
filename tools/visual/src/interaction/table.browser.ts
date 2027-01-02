// Interaction tests, run in every engine: see helpers.ts.
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Page } from "playwright";
import { type Mount, settle, tabTo } from "./harness";
import { becomes, fixture, inEachEngine, replaceFont, style } from "./helpers";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

type Box = { x: number; y: number; width: number; height: number };
type Boxes = { button: Box; menu: Box };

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
      "plan caret open": {
        fixture: "catalog/agents/plan",
        svg: ".sbk-plan__pill-chevron svg",
        open: ["Demonstrating Plan Block Features..."],
      },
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
        const role = ["Ascending"].includes(label) ? "menuitemradio" : "button";
        await page.getByRole(role, { name: label }).click();
        await settle(page);
      }
      // A character of our own font, and an svg on a page without it (fontIcons.browser.ts).
      if (name === "search small") await replaceFont(page, "sbk-search", "none");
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
      ["search", [2.23, 2.23, 17.76, 17.76]],
      ["search small", [6.25, 7.23, 14, 15.03]],
      ["expand", [2.24, 2.24, 17.76, 17.76]],
      ["expand cell", [2.24, 2.24, 17.76, 17.76]],
      ["kebab", [8.28, 2.1, 11.72, 17.9]],
      ["sort", [6.3, 8.05, 13.7, 11.67]],
      ["container", [6.3, 8.05, 13.7, 11.67]],
      ["page left", [7.78, 6.44, 11.32, 13.56]],
      ["page right", [8.55, 6.56, 11.95, 13.44]],
      // One shape, further back or forward by direction, as Slack's are. All are turned from right.
      ["plan caret", [7.49, 5.52, 12, 14.48]],
      ["plan caret open", [7.19, 5.52, 11.7, 14.48]],
      ["carousel left", [7.75, 5.52, 12.26, 14.48]],
      ["carousel right", [7.49, 5.52, 12, 14.48]],
      // Slack's up arrow is 12 by 14 units, its round ends included; its down arrow is a little lower.
      ["arrow up", [4.75, 3.76, 15.25, 16.24]],
      ["arrow down", [4.74, 3.77, 15.26, 16.26]],
      ["check", [3.25, 4.25, 16.75, 15.65]],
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
            [14.881, 10.472, 14.746, 10.438],
            [16.21, 10.806, 16.346, 10.84],
            [14.32, 11.905, 14.197, 11.838],
            [15.522, 12.562, 15.645, 12.629],
            [13.42, 13.147, 13.318, 13.051],
            [14.419, 14.084, 14.522, 14.18],
            [12.233, 14.127, 12.159, 14.008],
            [12.965, 15.285, 13.04, 15.404],
            [10.85, 14.773, 10.807, 14.64],
            [11.269, 16.078, 11.312, 16.211],
            [9.352, 15.054, 9.344, 14.914],
            [9.434, 16.422, 9.442, 16.562],
            [7.885, 14.964, 7.911, 14.826],
            [7.636, 16.311, 7.61, 16.448],
            [6.412, 14.491, 6.471, 14.364],
            [5.83, 15.731, 5.771, 15.858],
            [5.124, 13.676, 5.213, 13.568],
            [4.252, 14.733, 4.163, 14.841],
            [4.068, 12.551, 4.182, 12.469],
            [2.958, 13.354, 2.845, 13.436],
            [3.341, 11.225, 3.471, 11.174],
            [2.067, 11.729, 1.937, 11.781],
            [2.959, 9.721, 3.098, 9.704],
            [1.599, 9.886, 1.46, 9.903],
            [2.959, 8.259, 3.098, 8.276],
            [1.599, 8.094, 1.46, 8.077],
            [3.341, 6.755, 3.471, 6.806],
            [2.067, 6.251, 1.937, 6.199],
            [4.068, 5.429, 4.182, 5.511],
            [2.958, 4.626, 2.845, 4.544],
            [5.124, 4.304, 5.213, 4.412],
            [4.252, 3.247, 4.163, 3.139],
            [6.412, 3.489, 6.471, 3.616],
            [5.83, 2.249, 5.771, 2.122],
            [7.885, 3.016, 7.911, 3.154],
            [7.636, 1.669, 7.61, 1.532],
            [9.352, 2.926, 9.344, 3.066],
            [9.434, 1.558, 9.442, 1.418],
            [10.85, 3.207, 10.807, 3.34],
            [11.269, 1.902, 11.312, 1.769],
            [12.233, 3.853, 12.159, 3.972],
            [12.965, 2.695, 13.04, 2.576],
            [13.42, 4.833, 13.318, 4.929],
            [14.42, 3.896, 14.522, 3.8],
            [14.32, 6.075, 14.197, 6.142],
            [15.522, 5.418, 15.645, 5.351],
            [14.881, 7.508, 14.746, 7.542],
            [16.21, 7.174, 16.346, 7.14],
          ],
        ],
        [
          1,
          "stroke",
          [
            [13.546, 14.514, 13.447, 14.613],
            [14.514, 13.546, 14.613, 13.447],
            [14.012, 14.981, 13.913, 15.08],
            [14.981, 14.012, 15.08, 13.913],
            [14.478, 15.447, 14.379, 15.546],
            [15.447, 14.478, 15.546, 14.379],
            [14.944, 15.913, 14.845, 16.012],
            [15.913, 14.944, 16.012, 14.845],
            [15.411, 16.379, 15.312, 16.478],
            [16.379, 15.411, 16.478, 15.312],
            [15.877, 16.846, 15.778, 16.945],
            [16.846, 15.877, 16.945, 15.778],
            [16.343, 17.312, 16.244, 17.411],
            [17.312, 16.343, 17.411, 16.244],
            [16.809, 17.778, 16.71, 17.877],
            [17.778, 16.809, 17.877, 16.71],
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
            [12.75, 2.93, 12.75, 3.07],
            [12.75, 1.57, 12.75, 1.43],
            [14.376, 2.93, 14.376, 3.07],
            [14.376, 1.57, 14.376, 1.43],
            [16.003, 1.57, 16.003, 1.43],
            [17.629, 1.57, 17.629, 1.43],
            [18.43, 3.756, 18.57, 3.756],
            [17.07, 5.382, 16.93, 5.382],
            [18.43, 5.382, 18.57, 5.382],
            [17.07, 7.009, 16.93, 7.009],
            [18.43, 7.009, 18.57, 7.009],
            [15.249, 3.789, 15.15, 3.69],
            [16.211, 4.751, 16.31, 4.85],
            [14.099, 4.939, 14, 4.84],
            [15.061, 5.901, 15.16, 6],
            [12.949, 6.089, 12.85, 5.99],
            [13.911, 7.051, 14.01, 7.15],
          ],
        ],
        [
          1,
          "stroke",
          [
            [12.75, 2.93, 12.75, 3.07],
            [12.75, 1.57, 12.75, 1.43],
            [14.376, 2.93, 14.376, 3.07],
            [14.376, 1.57, 14.376, 1.43],
            [16.003, 1.57, 16.003, 1.43],
            [17.629, 1.57, 17.629, 1.43],
            [18.43, 3.756, 18.57, 3.756],
            [17.07, 5.382, 16.93, 5.382],
            [18.43, 5.382, 18.57, 5.382],
            [17.07, 7.009, 16.93, 7.009],
            [18.43, 7.009, 18.57, 7.009],
            [15.249, 3.789, 15.15, 3.69],
            [16.211, 4.751, 16.31, 4.85],
            [14.099, 4.939, 14, 4.84],
            [15.061, 5.901, 15.16, 6],
            [12.949, 6.089, 12.85, 5.99],
            [13.911, 7.051, 14.01, 7.15],
          ],
        ],
        [
          2,
          "stroke",
          [
            [12.75, 2.93, 12.75, 3.07],
            [12.75, 1.57, 12.75, 1.43],
            [14.376, 2.93, 14.376, 3.07],
            [14.376, 1.57, 14.376, 1.43],
            [16.003, 1.57, 16.003, 1.43],
            [17.629, 1.57, 17.629, 1.43],
            [18.43, 3.756, 18.57, 3.756],
            [17.07, 5.382, 16.93, 5.382],
            [18.43, 5.382, 18.57, 5.382],
            [17.07, 7.009, 16.93, 7.009],
            [18.43, 7.009, 18.57, 7.009],
            [15.249, 3.789, 15.15, 3.69],
            [16.211, 4.751, 16.31, 4.85],
            [14.099, 4.939, 14, 4.84],
            [15.061, 5.901, 15.16, 6],
            [12.949, 6.089, 12.85, 5.99],
            [13.911, 7.051, 14.01, 7.15],
          ],
        ],
        [
          3,
          "stroke",
          [
            [12.75, 2.93, 12.75, 3.07],
            [12.75, 1.57, 12.75, 1.43],
            [14.376, 2.93, 14.376, 3.07],
            [14.376, 1.57, 14.376, 1.43],
            [16.003, 1.57, 16.003, 1.43],
            [17.629, 1.57, 17.629, 1.43],
            [18.43, 3.756, 18.57, 3.756],
            [17.07, 5.382, 16.93, 5.382],
            [18.43, 5.382, 18.57, 5.382],
            [17.07, 7.009, 16.93, 7.009],
            [18.43, 7.009, 18.57, 7.009],
            [15.249, 3.789, 15.15, 3.69],
            [16.211, 4.751, 16.31, 4.85],
            [14.099, 4.939, 14, 4.84],
            [15.061, 5.901, 15.16, 6],
            [12.949, 6.089, 12.85, 5.99],
            [13.911, 7.051, 14.01, 7.15],
          ],
        ],
      ],
      kebab: [
        [
          0,
          "fill",
          [
            [11.65, 3.819, 11.79, 3.821],
            [11.167, 4.987, 11.266, 5.086],
            [10, 5.47, 10, 5.61],
            [8.833, 4.987, 8.734, 5.086],
            [8.35, 3.82, 8.21, 3.82],
            [8.833, 2.653, 8.734, 2.554],
            [10, 2.17, 10, 2.03],
            [11.167, 2.653, 11.266, 2.554],
            [11.65, 3.821, 11.79, 3.819],
          ],
        ],
        [
          1,
          "fill",
          [
            [11.65, 9.999, 11.79, 10.001],
            [11.167, 11.167, 11.266, 11.266],
            [10, 11.65, 10, 11.79],
            [8.833, 11.167, 8.734, 11.266],
            [8.35, 10, 8.21, 10],
            [8.833, 8.833, 8.734, 8.734],
            [10, 8.35, 10, 8.21],
            [11.167, 8.833, 11.266, 8.734],
            [11.65, 10.001, 11.79, 9.999],
          ],
        ],
        [
          2,
          "fill",
          [
            [11.65, 16.179, 11.79, 16.181],
            [11.167, 17.347, 11.266, 17.446],
            [10, 17.83, 10, 17.97],
            [8.833, 17.347, 8.734, 17.446],
            [8.35, 16.18, 8.21, 16.18],
            [8.833, 15.013, 8.734, 14.914],
            [10, 14.53, 10, 14.39],
            [11.167, 15.013, 11.266, 14.914],
            [11.65, 16.181, 11.79, 16.179],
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
            [10.802, 5.925, 10.703, 5.827],
            [11.838, 6.955, 11.937, 7.053],
            [9.917, 6.815, 9.818, 6.717],
            [10.953, 7.845, 11.052, 7.943],
            [9.032, 7.705, 8.933, 7.607],
            [10.068, 8.735, 10.167, 8.833],
            [8.147, 8.595, 8.048, 8.497],
            [9.183, 9.625, 9.282, 9.723],
            [7.05, 10, 6.91, 10],
            [8.147, 11.405, 8.048, 11.503],
            [9.183, 10.375, 9.282, 10.277],
            [9.032, 12.295, 8.933, 12.393],
            [10.068, 11.265, 10.167, 11.167],
            [9.917, 13.185, 9.818, 13.283],
            [10.953, 12.155, 11.052, 12.057],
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
            [9.428, 8.434, 9.329, 8.534],
            [10.414, 7.441, 10.513, 7.341],
            [9.428, 11.566, 9.329, 11.466],
            [10.414, 12.559, 10.513, 12.659],
            [12.62, 10, 12.92, 10],
            [8.27, 6.299, 8.17, 6.201],
            [8.27, 13.701, 8.17, 13.799],
          ],
        ],
        [
          1,
          "fill",
          [
            [8.22, 5.59, 8.22, 5.45],
            [8.22, 6.91, 8.22, 7.05],
            [8.88, 6.25, 9.02, 6.25],
            [7.56, 6.25, 7.42, 6.25],
          ],
        ],
        [
          2,
          "fill",
          [
            [8.22, 13.09, 8.22, 12.95],
            [8.22, 14.41, 8.22, 14.55],
            [8.88, 13.75, 9.02, 13.75],
            [7.56, 13.75, 7.42, 13.75],
          ],
        ],
      ],
      "plan caret open": [
        [
          0,
          "stroke",
          [
            [9.128, 8.434, 9.029, 8.534],
            [10.114, 7.441, 10.213, 7.341],
            [9.128, 11.566, 9.029, 11.466],
            [10.114, 12.559, 10.213, 12.659],
            [12.32, 10, 12.62, 10],
            [7.97, 6.299, 7.87, 6.201],
            [7.97, 13.701, 7.87, 13.799],
          ],
        ],
        [
          1,
          "fill",
          [
            [7.92, 5.59, 7.92, 5.45],
            [7.92, 6.91, 7.92, 7.05],
            [8.58, 6.25, 8.72, 6.25],
            [7.26, 6.25, 7.12, 6.25],
          ],
        ],
        [
          2,
          "fill",
          [
            [7.92, 13.09, 7.92, 12.95],
            [7.92, 14.41, 7.92, 14.55],
            [8.58, 13.75, 8.72, 13.75],
            [7.26, 13.75, 7.12, 13.75],
          ],
        ],
      ],
      "carousel left": [
        [
          0,
          "stroke",
          [
            [9.688, 8.434, 9.589, 8.534],
            [10.674, 7.441, 10.773, 7.341],
            [9.688, 11.566, 9.589, 11.466],
            [10.674, 12.559, 10.773, 12.659],
            [12.88, 10, 13.18, 10],
            [8.53, 6.299, 8.43, 6.201],
            [8.53, 13.701, 8.43, 13.799],
          ],
        ],
        [
          1,
          "fill",
          [
            [8.48, 5.59, 8.48, 5.45],
            [8.48, 6.91, 8.48, 7.05],
            [9.14, 6.25, 9.28, 6.25],
            [7.82, 6.25, 7.68, 6.25],
          ],
        ],
        [
          2,
          "fill",
          [
            [8.48, 13.09, 8.48, 12.95],
            [8.48, 14.41, 8.48, 14.55],
            [9.14, 13.75, 9.28, 13.75],
            [7.82, 13.75, 7.68, 13.75],
          ],
        ],
      ],
      "carousel right": [
        [
          0,
          "stroke",
          [
            [9.428, 8.434, 9.329, 8.534],
            [10.414, 7.441, 10.513, 7.341],
            [9.428, 11.566, 9.329, 11.466],
            [10.414, 12.559, 10.513, 12.659],
            [12.62, 10, 12.92, 10],
            [8.27, 6.299, 8.17, 6.201],
            [8.27, 13.701, 8.17, 13.799],
          ],
        ],
        [
          1,
          "fill",
          [
            [8.22, 5.59, 8.22, 5.45],
            [8.22, 6.91, 8.22, 7.05],
            [8.88, 6.25, 9.02, 6.25],
            [7.56, 6.25, 7.42, 6.25],
          ],
        ],
        [
          2,
          "fill",
          [
            [8.22, 13.09, 8.22, 12.95],
            [8.22, 14.41, 8.22, 14.55],
            [8.88, 13.75, 9.02, 13.75],
            [7.56, 13.75, 7.42, 13.75],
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
            [10, 16.85, 10, 17.15],
            [7.87, 6.97, 7.97, 7.07],
            [6.88, 6.03, 6.78, 5.93],
            [12.13, 6.97, 12.03, 7.07],
            [13.12, 6.03, 13.22, 5.93],
            [4.34, 9.68, 4.13, 9.9],
            [15.66, 9.68, 15.87, 9.9],
            [10, 3.15, 10, 2.85],
            [4.75, 9.85, 4.75, 10.15],
            [15.25, 9.85, 15.25, 10.15],
          ],
        ],
      ],
      "arrow down": [
        [
          0,
          "stroke",
          [
            [10.68, 9.8, 10.82, 9.8],
            [9.32, 9.8, 9.18, 9.8],
            [10, 3.15, 10, 2.85],
            [7.87, 13.03, 7.97, 12.93],
            [6.88, 13.97, 6.78, 14.07],
            [12.13, 13.03, 12.03, 12.93],
            [13.12, 13.97, 13.22, 14.07],
            [4.34, 10.32, 4.13, 10.1],
            [15.66, 10.32, 15.87, 10.1],
            [10, 16.85, 10, 17.15],
            [4.75, 10.15, 4.75, 9.85],
            [15.25, 10.15, 15.25, 9.85],
          ],
        ],
      ],
      check: [
        [
          0,
          "stroke",
          [
            [4.73, 13.74, 4.63, 13.83],
            [5.77, 12.86, 5.87, 12.77],
            [12.52, 10.39, 12.63, 10.47],
            [11.48, 9.51, 11.37, 9.43],
            [2.83, 10.45, 2.7, 10.3],
            [17.17, 3.75, 17.29, 3.6],
            [7.25, 16.3, 7.25, 16.5],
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
      "plan caret open": [false, true, true],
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

    // catalog/table/basic-data-table@sorted-open and @sorted-over-ascending, in both themes.
    it.each([
      ["light", "rgba(94, 93, 96, 0.13)"],
      ["dark", "rgba(121, 124, 129, 0.3)"],
    ] as const)("rules Clear Sort off in Slack's gray in %s", async (theme, color) => {
      const page = await harness.open({
        ...(await fixture("catalog/table/numeric-sort-data-table")),
        theme,
      });
      const header = page.getByRole("columnheader", { name: "Amount" }).getByRole("button");
      await header.click();
      await page.getByRole("menuitemradio", { name: "Ascending" }).click();
      await header.click();
      const rule = await page
        .locator(".sbk-data-table__sort-separator")
        .evaluate((el) => getComputedStyle(el, "::before").borderTopColor);
      expect(rule).toBe(color);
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

    // The styles Slack's recording lists for the current page's button (page-2 in the recordings of
    // catalog/table/paginated-data-table, light and dark), and the click in many-items@second-page.
    for (const [theme, blend, hovered, pressed] of [
      ["light", "multiply", "rgba(10, 64, 50, 0.13)", "rgba(10, 64, 50, 0.22)"],
      ["dark", "lighten", "rgba(216, 245, 233, 0.08)", "rgba(216, 245, 233, 0.18)"],
    ] as const) {
      it(`tints the current page's button in ${theme} under the pointer, pressed and focused`, async () => {
        const page = await harness.open({
          ...(await fixture("catalog/table/paginated-data-table")),
          theme,
        });
        const current = page.locator('.sbk-data-table__page-btn[aria-current="page"]');
        const look = () =>
          current.evaluate((el) => {
            const { backgroundImage, backgroundBlendMode } = getComputedStyle(el);
            return [el.textContent, backgroundImage, backgroundBlendMode];
          });
        const tint = (color: string) => `linear-gradient(${color}, ${color})`;
        await becomes(look, ["1", "none", "normal"]);
        await current.hover();
        await becomes(look, ["1", tint(hovered), blend]);
        await page.mouse.down();
        await becomes(look, ["1", tint(pressed), blend]);
        await page.mouse.up();

        await page.getByRole("button", { name: "2", exact: true }).click();
        await page.mouse.move(0, 0);
        await becomes(look, ["2", tint(hovered), blend]);
        // catalog/table/paginated-data-table@page-2: no tint while the arrow has the focus.
        await page.getByRole("button", { name: "Previous page" }).focus();
        await becomes(look, ["2", "none", "normal"]);
      });
    }
  });

  // The green fill that marks the current page is gone in forced colors, so an outline marks it.
  describe("the current page of a data table in forced colors", () => {
    it("is outlined without changing its size, and no other page is", async () => {
      const page = await harness.open(await fixture("catalog/table/paginated-data-table"));
      const buttons = () =>
        page.locator(".sbk-data-table__page-btn").evaluateAll((all) =>
          all.map((el) => {
            const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(el);
            return {
              size: [el.clientWidth, el.clientHeight],
              current: el.getAttribute("aria-current"),
              outline: outlineStyle === "none" ? "none" : `${outlineWidth} ${outlineOffset}`,
            };
          }),
        );
      const before = await buttons();
      expect(before.length).toBeGreaterThan(1);
      expect(before.map(({ outline }) => outline)).toEqual(before.map(() => "none"));

      await page.emulateMedia({ forcedColors: "active" });
      // Not every engine can emulate forced colors; where it can't, the media query never applies.
      if (!(await page.evaluate(() => matchMedia("(forced-colors: active)").matches))) return;
      expect(await buttons()).toEqual(
        before.map((button) => ({
          ...button,
          outline: button.current === "page" ? "1px -1px" : "none",
        })),
      );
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
    // At rest: catalog/table/basic-data-table@filter-match. Under the pointer and with keyboard focus
    // (the next test): checked in Block Kit Builder on 2 January 2027, in light and dark.
    it("leaves Clear without an underline until the pointer is on it", async () => {
      const page = await harness.open(await fixture("catalog/table/basic-data-table"));
      await page.getByRole("button", { name: "Search table" }).click();
      await page.locator(".sbk-data-table__filter-input").fill("a");
      await page.mouse.move(0, 0);
      const atRest = await style(page, ".sbk-data-table__filter-clear");
      expect(atRest.textDecorationLine).toBe("none");
      await page.locator(".sbk-data-table__filter-clear").hover();
      const hovered = await style(page, ".sbk-data-table__filter-clear");
      expect(hovered.textDecorationLine).toBe("underline");
    });

    it("underlines Clear and rings it while it has keyboard focus, as Slack does", async () => {
      const page = await harness.open(await fixture("catalog/table/basic-data-table"));
      await page.getByRole("button", { name: "Search table" }).click();
      await page.locator(".sbk-data-table__filter-input").fill("a");
      await page.mouse.move(0, 0);
      await tabTo(page, ".sbk-data-table__filter-clear");
      const clear = page.locator(".sbk-data-table__filter-clear");
      const { textDecorationLine, boxShadow, outlineStyle } = await style(
        page,
        ".sbk-data-table__filter-clear",
      );
      expect(textDecorationLine).toBe("underline");
      expect(boxShadow).toStartWith("rgb(18, 100, 163) 0px 0px 0px 1px, ");
      expect(boxShadow).toEndWith(" 0px 0px 0px 5px");
      expect(outlineStyle).toBe("none");
      expect(await clear.evaluate((el) => getComputedStyle(el).borderRadius)).toBe("8px");
    });

    // Checked in Block Kit Builder on 2 January 2027, in light and dark.
    it.each([
      ["light", "rgb(124, 122, 127)"],
      ["dark", "rgb(121, 124, 129)"],
    ] as const)(
      "gives the filter box Slack's gray border while Clear has focus in %s",
      async (theme, gray) => {
        const page = await harness.open({
          ...(await fixture("catalog/table/basic-data-table")),
          theme,
        });
        await page.getByRole("button", { name: "Search table" }).click();
        const input = page.locator(".sbk-data-table__filter-input");
        await input.fill("a");
        await page.mouse.move(0, 0);
        await tabTo(page, ".sbk-data-table__filter-clear");
        await settle(page);
        const unfocused = await style(page, ".sbk-data-table__filter");
        expect(unfocused.borderTopColor).toBe(gray);
        expect(unfocused.boxShadow).toBe("none");
        await input.focus();
        await settle(page);
        const focused = await style(page, ".sbk-data-table__filter");
        expect(focused.borderTopColor).toBe("rgba(0, 0, 0, 0)");
        expect(focused.boxShadow).toEndWith(" 0px 0px 0px 5px");
      },
    );

    // catalog/table/basic-data-table@filter-match: a 16.25px line in the middle of the field.
    it("sets Clear on Slack's 16.25px line", async () => {
      const page = await harness.open(await fixture("catalog/table/basic-data-table"));
      await page.getByRole("button", { name: "Search table" }).click();
      await page.locator(".sbk-data-table__filter-input").fill("a");
      const line = await page.evaluate(() => {
        const button = document.querySelector(".sbk-data-table__filter-clear")!;
        const field = document.querySelector(".sbk-data-table__filter")!.getBoundingClientRect();
        const clear = button.getBoundingClientRect();
        return {
          height: getComputedStyle(button).lineHeight,
          offCenter: clear.y + clear.height / 2 - (field.y + field.height / 2),
        };
      });
      expect(line.height).toBe("16.25px");
      // WebKit rounds the box to whole pixels, an eighth of a pixel off.
      expect(Math.abs(line.offCenter)).toBeLessThan(0.2);
    });
  });

  describe("data table view button", () => {
    const VIEW = '[aria-label="View Data table"]';
    /** What's painted down the middle of the button's top edge: five pixels above it, two in it. */
    const topEdge = async (page: Page) => {
      const { PNG } = await import("pngjs");
      const { x, y, width } = (await page.locator(VIEW).boundingBox())!;
      const clip = { x: Math.round(x + width / 2), y: Math.round(y) - 5, width: 1, height: 7 };
      const { data } = PNG.sync.read(await page.screenshot({ clip }));
      return Array.from({ length: 7 }, (_, i) => data.subarray(i * 4, i * 4 + 3).toString("hex"));
    };

    // Checked in Block Kit Builder on 2 January 2027, in light and dark: the ring's line is on the
    // button's border, not around it. The halo is Slack's `color-mix(in srgb, <ring> 30%, transparent)`:
    // on a page with only that shadow, WebKit on macOS paints the dark one #1f4555, and WebKit on Linux
    // and the other engines #1f4655.
    const darkHalo = engine === "webkit" && process.platform === "darwin" ? "1f4555" : "1f4655";
    it.each([
      ["light", "ffffff", "b7d0e3", "1264a3"],
      ["dark", "1a1d21", darkHalo, "2ba5ce"],
    ] as const)(
      "gets Slack's focus ring one Tab after Clear in %s",
      async (theme, background, halo, line) => {
        const page = await harness.open({
          ...(await fixture("catalog/table/basic-data-table")),
          theme,
        });
        await page.getByRole("button", { name: "Search table" }).click();
        await page.locator(".sbk-data-table__filter-input").fill("a");
        await tabTo(page, ".sbk-data-table__filter-clear");
        await tabTo(page, VIEW, 1);
        await settle(page);
        expect(await topEdge(page)).toEqual([background, halo, halo, halo, halo, line, background]);
      },
    );

    it("gets no focus ring from a click", async () => {
      const page = await harness.open(await fixture("catalog/table/basic-data-table"));
      const atRest = await topEdge(page);
      await page.locator(VIEW).click();
      await settle(page);
      expect(await topEdge(page)).toEqual(atRest);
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

  // extra/fidelity/table/rows-30@table-hover, @full-table.
  describe("a table of more than ten rows", () => {
    const raw = (text: string) => ({ type: "raw_text", text });
    const long: Mount = {
      blocks: [
        {
          type: "table",
          rows: Array.from({ length: 60 }, (_, i) => [raw(`Row ${i}`), raw(`Task ${i}`)]),
        },
      ],
    };
    const BUTTON = ".sbk-table__open";
    const shown = (page: Page) =>
      page.locator(BUTTON).evaluate((el) => {
        const { opacity, transform } = getComputedStyle(el);
        return { opacity, transform };
      });

    it("shows the button in its middle with the pointer on it, and hides it again", async () => {
      const page = await harness.open(long);
      expect(await shown(page)).toEqual({ opacity: "0", transform: "matrix(1, 0, 0, 1, 0, -12)" });
      await page.locator(".sbk-table").hover({ position: { x: 20, y: 60 } });
      await settle(page);
      expect(await shown(page)).toEqual({ opacity: "1", transform: "none" });
      const table = (await page.locator(".sbk-table").boundingBox())!;
      const button = (await page.locator(BUTTON).boundingBox())!;
      expect(button.height).toBe(24);
      const middle = (box: Box) => [box.x + box.width / 2, box.y + box.height / 2];
      middle(button).forEach((at, i) =>
        expect(Math.abs(at - middle(table)[i]!)).toBeLessThanOrEqual(0.5),
      );
      await page.mouse.move(0, 0);
      await settle(page);
      expect((await shown(page)).opacity).toBe("0");
    });

    it("shows the button to the keyboard, and Enter opens every row", async () => {
      const page = await harness.open(long);
      await tabTo(page, BUTTON);
      await settle(page);
      expect((await shown(page)).opacity).toBe("1");
      expect((await style(page, BUTTON)).boxShadow).toContain("0px 0px 0px 5px");
      expect((await style(page, ".sbk-hover-actions")).opacity).toBe("0");
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: "Table" });
      expect(await dialog.locator("tr").count()).toBe(60);
      await page.keyboard.press("Escape");
      expect(await dialog.count()).toBe(0);
      expect(await page.locator(BUTTON).evaluate((el) => el === document.activeElement)).toBe(true);
    });

    it("opens on a click on a cell, and scrolls to the last row", async () => {
      const page = await harness.open(long);
      const cell = (await page.getByText("Task 3", { exact: true }).boundingBox())!;
      await page.mouse.click(cell.x + 4, cell.y + 4);
      const last = page.getByRole("dialog").getByText("Task 59", { exact: true });
      await last.scrollIntoViewIfNeeded();
      await settle(page);
      const edges = page.locator(".sbk-chart-table__edges");
      expect((await last.boundingBox())!.height).toBeGreaterThan(0);
      expect(await edges.getAttribute("data-above")).not.toBeNull();
    });

    // Playwright hides the scrollbars of its Chromium, so nothing is drawn to measure there.
    if (engine === "chromium") {
      it("gives the dialog's scrollbar a thumb as long as Slack's", async () => {
        const page = await harness.open(long);
        await tabTo(page, BUTTON);
        await page.keyboard.press("Enter");
        const thumb = () =>
          page.locator(".sbk-chart-table__content").evaluate((el) => {
            const { minHeight } = getComputedStyle(el, "::-webkit-scrollbar-thumb");
            // Its border of 4px on each side is transparent.
            const drawn = parseFloat(minHeight) - 8;
            return drawn - el.clientHeight ** 2 / el.scrollHeight;
          });
        expect(await thumb()).toBeCloseTo(0, 1);
        await page.setViewportSize({ width: 1000, height: 500 });
        await settle(page);
        expect(await thumb()).toBeCloseTo(0, 1);
      });
    }

    if (engine === "webkit") {
      it("draws the dialog's scrollbar with a thumb as long as Slack's", async () => {
        const { PNG } = await import("pngjs");
        const page = await harness.open(long);
        await tabTo(page, BUTTON);
        await page.keyboard.press("Enter");
        const content = page.locator(".sbk-chart-table__content");
        const size = () => content.evaluate((el) => [el.clientHeight, el.scrollHeight] as const);
        /** The length of the thumb in the middle of the scrollbar, from a screenshot. */
        const thumb = async () => {
          const { x, y, width, height } = (await content.boundingBox())!;
          const clip = { x: Math.round(x + width) - 8, y, width: 1, height };
          const png = PNG.sync.read(await page.screenshot({ clip }));
          return Array.from({ length: png.height }, (_, i) => png.data[i * 4]!).filter(
            (red) => red < 200,
          ).length;
        };
        await page.setViewportSize({ width: 1000, height: 700 });
        await settle(page);
        const [visible, all] = await size();
        expect(Math.abs((await thumb()) - visible ** 2 / all)).toBeLessThanOrEqual(1.5);
        // With 4px out of view, it fills the track, which ends 4px from both ends.
        await page.setViewportSize({ width: 1000, height: 700 + all - visible - 4 });
        await settle(page);
        expect(await size()).toEqual([all - 4, all]);
        expect(Math.abs((await thumb()) - (all - 12))).toBeLessThanOrEqual(1.5);
      });
    }

    it("gives the focus to the button when a click on a cell opened the table", async () => {
      const page = await harness.open(long);
      const cell = (await page.getByText("Task 3", { exact: true }).boundingBox())!;
      await page.mouse.click(cell.x + 4, cell.y + 4);
      expect(await page.getByRole("dialog").count()).toBe(1);
      await page.keyboard.press("Escape");
      expect(await page.getByRole("dialog").count()).toBe(0);
      expect(await page.locator(BUTTON).evaluate((el) => el === document.activeElement)).toBe(true);
    });

    it("stays closed after a drag over the table", async () => {
      const page = await harness.open(long);
      const cell = (await page.getByText("Task 3", { exact: true }).boundingBox())!;
      await page.mouse.move(cell.x + 4, cell.y + 4);
      await page.mouse.down();
      await page.mouse.move(cell.x + 40, cell.y + 40, { steps: 4 });
      await page.mouse.up();
      expect(await page.getByRole("dialog").count()).toBe(0);
    });

    it("goes back to its first column when the focus leaves a link in a hidden one", async () => {
      const cell = (row: number, column: number) => {
        const link = { type: "link", url: "https://example.com", text: "Notes" };
        return row === 1 && column === 19
          ? { type: "rich_text", elements: [{ type: "rich_text_section", elements: [link] }] }
          : raw(`Cell ${row}-${column}`);
      };
      const rows = Array.from({ length: 12 }, (_, r) =>
        Array.from({ length: 20 }, (_, c) => cell(r, c)),
      );
      const page = await harness.open({ blocks: [{ type: "table", rows }] });
      const scrolled = () => page.locator(".sbk-table__cut").evaluate((el) => el.scrollLeft);
      await page.getByRole("link", { name: "Notes" }).focus();
      await becomes(async () => (await scrolled()) > 0, true);
      await page.locator(BUTTON).focus();
      await becomes(scrolled, 0);
    });
  });

  // No reference shows a right-to-left page: these hold ours to what a reader needs there.
  describe("on a right-to-left page", () => {
    const raw = (text: string) => ({ type: "raw_text", text });
    const rich = (text: string) => ({
      type: "rich_text",
      elements: [{ type: "rich_text_section", elements: [{ type: "text", text }] }],
    });
    const data = [-2, 3, -1].map((value, i) => ({ label: ["Jan", "Feb", "Mar"][i], value }));
    const chart = {
      type: "data_visualization",
      title: "Profit and loss per month",
      chart: {
        type: "line",
        series: [{ name: "Profit", data }],
        axis_config: { categories: data.map((d) => d.label) },
      },
    };
    const table = {
      type: "table",
      rows: [
        [raw("Name of the month"), raw("Change")],
        [raw("Jan"), raw("-2")],
        [raw("Feb"), rich("-2")],
      ],
    };
    const markdown = {
      type: "markdown",
      text: "| Name of the month | Change |\n|---|---|\n| Jan | **-2** |",
    };
    const dataTable = {
      type: "data_table",
      caption: "Changes",
      rows: [
        [raw("Name"), raw("Change"), raw("Remark")],
        [raw("Jan"), { type: "raw_number", value: -2, text: "-2" }, raw("long ".repeat(30))],
        [raw("Feb"), rich("-2"), raw("-2")],
      ],
    };
    const image = {
      type: "image",
      alt_text: "A gray square",
      image_url: `data:image/svg+xml,${encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="gray"/></svg>',
      )}`,
    };
    /** The block at the right of a wide page, with room for a menu on either side of its buttons. */
    const rtl = async (block: object) => {
      const page = await harness.open({ blocks: [block] } as Mount, {
        viewport: { width: 1300, height: 700 },
      });
      await page.evaluate(() => {
        document.documentElement.setAttribute("dir", "rtl");
        document.body.style.padding = "0 330px";
      });
      await settle(page);
      return page;
    };
    const box = async (page: Page, selector: string) =>
      (await page.locator(selector).first().boundingBox())!;

    /** The pieces of text in `host` that `cover` overlaps. */
    const covered = (page: Page, host: string, cover: string) =>
      page
        .locator(host)
        .first()
        .evaluate((host, cover) => {
          const over = host.querySelector(cover)!;
          const a = over.getBoundingClientRect();
          const texts = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
          const hit: string[] = [];
          for (let text = texts.nextNode(); text; text = texts.nextNode()) {
            if (over.contains(text)) continue;
            const range = document.createRange();
            range.selectNodeContents(text);
            for (const b of range.getClientRects()) {
              const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
              const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
              if (across > 0 && down > 0) hit.push(text.textContent!);
            }
          }
          return hit;
        }, cover);

    for (const [name, block, inset] of [
      ["chart", chart, 92],
      ["table", table, 12],
      ["image", image, 10],
    ] as const) {
      it(`floats the buttons of ${name === "image" ? "an" : "a"} ${name} at the left, off its text`, async () => {
        const page = await rtl(block);
        const [host, buttons] = [".sbk-hover-actions-host", ".sbk-hover-actions"];
        expect(await covered(page, host, buttons)).toEqual([]);
        const [outer, inner] = [await box(page, host), await box(page, buttons)];
        expect(inner.x - outer.x).toBeCloseTo(inset, 0);
      });
    }

    // Labels turned 45° push the axis in, and a long title reaches the other side of the card.
    for (const [name, width, label, title] of [
      ["wide", 1300, "Jan", "Profit and loss"],
      ["narrow", 1070, "January 2026", "Profit and loss per month of our shops"],
    ] as const) {
      it(`floats a ${name} chart's buttons clear of its title and long numbers`, async () => {
        const long = Array.from({ length: 6 }, (_, i) => ({
          label: `${label} ${i}`,
          value: i % 2 ? 1500 : -1500,
        }));
        const page = await rtl({
          ...chart,
          title,
          chart: {
            type: "line",
            series: [{ name: "Profit", data: long }],
            axis_config: { categories: long.map((d) => d.label), y_label: "Change (%)" },
          },
        });
        await page.setViewportSize({ width, height: 700 });
        await settle(page);
        expect(await page.locator(".sbk-chart--rotated").count()).toBe(name === "narrow" ? 1 : 0);
        expect(await page.locator(".sbk-chart__tick", { hasText: "1,500" }).count()).toBe(2);
        expect(await covered(page, ".sbk-hover-actions-host", ".sbk-hover-actions")).toEqual([]);
      });
    }

    it("leaves a chart's buttons at the top right in a left-to-right part", async () => {
      const page = await rtl(chart);
      await page.evaluate(() => document.body.setAttribute("dir", "ltr"));
      await settle(page);
      const host = await box(page, ".sbk-hover-actions-host");
      const buttons = await box(page, ".sbk-hover-actions");
      expect([buttons.y - host.y, host.x + host.width - buttons.x - buttons.width]).toEqual([
        16, 16,
      ]);
    });

    it("keeps the order of an axis title", async () => {
      const page = await rtl({
        ...chart,
        chart: {
          ...chart.chart,
          axis_config: { ...chart.chart.axis_config, x_label: "Change (%)", y_label: "Change (%)" },
        },
      });
      // The vertical title is turned a quarter to the left, so it runs up the page.
      const starts = await page.evaluate(() =>
        [".sbk-dataviz__x-label", ".sbk-dataviz__y-label-text"].map((selector) => {
          const text = document.querySelector(selector)!.firstChild!;
          const [first, last] = [0, text.textContent!.length - 1].map((i) => {
            const range = document.createRange();
            range.setStart(text, i);
            range.setEnd(text, i + 1);
            return range.getBoundingClientRect();
          });
          return [last!.x - first!.x > 20, first!.y - last!.y > 20];
        }),
      );
      expect(starts).toEqual([
        [true, false],
        [false, true],
      ]);
    });

    it("expands a cut-off cell from its left end, not over the start of its text", async () => {
      const page = await rtl(dataTable);
      const cell = await box(page, ".sbk-data-table__cell:has(.sbk-data-table__expand-wrap)");
      const button = await box(page, ".sbk-data-table__expand-wrap");
      // 4px inside the table's 1px edge, which the last cell draws.
      expect(button.x - cell.x).toBeCloseTo(5, 0);
    });

    it("clears a data table's filter from the other end than its text", async () => {
      const page = await rtl(dataTable);
      await page.getByRole("button", { name: "Search table" }).click();
      await page.keyboard.type("Jan");
      const field = await box(page, ".sbk-data-table__filter-wrap");
      const clear = await box(page, ".sbk-data-table__filter-clear");
      expect(clear.x - field.x).toBeCloseTo(8, 0);
      expect(clear.x + clear.width).toBeLessThan(field.x + field.width / 2);
    });

    // Left to right, a chart's menu opens to the right of its button, an image's 4px to the left and
    // a data table's below it, 1px in from its left edge.
    for (const [name, block, gap] of [
      ["chart", chart, ({ button, menu }: Boxes) => button.x - (menu.x + menu.width)],
      ["image", image, ({ button, menu }: Boxes) => menu.x - (button.x + button.width) - 4],
      [
        "data table",
        dataTable,
        ({ button, menu }: Boxes) => button.x + button.width - (menu.x + menu.width) - 1,
      ],
    ] as const) {
      it(`opens the menu of the ${name} on the other side`, async () => {
        const page = await rtl(block);
        const more = page.getByRole("button", { name: "More actions" });
        await page
          .locator(name === "data table" ? ".sbk-data-table" : ".sbk-hover-actions-host")
          .hover();
        await more.click();
        await settle(page);
        const button = (await more.boundingBox())!;
        expect(gap({ button, menu: await box(page, ".sbk-hover-actions__menu") })).toBeCloseTo(
          0,
          0,
        );
      });
    }

    /** How often "-2" is drawn in the page, and how often with its sign at the left. */
    const minusTwo = (page: Page) =>
      page.evaluate(() => {
        const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const signsAtLeft: boolean[] = [];
        for (let text = texts.nextNode(); text; text = texts.nextNode()) {
          if (text.textContent !== "-2" || !text.parentElement!.checkVisibility()) continue;
          const [sign, digit] = [0, 1].map((i) => {
            const range = document.createRange();
            range.setStart(text, i);
            range.setEnd(text, i + 1);
            return range.getBoundingClientRect().x;
          });
          signsAtLeft.push(sign! < digit!);
        }
        return signsAtLeft;
      });

    it("draws -2 as such in the cells of every table", async () => {
      expect(await minusTwo(await rtl(table))).toEqual([true, true]);
      expect(await minusTwo(await rtl(markdown))).toEqual([true]);
      expect(await minusTwo(await rtl(dataTable))).toEqual([true, true, true]);
    });

    it("draws -2 as such on a chart's axis, in its tooltip and in its table", async () => {
      const page = await rtl(chart);
      expect(await minusTwo(page)).toEqual([true]);
      const { x, y } = await box(page, ".sbk-chart__line");
      await page.mouse.move(x + 5, y + 20);
      await page.locator(".sbk-chart-tooltip--open").waitFor();
      expect(await minusTwo(page)).toEqual([true, true]);
      await page.getByRole("button", { name: "More actions" }).click();
      await page.getByRole("menuitem", { name: "View as table" }).click();
      await page.locator(".sbk-chart-table").waitFor();
      expect((await minusTwo(page)).slice(-1)).toEqual([true]);
    });

    it("keeps the numbers of a chart's axis left of its lines", async () => {
      const page = await rtl(chart);
      const axis = await box(page, ".sbk-chart__axis");
      const ticks = await page
        .locator(".sbk-chart__tick")
        .filter({ hasText: /^-?\d+$/ })
        .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().right));
      expect(ticks.length).toBeGreaterThan(3);
      for (const right of ticks) expect(axis.x - right).toBeGreaterThan(0);
    });
  });

  // The card opens in a layer of its own over the expanded cell's, and takes neither its place nor its
  // focus.
  it("follows a link from its card over an expanded cell, which only the second Escape closes", async () => {
    const text = (value: string) => ({ type: "raw_text", text: value });
    const url = "https://example.com/notes";
    const rest =
      " and more text than fits on one line of this cell, which cuts it off in the middle";
    const elements = [
      { type: "link", url, text: "The notes" },
      { type: "text", text: rest },
    ];
    const cell = { type: "rich_text", elements: [{ type: "rich_text_section", elements }] };
    const rows = [
      [text("Release"), text("Notes")],
      [text("One"), cell],
    ];
    const page = await harness.open({
      blocks: [{ type: "data_table", caption: "Releases", rows }],
    });
    await page.evaluate(() => {
      window.open = (to) => {
        document.title = String(to);
        return null;
      };
    });
    await page.getByRole("button", { name: "Expand cell" }).click();
    const dialog = page.getByRole("dialog", { name: "Cell content" });
    await dialog.getByRole("link").hover();
    await page.getByRole("button", { name: "Open in new tab" }).click();
    expect(await page.title()).toBe(url);
    // A press on the address selects in it, and leaves the focus in the cell too.
    const address = page.locator(".sbk-link-card__url");
    await address.dblclick();
    expect(await page.evaluate(() => String(getSelection()).length)).toBeGreaterThan(0);
    await page.keyboard.press("Escape");
    expect(await page.locator(".sbk-link-card").count()).toBe(0);
    expect(await dialog.count()).toBe(1);
    await page.keyboard.press("Escape");
    expect(await dialog.count()).toBe(0);
  });
});
