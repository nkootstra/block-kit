// Needs Chromium, Firefox and WebKit (`bunx playwright install chromium firefox webkit`); run with
// `bun run test:browser`.
//
// How controls look while they're hovered, pressed, focused or animating, checked in all three
// engines. jsdom doesn't load the stylesheet, so this is where interaction styles get tested.
// Expected values are Slack's, from its Block Kit stylesheet; where an engine legitimately paints
// something differently, the case says so. SBK_ENGINES=firefox,webkit runs only those engines, so
// CI can run each in its own job.
import { afterAll, afterEach, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { reveal } from "../probes";
import {
  createHarness,
  ENGINES,
  type Engine,
  type Harness,
  type Mount,
  paintedAt,
  settle,
  tabTo,
} from "./harness";
import { FIXTURES } from "../paths";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

const fixture = async (name: string): Promise<Mount> =>
  JSON.parse(await Bun.file(join(FIXTURES, `${name}.json`)).text());

const BLUE = "rgb(18, 100, 163)"; // #1264a3, Slack's focus ring and checked blue
const RED = "rgb(224, 30, 90)"; // #e01e5a, Slack's invalid focus ring
const TEXT = "rgb(29, 28, 29)"; // #1d1c1d
const SURFACE_SEC = "rgb(248, 248, 248)"; // #f8f8f8
const CONTENT_TER = "rgb(94, 93, 96)"; // #5e5d60, Slack's `content-ter`
const CONTENT_SEC = "rgb(69, 68, 71)"; // #454447, Slack's `content-sec`
const SLACK_CURVE = "cubic-bezier(0.36, 0.19, 0.29, 1)";
// Popovers open on whole pixels, as Slack's do (Popover.tsx), so their gaps are measured between
// whole-pixel edges: below 22.5px lines a field can end on a half pixel.

const plain = (text: string) => ({ type: "plain_text", text });
const option = (value: string) => ({ text: plain(value), value });

const PROPERTIES = [
  "backgroundColor",
  "backgroundImage",
  "borderTopColor",
  "borderTopWidth",
  "boxShadow",
  "color",
  "opacity",
  "outlineColor",
  "outlineOffset",
  "outlineStyle",
  "outlineWidth",
  "textDecorationLine",
  "transitionDuration",
  "transitionProperty",
  "transitionTimingFunction",
] as const;
type Style = Record<(typeof PROPERTIES)[number], string>;

/** The computed values this suite reads, copied out of the page. */
async function style(page: Page, selector: string): Promise<Style> {
  return page
    .locator(selector)
    .first()
    .evaluate(
      (el, properties) => {
        const s = getComputedStyle(el) as unknown as Record<string, string>;
        return Object.fromEntries(properties.map((p) => [p, s[p]!]));
      },
      [...PROPERTIES],
    ) as Promise<Style>;
}

/** The timing functions of a `transition-timing-function` list, split where commas separate them. */
const timings = (value: string) => value.match(/cubic-bezier\([^)]*\)|steps\([^)]*\)|[a-z-]+/g);
const list = (value: string) => value.split(/,\s*/);

/** Each channel within `tolerance` of the expected colour: blending rounds differently per engine. */
function expectColor(actual: [number, number, number], expected: [number, number, number]) {
  const tolerance = 2;
  const close = actual.every((c, i) => Math.abs(c - expected[i]!) <= tolerance);
  // Within tolerance, compare the expected colour with itself; otherwise show both.
  expect(close ? expected : actual).toEqual(expected);
}

/** The text of the focused element: a calendar day's number. */
const focused = (page: Page) => page.evaluate(() => document.activeElement?.textContent);

/** Leaves pointer modality on: after a click, a scripted focus is pointer focus, not keyboard. */
async function pointerFocus(page: Page, selector: string) {
  await page.mouse.click(790, 690);
  await page
    .locator(selector)
    .first()
    .evaluate((el) => (el as HTMLElement).focus());
}

/** Slack's `c-button`: color, background and border change over 80ms on one curve. */
async function expectSlackButtonTransition(page: Page, selector: string) {
  const s = await style(page, selector);
  expect({
    property: list(s.transitionProperty),
    duration: [...new Set(list(s.transitionDuration))],
    timing: [...new Set(timings(s.transitionTimingFunction))],
  }).toEqual({
    property: ["color", "background-color", "border-color"],
    duration: ["0.08s"],
    timing: [SLACK_CURVE],
  });
}

/** An input with a hint, and one whose hint the library writes for `dispatch_action`. */
const hints = (theme: "light" | "dark"): Mount => ({
  theme,
  blocks: [
    {
      type: "input",
      label: plain("Email"),
      hint: plain("We'll only use this for receipts."),
      element: { type: "plain_text_input", action_id: "e" },
    },
    {
      type: "input",
      label: plain("Search"),
      dispatch_action: true,
      element: {
        type: "plain_text_input",
        action_id: "q",
        dispatch_action_config: { trigger_actions_on: ["on_enter_pressed"] },
      },
    },
  ],
});

const engines = (process.env.SBK_ENGINES?.split(",") ?? Object.keys(ENGINES)) as Engine[];
for (const engine of engines) {
  if (!(engine in ENGINES)) throw new Error(`SBK_ENGINES: no engine "${engine}"`);
}

describe.each(engines)("%s", (engine) => {
  let harness: Harness;
  beforeAll(async () => {
    harness = await createHarness(engine);
  }, 120_000);
  // Optional chaining: when the browser fails to launch, the launch error is the one to report.
  afterEach(() => harness?.closePages());
  afterAll(() => harness?.close());

  describe("plan and task_card toggle pill", () => {
    // Slack's `toggleBarButtonSlim` cancels the toggle bar's hover tint.
    for (const [name, selector] of [
      ["agents/plan", ".sbk-plan__pill"],
      ["agents/task-card", "button.sbk-task-card__pill"],
    ] as const) {
      it(`${name}: stays transparent under the pointer`, async () => {
        const page = await harness.open(await fixture(`catalog/${name}`));
        await page.hover(selector);
        await settle(page);
        expect((await style(page, selector)).backgroundColor).toBe("rgba(0, 0, 0, 0)");
      });

      it(`${name}: shows an inset blue ring for keyboard focus`, async () => {
        const page = await harness.open(await fixture(`catalog/${name}`));
        await tabTo(page, selector);
        const s = await style(page, selector);
        expect([s.outlineStyle, s.outlineWidth, s.outlineColor, s.outlineOffset]).toEqual([
          "solid",
          "2px",
          BLUE,
          "-2px",
        ]);
      });
    }

    // Where Slack's status icons sit on the pill, from the references (catalog/agents/
    // task-card-statuses, plan, plan-error): the 12px sparkle 6.703px down at the pill's left edge,
    // the 13px check and warning half a pixel higher and further left, overhanging the 12px slot.
    // The references are Chromium's, so Chromium must match them exactly. Firefox and WebKit place
    // `vertical-align: middle` by their own reading of Lato's x-height, which varies by platform
    // (Firefox 0.236px higher; WebKit on Linux 0.25px lower), so they get 0.3px either way.
    const top = 6.703;
    const tolerance = engine === "chromium" ? 0.01 : 0.3;
    const SPARKLE = [0, top, 12, 12];
    const OVERHANG = [-0.5, top - 0.5, 13, 13];
    for (const [name, pill, expected] of [
      ["agents/task-card-statuses", ".sbk-task-card__pill", [SPARKLE, OVERHANG, OVERHANG]],
      ["agents/plan", ".sbk-plan__pill", [SPARKLE]],
      ["agents/plan-error", ".sbk-plan__pill", [SPARKLE]],
    ] as const) {
      it(`${name}: places each status icon where Slack's sits on the pill`, async () => {
        const page = await harness.open(await fixture(`catalog/${name}`));
        const icons = await page.locator(pill).evaluateAll((els) =>
          els.map((el) => {
            const p = el.getBoundingClientRect();
            const icon = el.querySelector("[class$='pill-icon'] svg")!.getBoundingClientRect();
            return [icon.x - p.x, icon.y - p.y, icon.width, icon.height];
          }),
        );
        expect(icons.length).toBe(expected.length);
        icons.forEach((box, i) =>
          box.forEach((value, j) =>
            expect(Math.abs(value - expected[i]![j]!)).toBeLessThanOrEqual(tolerance),
          ),
        );
      });
    }
  });

  describe("status icon colors", () => {
    // Slack paints a failed task's warning in its secondary content color, like the check, on a
    // task card's pill (catalog/agents/task-card-statuses) and on the plan's timeline
    // (catalog/agents/plan-error@expanded): no red.
    for (const [theme, gray] of [
      ["light", "rgb(69, 68, 71)"],
      ["dark", "rgb(185, 186, 189)"],
    ] as const) {
      it(`paints the warning gray, like the check, on a task card in ${theme}`, async () => {
        const page = await harness.open({
          ...(await fixture("catalog/agents/task-card-statuses")),
          theme,
        });
        const color = (selector: string) =>
          page
            .locator(selector)
            .first()
            .evaluate((el) => getComputedStyle(el).color);
        expect([
          await color(".sbk-status-icon--error"),
          await color(".sbk-status-icon--complete"),
        ]).toEqual([gray, gray]);
      });

      it(`paints the warning gray on the plan's timeline in ${theme}`, async () => {
        const page = await harness.open({ ...(await fixture("catalog/agents/plan-error")), theme });
        await page.click(".sbk-plan__pill");
        await settle(page);
        const color = await page
          .locator(".sbk-plan__task-icon .sbk-status-icon--error")
          .evaluate((el) => getComputedStyle(el).color);
        expect(color).toBe(gray);
      });
    }
  });

  describe("status icon drawings", () => {
    /** Each matching icon's shapes: their left, top, right and bottom inside the icon's own box. */
    const extents = (page: Page, selector: string) =>
      page.locator(selector).evaluateAll((svgs) =>
        svgs.map((svg) => {
          const box = svg.getBoundingClientRect();
          const corners = [...svg.querySelectorAll<SVGGraphicsElement>("path, circle")].flatMap(
            (shape) => {
              const b = shape.getBBox();
              const m = shape.getScreenCTM()!;
              return [
                [b.x, b.y],
                [b.x + b.width, b.y + b.height],
              ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
            },
          );
          const xs = corners.map((p) => p.x - box.x);
          const ys = corners.map((p) => p.y - box.y);
          return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        }),
      );
    /** The red channel of each screenshot pixel `[x, y]` of the first icon matching `selector`. */
    const pixels = async (page: Page, selector: string, points: [number, number][]) => {
      const { PNG } = await import("pngjs");
      const png = PNG.sync.read(
        await page.locator(selector).first().screenshot({ animations: "disabled" }),
      );
      return points.map(([x, y]) => png.data[(y * png.width + x) * 4]!);
    };
    const expanded = async () => {
      const page = await harness.open(await fixture("catalog/agents/plan-error"));
      await page.click(".sbk-plan__pill");
      await settle(page);
      return page;
    };

    // The icons are our own drawings, tuned against Slack's pixels (catalog/agents/
    // task-card-statuses, plan-error@expanded). These are each one's shapes inside its box, without
    // strokes, so a shape that moves, grows, shrinks or goes fails.
    const SHAPES = [
      ["the sparkle", ".sbk-status-icon--sparkle svg", [0.24, 0.66, 11.4, 11.4]],
      ["the check", ".sbk-status-icon--complete", [1.17, 1.17, 11.83, 11.83]],
      ["the warning", ".sbk-status-icon--error", [0.7, 1.37, 12.3, 11.6]],
    ] as const;
    for (const [what, selector, expected] of SHAPES) {
      it(`draws ${what} on a task card's pill at its tuned size`, async () => {
        const page = await harness.open(await fixture("catalog/agents/task-card-statuses"));
        const [box] = await extents(page, selector);
        box!.forEach((v, i) => expect(Math.abs(v - expected[i]!)).toBeLessThan(0.01));
      });
    }

    // The timeline's warning sits in a 12px slot, which narrows it to 12px.
    it("draws the plan timeline's dots and warning at their tuned size", async () => {
      const page = await expanded();
      const dots = await extents(page, ".sbk-status-icon--dot");
      const [warning] = await extents(page, ".sbk-plan__task-icon .sbk-status-icon--error");
      const near = (box: number[], expected: number[]) =>
        box.forEach((v, i) => expect(Math.abs(v - expected[i]!)).toBeLessThan(0.01));
      expect(dots.length).toBe(2);
      for (const dot of dots) near(dot, [0.25, 0.25, 4.75, 4.75]);
      near(warning!, [0.64, 1.76, 11.36, 11.21]);
    });

    /** Whether each point `[x, y]`, in the icon's 20-unit grid, is inside the shape's fill or stroke. */
    const inside = (page: Page, selector: string, part: "fill" | "stroke", points: number[][]) =>
      page
        .locator(selector)
        .first()
        .evaluate(
          (shape: SVGGeometryElement, [part, points]) =>
            points.map(([x, y]) =>
              part === "fill"
                ? shape.isPointInFill(new DOMPoint(x, y))
                : shape.isPointInStroke(new DOMPoint(x, y)),
            ),
          [part, points] as const,
        );

    // The edges inside each outline, which the extents above can't see: a point just inside and
    // one just outside each tuned edge, so a part that moves, grows, fattens or changes its line
    // caps fails.
    it("puts the sparkle's flanks where they were tuned", async () => {
      const page = await harness.open(await fixture("catalog/agents/task-card-statuses"));
      // The big star's upper-right flank, then each small star's, on the diagonal from its middle.
      expect(
        await inside(page, ".sbk-status-icon--sparkle svg path", "fill", [
          [9.5, 7.4],
          [10.1, 6.8],
          [16.7, 3.4],
          [17.1, 3],
          [16.7, 15.3],
          [17.1, 14.9],
        ]),
      ).toEqual([true, false, true, false, true, false]);
    });

    it("puts the check's ring edges, mark corner and round ends where they were tuned", async () => {
      const page = await harness.open(await fixture("catalog/agents/task-card-statuses"));
      // The ring's inner and outer edge on the right.
      expect(
        await inside(page, ".sbk-status-icon--complete circle", "stroke", [
          [17.3, 10],
          [17.6, 10],
          [18.9, 10],
          [19.1, 10],
        ]),
      ).toEqual([false, true, true, false]);
      // Below the mark's corner, then past each end along its arm: round caps reach 0.6 out.
      expect(
        await inside(page, ".sbk-status-icon--complete path", "stroke", [
          [8.9, 13],
          [8.9, 13.3],
          [6.3, 10.11],
          [5.99, 9.85],
          [13.475, 6.631],
          [13.725, 6.319],
        ]),
      ).toEqual([true, false, true, false, true, false]);
    });

    it("cuts the warning's exclamation bar and dot out where they were tuned", async () => {
      const page = await harness.open(await fixture("catalog/agents/task-card-statuses"));
      // The bar's middle, left, right, top and bottom edges, then the dot's middle, top and bottom.
      expect(
        await inside(page, ".sbk-status-icon--error path", "fill", [
          [10, 9],
          [9.1, 9],
          [10.9, 9],
          [10, 6.6],
          [10, 11.9],
          [10, 13.7],
          [10, 12.6],
          [10, 14.8],
        ]),
      ).toEqual([false, true, true, true, true, false, true, true]);
    });

    // Where each icon paints and where it leaves the background showing, in Chromium, which the
    // references are taken in: Firefox and WebKit put some edges a pixel row apart.
    describe.skipIf(engine !== "chromium")("painted pixels", () => {
      it("paints the sparkle's three stars with gaps between them", async () => {
        const page = await harness.open(await fixture("catalog/agents/task-card-statuses"));
        // The big star's middle and each small star's, then between them and below the big one.
        const [big, upper, lower, ...gaps] = await pixels(page, ".sbk-status-icon--sparkle svg", [
          [4, 6],
          [9, 2],
          [9, 9],
          [7, 2],
          [9, 6],
          [4, 11],
        ]);
        expect([big, upper, lower].every((c) => c! < 150)).toBe(true);
        expect(gaps.every((c) => c > 245)).toBe(true);
      });

      it("paints the check's ring and mark and leaves the rest of the ring clear", async () => {
        const page = await harness.open(await fixture("catalog/agents/task-card-statuses"));
        // The ring's left side, the mark's long stroke and its corner, then inside the ring above
        // and below the mark.
        const [ring, stroke, corner, ...clear] = await pixels(page, ".sbk-status-icon--complete", [
          [2, 4],
          [8, 5],
          [6, 7],
          [4, 4],
          [6, 9],
        ]);
        expect([ring, stroke, corner].every((c) => c! < 110)).toBe(true);
        expect(clear.every((c) => c === 255)).toBe(true);
      });

      it("fills the warning and cuts its exclamation mark out", async () => {
        const page = await harness.open(await fixture("catalog/agents/task-card-statuses"));
        // The triangle's body and its bottom under the mark, then the mark's bar and the corners
        // outside the triangle.
        const [body, bottom, ...clear] = await pixels(page, ".sbk-status-icon--error", [
          [3, 9],
          [7, 11],
          [7, 6],
          [2, 3],
          [11, 3],
        ]);
        expect([body, bottom].every((c) => c! < 80)).toBe(true);
        expect(clear.every((c) => c > 245)).toBe(true);
        // The mark's dot is under a pixel across at 13px, so it shows as a lighter pixel.
        const [dot] = await pixels(page, ".sbk-status-icon--error", [[7, 9]]);
        expect(dot).toBeGreaterThan(150);
      });

      it("paints the timeline's dot round", async () => {
        const page = await expanded();
        const [middle, corner] = await pixels(page, ".sbk-status-icon--dot", [
          [3, 3],
          [1, 1],
        ]);
        expect(middle).toBeLessThan(80);
        expect(corner).toBeGreaterThan(240);
      });
    });
  });

  describe("alert icon drawings", () => {
    const opened = async () => harness.open(await fixture("extra/modal/alert"));
    /** Each level's icon shapes, without strokes: their left, top, right and bottom inside its box. */
    const extents = (page: Page, level: string) =>
      page
        .locator(`.sbk-alert--${level} .sbk-alert__icon`)
        .first()
        .evaluate((svg) => {
          const box = svg.getBoundingClientRect();
          const corners = [
            ...svg.querySelectorAll<SVGGraphicsElement>("path, circle, rect"),
          ].flatMap((shape) => {
            const b = shape.getBBox();
            const m = shape.getScreenCTM()!;
            return [
              [b.x, b.y],
              [b.x + b.width, b.y + b.height],
            ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
          });
          const xs = corners.map((p) => p.x - box.x);
          const ys = corners.map((p) => p.y - box.y);
          return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        });
    /** Whether each point `[x, y]` is inside the fill or stroke of a level's `index`th shape. */
    const inside = (
      page: Page,
      level: string,
      index: number,
      part: "fill" | "stroke",
      points: number[][],
    ) =>
      page
        .locator(`.sbk-alert--${level} .sbk-alert__icon`)
        .first()
        .evaluate(
          (svg, [index, part, points]) => {
            const shape = svg.querySelectorAll<SVGGeometryElement>("path, circle, rect")[index]!;
            return points.map(([x, y]) =>
              part === "fill"
                ? shape.isPointInFill(new DOMPoint(x, y))
                : shape.isPointInStroke(new DOMPoint(x, y)),
            );
          },
          [index, part, points] as const,
        );

    // Every level's icon is our own drawing, tuned against Slack's pixels (extra/modal/alert). These
    // are each one's shapes inside its box, without strokes, so a shape that moves, grows, shrinks or
    // goes fails.
    for (const [level, expected] of [
      ["default", [1, 1, 19, 19]],
      ["info", [1.8, 1.8, 18.2, 18.2]],
      ["warning", [1.963, 2.9, 18.037, 16.95]],
      ["error", [1.963, 2.9, 18.037, 16.95]],
      ["success", [1.8, 1.8, 18.2, 18.2]],
    ] as const) {
      it(`draws the ${level} icon at its tuned size`, async () => {
        const box = await extents(await opened(), level);
        box.forEach((v, i) => expect(Math.abs(v - expected[i]!)).toBeLessThan(0.01));
      });
    }

    // Geometry alone can't see an icon drawn with no paint. Each level's shapes paint their fill or
    // stroke in the icon's color, and that color is the level's own. The paint, the shape and every
    // group above it are fully opaque and visible, so none goes missing.
    for (const level of ["default", "info", "warning", "error", "success"]) {
      it(`paints the ${level} icon in its level's color`, async () => {
        const page = await opened();
        const paint = await page
          .locator(`.sbk-alert--${level} .sbk-alert__icon`)
          .first()
          .evaluate((svg, level) => {
            const color = getComputedStyle(svg).color;
            const probe = document.createElement("span");
            probe.style.color = `var(--sbk-alert-${level}-icon)`;
            svg.parentElement!.append(probe);
            const token = getComputedStyle(probe).color;
            probe.remove();
            const shapes = [...svg.querySelectorAll("path, circle, rect")].map((shape) => {
              const style = getComputedStyle(shape);
              // A shape shows through the paint it uses (its stroke if it has one, else its fill),
              // and that paint's own opacity has to be 1 as well.
              const stroked = style.stroke !== "none";
              // Opacity multiplies down the tree, so every element from the shape up to the svg
              // has to be opaque for the shape to show.
              let opacity = 1;
              for (
                let el: Element | null = shape;
                el && el !== svg.parentElement;
                el = el.parentElement
              ) {
                opacity *= Number(getComputedStyle(el).opacity);
              }
              return {
                paint: stroked ? style.stroke : style.fill,
                paintOpacity: Number(stroked ? style.strokeOpacity : style.fillOpacity),
                visibility: style.visibility,
                opacity,
              };
            });
            return { color, token, shapes };
          }, level);
        expect(paint.color).toBe(paint.token);
        expect(paint.color).toMatch(/^rgb\(/);
        expect(paint.shapes.length).toBeGreaterThan(0);
        for (const shape of paint.shapes) {
          expect(shape).toEqual({
            paint: paint.color,
            paintOpacity: 1,
            visibility: "visible",
            opacity: 1,
          });
        }
      });
    }

    // The edges inside each outline, which the extents can't see. Each pair of points sits just
    // inside and just outside one tuned edge: 0.07 units from a straight edge or a circle (0.04 for
    // the rings), and up to 0.15 from a curve, whose hit-testing engines approximate. An edge that
    // moves by more fails.
    it("strokes the info and success rings and draws the info mark where they were tuned", async () => {
      const page = await opened();
      const ring = [
        [17.385, 10],
        [17.465, 10],
        [18.935, 10],
        [19.015, 10],
      ];
      expect(await inside(page, "info", 0, "stroke", ring)).toEqual([false, true, true, false]);
      expect(await inside(page, "success", 0, "stroke", ring)).toEqual([false, true, true, false]);
      // The info dot's middle and top edge, then the bar's top, bottom, left and right edges.
      expect(
        await inside(page, "info", 1, "fill", [
          [10, 6.05],
          [10, 5.15],
          [10, 5.01],
        ]),
      ).toEqual([true, true, false]);
      expect(
        await inside(page, "info", 2, "fill", [
          [10, 8.62],
          [10, 8.48],
          [10, 14.88],
          [10, 15.02],
          [9.32, 12],
          [9.18, 12],
          [10.68, 12],
          [10.82, 12],
        ]),
      ).toEqual([true, false, true, false, true, false, true, false]);
    });

    // The error level draws the warning's triangle, so both are probed.
    for (const level of ["warning", "error"]) {
      it(`strokes the ${level} triangle and draws its exclamation where they were tuned`, async () => {
        const page = await opened();
        // The base's inner and outer edge, then the rounded apex's outer and inner edge.
        expect(
          await inside(page, level, 0, "stroke", [
            [10, 16.27],
            [10, 16.13],
            [10, 17.63],
            [10, 17.77],
            [10, 2.3],
            [10, 2],
            [10, 3.5],
            [10, 3.8],
          ]),
        ).toEqual([true, false, true, false, true, false, true, false]);
        // The bar's top and bottom edges, then the dot's middle, top and bottom edges.
        expect(
          await inside(page, level, 1, "fill", [
            [10, 6.87],
            [10, 6.73],
            [10, 11.63],
            [10, 11.77],
          ]),
        ).toEqual([true, false, true, false]);
        expect(
          await inside(page, level, 2, "fill", [
            [10, 13.7],
            [10, 12.8],
            [10, 12.66],
            [10, 14.6],
            [10, 14.74],
          ]),
        ).toEqual([true, true, false, true, false]);
      });
    }

    // The default logo is one arm (a bar, a dot and the dot's square corner) drawn four times, so
    // every arm is probed with the same points, in the arm's own units.
    it("draws each arm of the default logo where it was tuned", async () => {
      const page = await opened();
      for (let arm = 0; arm < 4; arm++) {
        // The bar's left and right edges, its round top and bottom ends, then either side of its
        // top-left corner's curve.
        expect(
          await inside(page, "default", arm * 3, "fill", [
            [10.67, 5],
            [10.53, 5],
            [14.23, 5],
            [14.37, 5],
            [12.45, 1.15],
            [12.45, 0.85],
            [12.45, 9.45],
            [12.45, 9.75],
            [11.25, 1.65],
            [11.04, 1.44],
          ]),
        ).toEqual([true, false, true, false, true, false, true, false, true, false]);
        // The dot's left and top edges, then either side of its round top-left corner.
        expect(
          await inside(page, "default", arm * 3 + 1, "fill", [
            [5.77, 2.85],
            [5.63, 2.85],
            [7.55, 1.07],
            [7.55, 0.93],
            [6.3, 1.6],
            [6.09, 1.39],
          ]),
        ).toEqual([true, false, true, false, true, false]);
        // The square corner's inner and outer corners.
        expect(
          await inside(page, "default", arm * 3 + 2, "fill", [
            [7.62, 2.92],
            [7.48, 2.78],
            [9.33, 4.63],
            [9.47, 4.77],
          ]),
        ).toEqual([true, false, true, false]);
      }
    });

    it("turns the default logo's four arms a quarter apart about the middle", async () => {
      const page = await opened();
      // Each arm's bar middle, in the icon's units: a turn that slips or repeats moves one.
      const middles = await page
        .locator(".sbk-alert--default .sbk-alert__icon")
        .first()
        .evaluate((svg) =>
          [...svg.querySelectorAll<SVGGraphicsElement>("rect")]
            .filter((_, i) => i % 3 === 0)
            .map((bar) => {
              const p = new DOMPoint(12.45, 5.3).matrixTransform(bar.getCTM()!);
              return [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100];
            }),
        );
      expect(middles).toEqual([
        [12.45, 5.3],
        [14.7, 12.45],
        [7.55, 14.7],
        [5.3, 7.55],
      ]);
    });

    it("puts the success check's corner and round ends where they were tuned", async () => {
      const page = await opened();
      // Either side of the stroke's edge below the corner (0.035 units, so the corner can't drift
      // back to where it left a pixel wrong), then of each round end along its arm.
      expect(
        await inside(page, "success", 1, "stroke", [
          [8.9, 13.2],
          [8.9, 13.27],
          [6.2, 10.03],
          [6.05, 9.9],
          [13.55, 6.53],
          [13.68, 6.38],
        ]),
      ).toEqual([true, false, true, false, true, false]);
    });
  });

  describe("data table and caret icon drawings", () => {
    // Where each icon shows in a reference fixture: the fixture, the svg and, for the sort menu's
    // icons, the clicks that open the menu (and sort, so the check shows).
    type Spot = { fixture: string; svg: string; nth?: number; open?: string[] };
    const SPOTS: Record<string, Spot> = {
      search: { fixture: "catalog/table/basic-data-table", svg: '[aria-label="Search table"] svg' },
      expand: { fixture: "catalog/table/basic-data-table", svg: '[aria-label^="View"] svg' },
      kebab: { fixture: "catalog/table/basic-data-table", svg: '[aria-label="More actions"] svg' },
      sort: { fixture: "catalog/table/basic-data-table", svg: ".sbk-data-table__sort-caret svg" },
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
        await page
          .getByRole(label === "Amount" ? "button" : "menuitemradio", { name: label })
          .click();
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
      ["expand", [2.3, 2.3, 17.7, 17.7]],
      ["kebab", [8.16, 2.06, 11.84, 17.94]],
      ["sort", [6.3, 8.05, 13.7, 11.67]],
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

  describe("plan tasks", () => {
    // catalog/agents/plan@expanded: Slack's toggle is its title's full 22.5px line, and the first
    // task starts right below it.
    it("starts the first task 22.5px below the toggle's top", async () => {
      const page = await harness.open(await fixture("catalog/agents/plan"));
      await page.click(".sbk-plan__pill");
      await settle(page);
      const offset = await page.evaluate(() => {
        const pill = document.querySelector(".sbk-plan__pill")!.getBoundingClientRect();
        const task = document.querySelector(".sbk-plan__task")!.getBoundingClientRect();
        return task.top - pill.top;
      });
      expect(offset).toBe(22.5);
    });

    // Slack's expanded tasks are focusable list items with the standard ring, rounded 8px.
    it("shows the focus ring on a task reached with the keyboard", async () => {
      const page = await harness.open(await fixture("catalog/agents/plan"));
      await page.click(".sbk-plan__pill");
      await tabTo(page, ".sbk-plan__task");
      await settle(page);
      const s = await style(page, ".sbk-plan__task");
      const radius = await page
        .locator(".sbk-plan__task")
        .first()
        .evaluate((el) => getComputedStyle(el).borderTopLeftRadius);
      expect([s.boxShadow.startsWith(`${BLUE} 0px 0px 0px 1px`), radius]).toEqual([true, "8px"]);
    });
  });

  describe("checkboxes", () => {
    const checkboxes: Mount = {
      blocks: [
        {
          type: "actions",
          elements: [
            {
              type: "checkboxes",
              action_id: "c",
              options: [option("Alpha"), option("Bravo")],
            },
          ],
        },
      ],
    };
    const BOX = ".sbk-checkboxes__input";
    // An unchecked box under Slack's 6% `interaction-hover` overlay (#4544470f over white).
    const TINTED: [number, number, number] = [244, 244, 244];
    // The checked blue under Slack's `#122a5921` multiply overlay.
    const DARKENED: [number, number, number] = [16, 89, 149];

    it("declares Slack's 1.5px border", async () => {
      const page = await harness.open(checkboxes);
      // The border widths written in the stylesheet, before an engine snaps them for painting.
      const declared = await page.evaluate(() => {
        const widths: string[] = [];
        const queue = [...document.styleSheets].flatMap((s) => [...s.cssRules]);
        while (queue.length) {
          const rule = queue.shift()!;
          if (rule instanceof CSSStyleRule && rule.selectorText === ".sbk-checkboxes__input") {
            // A `border` shorthand with a var() leaves its longhands empty in the CSSOM, so read
            // the shorthand's first value.
            const border = rule.style.getPropertyValue("border");
            if (border) widths.push(border.split(" ")[0]!);
          } else if ("cssRules" in rule) {
            queue.push(...(rule as CSSGroupingRule).cssRules);
          }
        }
        return widths;
      });
      expect(declared).toEqual(["1.5px"]);
    });

    // Chromium and Firefox snap a border narrower than 2px to whole CSS pixels at any scale, so
    // only WebKit on a 2x screen (Safari on a Retina display) paints the half pixel.
    it.if(engine === "webkit")("paints the 1.5px border on a 2x screen", async () => {
      const page = await harness.open(checkboxes, { scale: 2 });
      expect((await style(page, BOX)).borderTopWidth).toBe("1.5px");
    });

    it("tints an unchecked box and darkens its border under the pointer", async () => {
      const page = await harness.open(checkboxes);
      await page.hover(BOX);
      await settle(page);
      expect((await style(page, BOX)).borderTopColor).toBe("rgb(124, 122, 127)");
      expectColor(await paintedAt(page, BOX, 7, 7), TINTED);
    });

    it("tints an unchecked box with pointer focus", async () => {
      const page = await harness.open(checkboxes);
      await pointerFocus(page, BOX);
      await settle(page);
      expectColor(await paintedAt(page, BOX, 7, 7), TINTED);
    });

    async function checked(page: Page) {
      await page.locator(BOX).first().click();
      await page
        .locator(BOX)
        .first()
        .evaluate((el) => (el as HTMLElement).blur());
      await page.mouse.move(790, 690);
      await settle(page);
    }

    // A point of solid fill below the checkmark, clear of the rounded corners' anti-aliasing.
    const FILL: [number, number] = [6, 11];

    it("paints a checked box Slack's blue at rest", async () => {
      const page = await harness.open(checkboxes);
      await checked(page);
      expectColor(await paintedAt(page, BOX, ...FILL), [18, 100, 163]);
    });

    it("darkens a checked box under the pointer", async () => {
      const page = await harness.open(checkboxes);
      await checked(page);
      await page.hover(BOX);
      await settle(page);
      expectColor(await paintedAt(page, BOX, ...FILL), DARKENED);
    });

    it("darkens a checked box with pointer focus", async () => {
      const page = await harness.open(checkboxes);
      await checked(page);
      await pointerFocus(page, BOX);
      await settle(page);
      expectColor(await paintedAt(page, BOX, ...FILL), DARKENED);
    });

    it("keeps the checkmark where it painted with a 1px border", async () => {
      const page = await harness.open(checkboxes, { scale: 2 });
      await checked(page);
      // Below Slack's 16.5px message header the box starts on a half pixel, and WebKit snaps the
      // rotated check to a whole one: a device pixel lower than Chromium and Firefox paint it.
      const [left, top, right, bottom] = CHECKMARK_2X;
      expect(await checkmarkBounds(page, BOX)).toEqual(
        engine === "webkit" ? [left, top + 1, right, bottom + 1] : CHECKMARK_2X,
      );
    });
  });

  // Slack gives every checkbox and radio option 8px of space below it, so a group grows by one
  // option's height plus 8px for each option, however many it has.
  describe("option spacing", () => {
    const LABELS = ["Alpha", "Bravo", "Charlie", "Delta"];
    const group = (type: "checkboxes" | "radio_buttons", count: number): Mount => ({
      blocks: [
        {
          type: "actions",
          elements: [{ type, action_id: "o", options: LABELS.slice(0, count).map(option) }],
        },
        { type: "section", text: plain("After") },
      ],
    });
    /** Each option's top, and where the next block starts, relative to the first option. */
    const layout = (page: Page, row: string) =>
      page.evaluate((selector) => {
        const rows = [...document.querySelectorAll(selector)].map((r) => r.getBoundingClientRect());
        const after = [...document.querySelectorAll("*")].find(
          (el) => el.children.length === 0 && el.textContent === "After",
        )!;
        const top = rows[0]!.top;
        return {
          tops: rows.map((r) => r.top - top),
          after: after.getBoundingClientRect().top - top,
        };
      }, row);

    for (const [type, row] of [
      ["checkboxes", ".sbk-checkboxes__option"],
      ["radio_buttons", ".sbk-radio-buttons__option"],
    ] as const) {
      it(`places ${type} options 30.5px apart`, async () => {
        const page = await harness.open(group(type, 4));
        expect((await layout(page, row)).tops).toEqual([0, 30.5, 61, 91.5]);
      });

      it(`grows a ${type} group by 30.5px per option`, async () => {
        const three = await layout(await harness.open(group(type, 3)), row);
        const four = await layout(await harness.open(group(type, 4)), row);
        expect(four.after - three.after).toBe(30.5);
      });
    }
  });

  // extra/fidelity/radio-buttons/long-content, catalog/actions/radio-buttons@pick(+dark): Slack
  // leaves its radio to the browser's own accent, so Chromium draws a chosen one blue (a lighter
  // blue in the dark theme), not black.
  describe("radio buttons", () => {
    for (const theme of ["light", "dark"] as const) {
      it(`draws a chosen radio in the browser's accent colour, as Slack does (${theme})`, async () => {
        const page = await harness.open({
          ...(await fixture("extra/fidelity/radio-buttons/long-content")),
          theme,
        });
        const accents = await page.$$eval(".sbk-radio-buttons__input", (els) => [
          ...new Set(els.map((el) => getComputedStyle(el).accentColor)),
        ]);
        expect(accents).toEqual(["auto"]);
      });
    }
  });

  // From extra/fidelity/radio-buttons/mixed(@dark): Slack paints a radio option's description in
  // `content-ter`, while a checkbox option's stays `content-sec`.
  describe("option descriptions", () => {
    for (const [theme, radio, checkbox] of [
      ["light", CONTENT_TER, CONTENT_SEC],
      ["dark", "rgb(154, 155, 158)", "rgb(185, 186, 189)"],
    ] as const) {
      it(`colours radio and checkbox descriptions as Slack does (${theme})`, async () => {
        const page = await harness.open({
          ...(await fixture("extra/fidelity/radio-buttons/mixed")),
          theme,
        });
        const colors = (selector: string) =>
          page.$$eval(selector, (els) => [...new Set(els.map((el) => getComputedStyle(el).color))]);
        expect({
          radio: await colors(".sbk-radio-buttons__description, .sbk-radio-buttons__description *"),
          checkbox: await colors(".sbk-checkboxes__description, .sbk-checkboxes__description *"),
        }).toEqual({ radio: [radio], checkbox: [checkbox] });
      });
    }
  });

  // Every reference with a quote: rgb(221, 221, 221) in light, rgb(185, 186, 189) in dark
  // (extra/fidelity/rich-text-rich-text-quote/long-content@dark).
  describe("quote bars", () => {
    for (const [theme, bar] of [
      ["light", "rgb(221, 221, 221)"],
      ["dark", "rgb(185, 186, 189)"],
    ] as const) {
      it(`draws a rich text and a mrkdwn quote's bar in Slack's grey (${theme})`, async () => {
        const page = await harness.open({
          blocks: [
            {
              type: "rich_text",
              elements: [
                { type: "rich_text_quote", elements: [{ type: "text", text: "Rich text quote" }] },
              ],
            },
            { type: "section", text: { type: "mrkdwn", text: "&gt; Mrkdwn quote" } },
          ],
          theme,
        });
        const bars = await page.$$eval(".sbk-rich-text__quote, .sbk-mrkdwn__quote", (els) =>
          els.map((el) => getComputedStyle(el, "::before").backgroundColor),
        );
        expect(bars).toEqual([bar, bar]);
      });
    }
  });

  // extra/fidelity/rich-text-rich-text-preformatted/mixed: a bordered block sits 13px into its
  // quote with 13px of padding on the left, and a link takes the block's own text colour, underlined.
  describe("preformatted blocks", () => {
    it("indents a bordered block in its quote and colours its links like its text", async () => {
      const page = await harness.open(
        await fixture("extra/fidelity/rich-text-rich-text-preformatted/mixed"),
      );
      const [bordered, plain] = await page.$$eval(".sbk-rich-text__pre", (els) =>
        els.map((el) => {
          const s = getComputedStyle(el);
          return { margin: s.marginLeft, padding: s.paddingLeft, color: s.color };
        }),
      );
      expect(bordered).toMatchObject({ margin: "13px", padding: "13px" });
      expect(plain).toMatchObject({ margin: "0px", padding: "8px" });
      const link = await style(page, ".sbk-rich-text__pre .sbk-link");
      expect([link.color, link.textDecorationLine]).toEqual([plain!.color, "underline"]);
    });
  });

  // extra/charts/area-twelve-series and pie-twelve-segments: Slack gives each of twelve series a
  // colour of its own, and each area its own tint, in either theme.
  describe("chart palette", () => {
    const SLACK = {
      light: {
        line: [
          "233, 104, 37",
          "32, 162, 113",
          "196, 116, 211",
          "14, 157, 211",
          "239, 62, 117",
          "72, 100, 210",
          "200, 70, 0",
          "14, 103, 77",
          "97, 31, 105",
          "0, 113, 164",
          "158, 11, 46",
          "40, 64, 169",
        ],
        area: [
          "255, 237, 229",
          "227, 255, 243",
          "249, 237, 255",
          "227, 248, 255",
          "255, 232, 239",
          "240, 243, 252",
          "220, 84, 12",
          "165, 237, 206",
          "244, 218, 255",
          "159, 232, 253",
          "255, 196, 217",
          "200, 212, 248",
        ],
      },
      dark: {
        line: [
          "213, 106, 55",
          "37, 155, 105",
          "178, 110, 195",
          "22, 153, 202",
          "217, 76, 117",
          "77, 101, 197",
          "228, 160, 127",
          "141, 210, 181",
          "216, 186, 225",
          "88, 189, 222",
          "230, 167, 186",
          "137, 155, 220",
        ],
        area: [
          "56, 16, 0",
          "5, 36, 27",
          "32, 2, 33",
          "0, 26, 45",
          "48, 0, 5",
          "4, 11, 61",
          "218, 128, 86",
          "8, 63, 46",
          "67, 19, 73",
          "0, 61, 97",
          "107, 5, 24",
          "18, 32, 108",
        ],
      },
    };
    for (const theme of ["light", "dark"] as const) {
      const rgb = (list: string[]) => list.map((c) => `rgb(${c})`);
      it(`colours twelve series and their areas as Slack does (${theme})`, async () => {
        const page = await harness.open({
          ...(await fixture("extra/charts/area-twelve-series")),
          theme,
        });
        const lines = await page.$$eval(".sbk-chart__line", (els) =>
          els.map((el) => getComputedStyle(el).stroke),
        );
        const areas = await page.$$eval("path[fill-opacity]", (els) =>
          els.map((el) => getComputedStyle(el).fill),
        );
        expect({ lines, areas }).toEqual({
          lines: rgb(SLACK[theme].line),
          areas: rgb(SLACK[theme].area),
        });
      });

      it(`colours twelve pie segments as Slack does (${theme})`, async () => {
        const page = await harness.open({
          ...(await fixture("extra/charts/pie-twelve-segments")),
          theme,
        });
        const slices = await page.$$eval(".sbk-chart__slice", (els) =>
          els.map((el) => getComputedStyle(el).fill),
        );
        expect(slices).toEqual(rgb(SLACK[theme].line));
      });
    }
  });

  // Measured in Block Kit Builder (redacted references in fixtures/contexts/*_select): Slack's
  // `c-member` and `c-small_channel_entity` rows inside its 28px option rows.
  describe("directory select rows", () => {
    const DIRECTORY = [
      { type: "user", id: "U01", name: "Ada", self: true, presence: "snoozed" },
      { type: "user", id: "U02", name: "Helper", badge: "AGENT", presence: "active" },
      { type: "user", id: "U03", name: "grace", realName: "Grace Hopper", presence: "active" },
      { type: "channel", id: "C01", name: "design", private: true },
      { type: "channel", id: "C02", name: "general" },
    ] as const;
    const mount = (theme: "light" | "dark"): Mount => ({
      theme,
      directory: [...DIRECTORY],
      blocks: [
        {
          type: "actions",
          elements: [{ type: "conversations_select", action_id: "c", placeholder: plain("Pick") }],
        },
      ],
    });
    /** Each part of a row, relative to the row: [x, y, width, height]. */
    const parts = (page: Page, index: number) =>
      page.evaluate((i) => {
        const row = document.querySelectorAll(".sbk-select__option")[i]!;
        const r = row.getBoundingClientRect();
        const box = (sel: string) => {
          const el = row.querySelector(sel);
          if (!el) return null;
          const b = el.getBoundingClientRect();
          return [b.x - r.x, b.y - r.y, b.width, b.height].map((n) => Math.round(n * 10) / 10);
        };
        return {
          row: [Math.round(r.width), Math.round(r.height)],
          avatar: box(".sbk-select__avatar"),
          channelIcon: box(".sbk-select__channel-icon"),
          name: box(".sbk-select__member-name strong") ?? box(".sbk-select__member-name"),
        };
      }, index);
    const style = (page: Page, sel: string, props: string[]) =>
      page
        .locator(sel)
        .first()
        .evaluate((el, ps) => {
          const c = getComputedStyle(el);
          return Object.fromEntries(ps.map((p) => [p, c.getPropertyValue(p)]));
        }, props);

    // contexts/users_select/actions@open: Slack draws an away member's ring (and its snoozed
    // variant) in its secondary text color, #616061 (#ababad in dark), where an active member's dot
    // takes the row's text color. contexts/users_select/accessory@open keeps the ring gray on the
    // highlighted row, here the first, which the list opens on.
    for (const [theme, text, gray] of [
      ["light", "rgb(29, 28, 29)", "rgb(97, 96, 97)"],
      ["dark", "rgb(248, 248, 248)", "rgb(171, 171, 173)"],
    ] as const) {
      it(`grays an away member's presence ring in the ${theme} theme`, async () => {
        const page = await harness.open({
          ...mount(theme),
          directory: [
            { type: "user", id: "U01", name: "Grace", presence: "away" },
            { type: "user", id: "U02", name: "Alan", presence: "away_snoozed" },
            { type: "user", id: "U03", name: "Ada", presence: "active" },
          ],
        });
        await page.click(".sbk-select__control");
        await settle(page);
        const rows = await page.evaluate(() =>
          [...document.querySelectorAll(".sbk-select__option")].map((row) => {
            const icon = row.querySelector(".sbk-select__presence")!;
            return [
              row.hasAttribute("data-active"),
              icon.getAttribute("aria-label"),
              getComputedStyle(icon).color,
            ];
          }),
        );
        expect(rows).toEqual([
          [true, "Away", gray],
          [false, "Away, notifications snoozed", gray],
          [false, "Active", text],
        ]);
      });
    }

    it("puts a 20px avatar 24px in and the bold name 8px after it", async () => {
      const page = await harness.open(mount("light"));
      await page.click(".sbk-select__control");
      await settle(page);
      const p = await parts(page, 2);
      expect([p.row, p.avatar, p.name?.[0]]).toEqual([[322, 28], [24, 4, 20, 20], 52]);
    });

    it("draws an unresolved channel 8px into the typed field, over a hidden placeholder", async () => {
      const page = await harness.open({
        ...mount("light"),
        blocks: [
          {
            type: "actions",
            elements: [
              {
                type: "channels_select",
                action_id: "c",
                placeholder: plain("Pick"),
                initial_channel: "C0123456789",
              },
            ],
          },
        ],
      });
      const got = await page.evaluate(() => {
        const field = document.querySelector(".sbk-select__control")!.getBoundingClientRect();
        const value = document.querySelector(".sbk-select__content .sbk-select__value")!;
        const input = document.querySelector(".sbk-select__input")!;
        return {
          inset: value.getBoundingClientRect().x - field.x,
          placeholder: getComputedStyle(input, "::placeholder").color,
        };
      });
      expect(got).toEqual({ inset: 8, placeholder: "rgba(0, 0, 0, 0)" });
    });

    // contexts/conversations_select/*@open: four people and seven channels, eleven 28px rows, in a
    // 264px list that scrolls from the ninth row on.
    it("scrolls a long list inside Slack's 264px", async () => {
      const page = await harness.open({
        ...mount("light"),
        directory: [
          ...DIRECTORY,
          ...["a", "b", "c", "d", "e", "f"].map((n) => ({
            type: "channel" as const,
            id: `C1${n}`,
            name: n,
          })),
        ],
      });
      await page.click(".sbk-select__control");
      await settle(page);
      const height = await page
        .locator(".sbk-select__menu")
        .evaluate((el) => el.getBoundingClientRect().height);
      expect(height).toBe(264);
    });

    it("puts an 18px channel icon 24px in and the bold name 8px after it", async () => {
      const page = await harness.open(mount("light"));
      await page.click(".sbk-select__control");
      await settle(page);
      const p = await parts(page, 3);
      expect([p.channelIcon, p.name?.[0]]).toEqual([[24, 5, 18, 18], 50]);
    });

    for (const theme of ["light", "dark"] as const) {
      const want =
        theme === "light"
          ? {
              avatar: "rgb(234, 234, 234)",
              badge: "rgb(69, 68, 71)",
              badgeBg: "rgba(29, 28, 29, 0.06)",
            }
          : {
              avatar: "rgb(33, 36, 40)",
              badge: "rgb(185, 186, 189)",
              badgeBg: "rgba(248, 248, 248, 0.06)",
            };

      it(`draws the avatar, badge, names and presence as Slack does (${theme})`, async () => {
        const page = await harness.open(mount(theme));
        await page.click(".sbk-select__control");
        await settle(page);
        expect({
          avatar: await style(page, ".sbk-select__avatar", ["background-color", "border-radius"]),
          badge: await style(page, ".sbk-select__member-badge", [
            "color",
            "background-color",
            "font-size",
            "font-weight",
            "padding",
            "border-radius",
            "margin-left",
          ]),
          name: await style(page, ".sbk-select__member-name strong", ["font-size", "font-weight"]),
          secondary: await style(page, ".sbk-select__member-secondary", [
            "font-size",
            "font-weight",
            "margin-left",
          ]),
          presence: await style(page, ".sbk-select__presence", ["width", "height", "margin-left"]),
        }).toEqual({
          avatar: {
            "background-color": want.avatar,
            "border-radius": "clamp(4px, min(22.222%, 12px), 12px)",
          },
          badge: {
            color: want.badge,
            "background-color": want.badgeBg,
            "font-size": "10px",
            "font-weight": "700",
            padding: "1px 3px",
            "border-radius": "2px",
            "margin-left": "4px",
          },
          name: { "font-size": "15px", "font-weight": "700" },
          secondary: { "font-size": "15px", "font-weight": "400", "margin-left": "4px" },
          presence: { width: "20px", height: "20px", "margin-left": "4px" },
        });
      });
    }
  });

  describe("directory icon drawings", () => {
    const PEOPLE = [
      { type: "user", id: "U01", name: "Ada", presence: "active" },
      { type: "user", id: "U02", name: "Alan", presence: "away" },
      { type: "user", id: "U03", name: "Grace", presence: "snoozed" },
      { type: "user", id: "U04", name: "Edsger", presence: "away_snoozed" },
      { type: "user", id: "U05", name: "Slackbot", presence: "slackbot" },
      { type: "channel", id: "C01", name: "general" },
      { type: "channel", id: "C02", name: "design", private: true },
    ] as const;
    const opened = async () => {
      const page = await harness.open({
        directory: [...PEOPLE],
        blocks: [
          {
            type: "actions",
            elements: [
              { type: "conversations_select", action_id: "c", placeholder: plain("Pick") },
            ],
          },
        ],
      });
      await page.click(".sbk-select__control");
      await settle(page);
      return page;
    };
    /** Each icon's shapes, without strokes: their left, top, right and bottom inside its box. */
    const extents = (page: Page) =>
      page.locator(".sbk-select__presence, .sbk-select__channel-icon").evaluateAll((svgs) =>
        svgs.map((svg) => {
          const box = svg.getBoundingClientRect();
          const corners = [
            ...svg.querySelectorAll<SVGGraphicsElement>("path, circle, rect"),
          ].flatMap((shape) => {
            const b = shape.getBBox();
            const m = shape.getScreenCTM()!;
            return [
              [b.x, b.y],
              [b.x + b.width, b.y + b.height],
            ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
          });
          const xs = corners.map((p) => p.x - box.x);
          const ys = corners.map((p) => p.y - box.y);
          return [
            svg.getAttribute("aria-label") ?? svg.getAttribute("data-icon"),
            ...[Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(
              (n) => Math.round(n * 100) / 100,
            ),
          ];
        }),
      );
    /**
     * Whether each point `[x, y]`, in the icon's 20-unit grid, is inside the fill or stroke of the
     * `index`th shape of the icon in row `row`.
     */
    const inside = (
      page: Page,
      row: number,
      index: number,
      part: "fill" | "stroke",
      points: number[][],
    ) =>
      page.evaluate(
        ([row, index, part, points]) => {
          const svg = document
            .querySelectorAll(".sbk-select__option")
            [row]!.querySelector(".sbk-select__presence, .sbk-select__channel-icon")!;
          const shape = svg.querySelectorAll<SVGGeometryElement>("path, circle, rect")[index]!;
          return points.map(([x, y]) =>
            part === "fill"
              ? shape.isPointInFill(new DOMPoint(x, y))
              : shape.isPointInStroke(new DOMPoint(x, y)),
          );
        },
        [row, index, part, points] as const,
      );

    // The icons are our own drawings, tuned against Slack's pixels (contexts/users_select/
    // accessory@open, catalog/section/users-select@pick, extra/fidelity/users-select/
    // long-content@pick, catalog/actions/all-selects@open, contexts/conversations_select/
    // accessory@open). These are each one's shapes inside its box, without strokes, so a shape
    // that moves, grows, shrinks or goes fails.
    it("draws each presence icon and channel icon at its tuned size", async () => {
      const EXPECTED: [string, number[]][] = [
        ["Active", [5.55, 5.55, 14.45, 14.45]],
        ["Away", [6.25, 6.25, 13.75, 13.75]],
        ["Active, notifications snoozed", [5.4, 4.55, 15.35, 14.45]],
        ["Away, notifications snoozed", [6.25, 4.55, 15.35, 13.75]],
        ["Active", [4.84, 5.08, 15.16, 14.75]],
        ["hash", [2.03, 1.8, 16.09, 16.21]],
        ["lock", [3.38, 2.09, 14.62, 15.59]],
      ];
      const icons = await extents(await opened());
      expect(icons.map(([label]) => label)).toEqual(EXPECTED.map(([label]) => label));
      icons.forEach(([, ...box], i) =>
        box.forEach((v, j) =>
          expect(Math.abs((v as number) - EXPECTED[i]![1][j]!)).toBeLessThan(0.02),
        ),
      );
    });

    // The edges inside each outline, which the extents can't see. Each pair of points sits just
    // inside and just outside one tuned edge, in the icon's 20-unit grid: 0.07 units from a straight
    // edge or a circle (0.04 for the away ring, whose stroke is thin), and 0.15 from a curved path, whose hit-testing engines approximate. An edge
    // that moves by more than that fails.
    it("draws the active dot's edge where it was tuned", async () => {
      const page = await opened();
      expect(
        await inside(page, 0, 0, "fill", [
          [14.38, 10],
          [14.52, 10],
        ]),
      ).toEqual([true, false]);
    });

    it("strokes the away ring's inner and outer edges where they were tuned", async () => {
      const page = await opened();
      expect(
        await inside(page, 1, 0, "stroke", [
          [13.01, 10],
          [13.09, 10],
          [14.41, 10],
          [14.49, 10],
        ]),
      ).toEqual([false, true, true, false]);
    });

    it("cuts the snoozed dot's top-right quarter away from its corner", async () => {
      const page = await opened();
      // The dot's left edge, then either side of the cut's corner and inside the cut.
      expect(
        await inside(page, 2, 0, "fill", [
          [5.47, 10],
          [5.33, 10],
          [9.95, 9.9],
          [9.75, 9.9],
          [9.95, 10.1],
          [12, 8],
        ]),
      ).toEqual([true, false, false, true, true, false]);
    });

    it("strokes the snoozed z's bars where they were tuned", async () => {
      const page = await opened();
      // The top bar's top edge and right end, then the bottom bar's bottom edge and left end.
      expect(
        await inside(page, 2, 1, "stroke", [
          [13, 3.92],
          [13, 3.78],
          [15.28, 4.55],
          [15.42, 4.55],
          [13, 8.88],
          [13, 9.02],
          [10.77, 8.25],
          [10.63, 8.25],
        ]),
      ).toEqual([true, false, true, false, true, false, true, false]);
    });

    it("strokes the snoozed z's diagonal where it was tuned", async () => {
      const page = await opened();
      // Either side of its edge at the middle, then either side of its lower end.
      expect(
        await inside(page, 2, 2, "stroke", [
          [13.47, 6.91],
          [13.56, 7.02],
          [11.75, 7.5],
          [11.65, 7.6],
        ]),
      ).toEqual([true, false, true, false]);
    });

    it("strokes the away-snoozed ring and stops it where the z's quarter starts", async () => {
      const page = await opened();
      // The ring's outer and inner edge on the left, its cut end at the top, then inside the cut.
      expect(
        await inside(page, 3, 0, "stroke", [
          [5.65, 10],
          [5.45, 10],
          [6.85, 10],
          [7.05, 10],
          [9.93, 6.25],
          [10.07, 6.25],
          [12.6, 7.4],
        ]),
      ).toEqual([true, false, true, false, true, false, false]);
    });

    it("draws Slackbot's heart where it was tuned", async () => {
      const page = await opened();
      // Each lobe's outer edge and the left one's top.
      expect(
        await inside(page, 4, 0, "fill", [
          [5.12, 7.7],
          [4.98, 7.7],
          [7.67, 5.15],
          [7.67, 5.01],
        ]),
      ).toEqual([true, false, true, false]);
      expect(
        await inside(page, 4, 1, "fill", [
          [14.88, 7.7],
          [15.02, 7.7],
        ]),
      ).toEqual([true, false]);
      // Below the notch between the lobes, then either side of the point at the bottom.
      expect(
        await inside(page, 4, 2, "fill", [
          [10, 9.4],
          [10, 14.65],
          [10, 14.85],
        ]),
      ).toEqual([true, true, false]);
    });

    it("strokes the channel hash's slants where they were tuned", async () => {
      const page = await opened();
      // Either side of each slant near its top and near its bottom, so a slant that turns fails.
      expect(
        await inside(page, 5, 0, "stroke", [
          [8.04, 4],
          [7.9, 4],
          [9.38, 4],
          [9.52, 4],
          [6.04, 16],
          [5.9, 16],
          [7.38, 16],
          [7.52, 16],
          [12.82, 4],
          [12.68, 4],
          [14.16, 4],
          [14.3, 4],
          [10.82, 16],
          [10.68, 16],
          [12.16, 16],
          [12.3, 16],
        ]),
      ).toEqual([
        true,
        false,
        true,
        false,
        true,
        false,
        true,
        false,
        true,
        false,
        true,
        false,
        true,
        false,
        true,
        false,
      ]);
    });

    it("strokes the channel hash's bars where they were tuned", async () => {
      const page = await opened();
      // The top bar's top edge and right end, then the bottom bar's bottom edge and left end.
      expect(
        await inside(page, 5, 1, "stroke", [
          [10, 6.04],
          [10, 5.9],
          [17.81, 6.7],
          [17.95, 6.7],
          [8, 14.38],
          [8, 14.52],
          [2.32, 13.72],
          [2.18, 13.72],
        ]),
      ).toEqual([true, false, true, false, true, false, true, false]);
    });

    it("strokes the padlock's body where it was tuned", async () => {
      const page = await opened();
      // Its left side's outer and inner edge, its right side's outer edge, its bottom's outer and
      // inner edge, its top's outer and inner edge, then across its rounded top-left corner.
      expect(
        await inside(page, 6, 0, "stroke", [
          [3.1, 12],
          [2.96, 12],
          [4.43, 12],
          [4.57, 12],
          [16.91, 12],
          [17.05, 12],
          [10, 17.99],
          [10, 18.12],
          [10, 16.65],
          [10, 16.52],
          [5, 7.57],
          [5, 7.44],
          [5, 8.91],
          [5, 9.04],
          [3.64, 8.12],
          [3.42, 7.9],
          [4.46, 8.94],
          [4.68, 9.16],
        ]),
      ).toEqual([
        true,
        false,
        true,
        false,
        true,
        false,
        true,
        false,
        true,
        false,
        true,
        false,
        true,
        false,
        true,
        false,
        true,
        false,
      ]);
    });

    it("strokes the padlock's shackle where it was tuned", async () => {
      const page = await opened();
      // Either side of each leg halfway down, then the arc's outer and inner edge at its top.
      expect(
        await inside(page, 6, 1, "stroke", [
          [5.62, 7],
          [5.49, 7],
          [6.96, 7],
          [7.09, 7],
          [13.04, 7],
          [12.91, 7],
          [14.38, 7],
          [14.51, 7],
          [10, 1.66],
          [10, 1.52],
          [10, 2.99],
          [10, 3.12],
        ]),
      ).toEqual([true, false, true, false, true, false, true, false, true, false, true, false]);
    });
  });

  describe("redrawn icon drawings", () => {
    // Where each consumer shows one of our drawings from icons/index.tsx: the fixture, what
    // reveals the icon (a hover, a click, a card to wait for) and its svg.
    type Spot = {
      mount: string | Mount;
      svg: string;
      reveal?: ["hover" | "click" | "wait", string][];
    };
    const MODAL: Mount = {
      blocks: [
        { type: "actions", elements: [{ type: "button", action_id: "open", text: plain("Open") }] },
      ],
      opens: { type: "modal", title: plain("New entry"), blocks: [] },
    };
    const SPOTS: Record<string, Spot> = {
      trash: { mount: "catalog/agents/message-feedback", svg: '[aria-label="Remove"] svg' },
      "thumbs up": {
        mount: "catalog/agents/message-feedback",
        svg: '[aria-label="Good Response"] svg',
      },
      "thumbs down": {
        mount: "catalog/agents/message-feedback",
        svg: '[aria-label="Bad Response"] svg',
      },
      "picked thumbs up": {
        mount: "catalog/agents/message-feedback",
        svg: '[aria-label="Good Response"] svg',
        reveal: [["click", '[aria-label="Good Response"]']],
      },
      "picked thumbs down": {
        mount: "catalog/agents/message-feedback",
        svg: '[aria-label="Bad Response"] svg',
        reveal: [["click", '[aria-label="Bad Response"]']],
      },
      "file upload": {
        mount: "contexts/file_input/modal-input",
        svg: ".sbk-file-input__button svg",
      },
      "modal close": {
        mount: MODAL,
        svg: ".sbk-modal__close svg",
        reveal: [
          ["click", ".sbk-button"],
          ["wait", ".sbk-modal__close"],
        ],
      },
      "chip remove": {
        mount: "extra/fidelity/multi-users-select/initial-value",
        svg: ".sbk-select__chip-remove svg",
      },
      "table download": {
        mount: "catalog/markdown/table",
        svg: '[aria-label="Download table"] svg',
      },
      "data table menu download": {
        mount: "catalog/table/basic-data-table",
        svg: '[role="menuitem"]:has-text("Download table") svg',
        reveal: [["click", '[aria-label="More actions"]']],
      },
      "chart download": {
        mount: "catalog/data-visualization/area-multi-series",
        svg: '[role="menuitem"]:has-text("Download chart data") svg',
        reveal: [
          ["hover", ".sbk-dataviz"],
          ["click", ".sbk-hover-actions--chart .sbk-hover-actions__button"],
        ],
      },
      "table copy": { mount: "catalog/markdown/table", svg: '[aria-label="Copy table"] svg' },
      "data table menu copy": {
        mount: "catalog/table/basic-data-table",
        svg: '[role="menuitem"]:has-text("Copy table") svg',
        reveal: [["click", '[aria-label="More actions"]']],
      },
      "code copy": { mount: "catalog/markdown/code", svg: ".sbk-code-block__copy svg" },
      "link card copy": {
        mount: "catalog/card-and-carousel/card-image-and-text",
        svg: '[aria-label="Copy link"] svg',
        reveal: [
          ["hover", ".sbk-link-hover"],
          ["wait", ".sbk-link-card"],
        ],
      },
      "citation link": {
        mount: "extra/fidelity/rich-text-citation/default",
        svg: ".sbk-rich-text__citation svg",
      },
      "link card link": {
        mount: "catalog/card-and-carousel/card-image-and-text",
        svg: ".sbk-link-card__label svg",
        reveal: [
          ["hover", ".sbk-link-hover"],
          ["wait", ".sbk-link-card"],
        ],
      },
      "link card new tab": {
        mount: "catalog/card-and-carousel/card-image-and-text",
        svg: '[aria-label="Open in new tab"] svg',
        reveal: [
          ["hover", ".sbk-link-hover"],
          ["wait", ".sbk-link-card"],
        ],
      },
      "image open": {
        mount: "catalog/callout/callout",
        svg: '[aria-label="Open in new window"] svg',
      },
      "image more": {
        mount: "catalog/callout/callout",
        svg: '.sbk-hover-actions--image [aria-label="More actions"] svg',
      },
      "chart more": {
        mount: "catalog/data-visualization/area-multi-series",
        svg: '.sbk-hover-actions--chart [aria-label="More actions"] svg',
      },
      "chart table": {
        mount: "catalog/data-visualization/area-multi-series",
        svg: '[role="menuitem"]:has-text("View as table") svg',
        reveal: [
          ["hover", ".sbk-dataviz"],
          ["click", ".sbk-hover-actions--chart .sbk-hover-actions__button"],
        ],
      },
      "chart image": {
        mount: "catalog/data-visualization/area-multi-series",
        svg: '[role="menuitem"]:has-text("Copy as image") svg',
        reveal: [
          ["hover", ".sbk-dataviz"],
          ["click", ".sbk-hover-actions--chart .sbk-hover-actions__button"],
        ],
      },
      "private channel hash": {
        mount: "catalog/actions/selects-with-initial-options",
        svg: ".sbk-select__channel-hash",
      },
      "private channel lock": {
        mount: "catalog/actions/selects-with-initial-options",
        svg: ".sbk-select__missing-channel svg",
      },
      "private canvas": {
        mount: "extra/fidelity/rich-text-canvas/default",
        svg: ".sbk-rich-text__slug svg",
      },
      "rich text private channel": {
        mount: "extra/fidelity/rich-text-channel/mixed",
        svg: ".sbk-mention__lock-icon",
      },
      "mrkdwn private channel": {
        mount: "extra/fidelity/mrkdwn-channel/mixed",
        svg: ".sbk-mention__lock-icon",
      },
      "hidden file": {
        mount: "extra/fidelity/rich-text-file/default",
        svg: ".sbk-rich-text__slug svg",
      },
      "private message": {
        mount: "extra/fidelity/rich-text-message-mention/default",
        svg: ".sbk-rich-text__slug svg",
      },
    };
    const SHAPES = "path, circle, rect";
    const svgOf = async (name: string) => {
      const spot = SPOTS[name]!;
      const page = await harness.open(
        typeof spot.mount === "string" ? await fixture(spot.mount) : spot.mount,
      );
      for (const [action, selector] of spot.reveal ?? []) {
        if (action === "hover") await page.hover(selector);
        else if (action === "click") await page.locator(selector).first().click();
        else await page.waitForSelector(selector);
        await settle(page);
      }
      return page.locator(spot.svg).first();
    };

    // Each drawing's shapes, without strokes, as left, top, right and bottom in its 20-unit box
    // (through any turn or flip, so the thumbs down must stay a flipped thumbs up), and each
    // shape's paint: "stroke" or "fill+stroke" in the icon's color, with its stroke width and cap,
    // or "fill". A shape that moves, grows, shrinks, thins, goes or loses its color fails.
    const DRAWINGS: Record<string, [number[], string[]]> = {
      trash: [
        [2.77, 1.85, 17.24, 17.75],
        ["stroke 1.55 butt", "stroke 1.55 butt", "stroke 1.55 butt", "stroke 1.55 round"],
      ],
      "thumbs up": [
        [1.74, 1.64, 17.04, 17.42],
        ["stroke 1.47 butt", "stroke 1.47 butt"],
      ],
      "thumbs down": [
        [2.24, 2.08, 17.54, 17.86],
        ["stroke 1.47 butt", "stroke 1.47 butt"],
      ],
      "picked thumbs up": [
        [1.98, 1.675, 17.52, 17.92],
        ["fill+stroke 1.05 butt", "fill+stroke 1.05 butt"],
      ],
      "picked thumbs down": [
        [2.48, 1.58, 18.02, 17.825],
        ["fill+stroke 1.05 butt", "fill+stroke 1.05 butt"],
      ],
      "file upload arrow": [
        [2.79, 2.44, 16.73, 17.7],
        ["stroke 1.45 round", "stroke 1.45 round", "stroke 1.45 round"],
      ],
      "close cross": [[4, 4, 15.92, 15.92], ["stroke 1.5 butt"]],
      "download arrow": [[6, 4, 14, 16], ["stroke 1.5 round"]],
      "copy squares": [
        [2.2, 2.21, 17.86, 17.78],
        ["stroke 1.54 butt", "stroke 1.54 butt"],
      ],
      "chain link": [
        [0.872, 0.847, 19.128, 19.153],
        ["stroke 1.59 round", "stroke 1.59 round"],
      ],
      "new tab arrow": [
        [2.65, 2.85, 17.15, 17.32],
        ["stroke 1.45 round", "stroke 1.45 round"],
      ],
      "open in new window": [
        [1.76, 1.7, 18.25, 18.13],
        ["stroke 1.5 butt", "stroke 1.5 butt", "stroke 1.47 round", "stroke 1.06 butt"],
      ],
      "vertical ellipsis": [
        [8.3, 2.3, 11.7, 17.7],
        ["fill", "fill", "fill"],
      ],
      table: [
        [2.27, 3.47, 17.73, 16.85],
        ["stroke 1.46 butt", "stroke 1.35 butt", "stroke 1.49 butt"],
      ],
      image: [
        [2.1, 3.04, 17.9, 17.2],
        ["stroke 1.34 butt", "stroke 1.48 butt", "stroke 1.43 butt"],
      ],
      "channel hash": [
        [2.25, 2, 17.88, 18.01],
        ["stroke 1.46 butt", "stroke 1.45 butt"],
      ],
      padlock: [
        [3.76, 2.321, 16.24, 17.32],
        ["stroke 1.47 butt", "stroke 1.47 butt"],
      ],
      "closed eye": [
        [2.74, 8.73, 17.26, 15.36],
        ["stroke 1.7 round", "stroke 1.52 round"],
      ],
      "message bubble": [[2.19, 2.21, 17.55, 17.57], ["stroke 1.48 butt"]],
    };
    // Where each drawing shows: the spot, the drawing, its size in CSS pixels and the color the
    // consumer gives it in the light theme. An icon that resizes, rescales its 20-unit box, takes
    // another color or stops being hidden from screen readers fails.
    const SHOWN: [string, string, number, string][] = [
      ["trash", "trash", 18, "rgb(69, 68, 71)"],
      ["thumbs up", "thumbs up", 18, "rgb(69, 68, 71)"],
      ["thumbs down", "thumbs down", 18, "rgb(69, 68, 71)"],
      ["picked thumbs up", "picked thumbs up", 18, "rgb(29, 28, 29)"],
      ["picked thumbs down", "picked thumbs down", 18, "rgb(29, 28, 29)"],
      ["file upload", "file upload arrow", 16, "rgb(29, 28, 29)"],
      ["modal close", "close cross", 20, "rgb(69, 68, 71)"],
      ["chip remove", "close cross", 18, "rgb(29, 28, 29)"],
      ["table download", "download arrow", 18, "rgb(97, 96, 97)"],
      ["data table menu download", "download arrow", 16, "rgb(29, 28, 29)"],
      ["chart download", "download arrow", 15, "rgb(29, 28, 29)"],
      ["table copy", "copy squares", 18, "rgb(97, 96, 97)"],
      ["data table menu copy", "copy squares", 16, "rgb(29, 28, 29)"],
      ["code copy", "copy squares", 16, "rgb(69, 68, 71)"],
      ["link card copy", "copy squares", 16, "rgb(69, 68, 71)"],
      ["citation link", "chain link", 12, "rgb(18, 100, 163)"],
      ["link card link", "chain link", 16, "rgb(29, 28, 29)"],
      ["link card new tab", "new tab arrow", 16, "rgb(69, 68, 71)"],
      ["image open", "open in new window", 20, "rgb(69, 68, 71)"],
      ["image more", "vertical ellipsis", 20, "rgb(69, 68, 71)"],
      ["chart more", "vertical ellipsis", 18, "rgb(97, 96, 97)"],
      ["chart table", "table", 15, "rgb(255, 255, 255)"],
      ["chart image", "image", 15, "rgb(94, 93, 96)"],
      ["private channel hash", "channel hash", 18, "rgb(29, 28, 29)"],
      ["private channel lock", "padlock", 13, "rgba(29, 28, 29, 0.7)"],
      ["private canvas", "padlock", 15, "rgb(18, 100, 163)"],
      ["rich text private channel", "padlock", 15, "rgba(29, 28, 29, 0.7)"],
      ["mrkdwn private channel", "padlock", 15, "rgba(29, 28, 29, 0.7)"],
      ["hidden file", "closed eye", 15, "rgb(29, 28, 29)"],
      ["private message", "message bubble", 15, "rgb(29, 28, 29)"],
    ];
    for (const [spot, drawing, size, color] of SHOWN) {
      it(`draws the ${drawing} at ${size}px in the ${spot}'s color`, async () => {
        const [extents, paints] = DRAWINGS[drawing]!;
        const drawn = await (
          await svgOf(spot)
        ).evaluate((el, shapes) => {
          const root = el as SVGSVGElement;
          const toBox = root.getScreenCTM()!.inverse();
          const all = [...root.querySelectorAll<SVGGeometryElement>(shapes)];
          const corners = all.flatMap((shape) => {
            const b = shape.getBBox();
            const m = toBox.multiply(shape.getScreenCTM()!);
            return [
              [b.x, b.y],
              [b.x + b.width, b.y],
              [b.x, b.y + b.height],
              [b.x + b.width, b.y + b.height],
            ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
          });
          const xs = corners.map((p) => p.x);
          const ys = corners.map((p) => p.y);
          const color = getComputedStyle(root).color;
          const box = root.getBoundingClientRect();
          return {
            size: [box.width, box.height],
            viewBox: root.getAttribute("viewBox"),
            hidden: root.getAttribute("aria-hidden"),
            color,
            extents: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
            paints: all.map((shape) => {
              const s = getComputedStyle(shape);
              let opacity = 1;
              for (
                let e: Element | null = shape;
                e && e !== root.parentElement;
                e = e.parentElement
              )
                opacity *= Number(getComputedStyle(e).opacity);
              const fill = s.fill === color && opacity === 1 && Number(s.fillOpacity) === 1;
              const stroke = s.stroke === color && opacity === 1 && Number(s.strokeOpacity) === 1;
              if (!stroke)
                return s.stroke === "none" && fill ? "fill" : `unpainted ${s.fill} ${s.stroke}`;
              if (s.fill !== "none" && !fill) return `unpainted ${s.fill} ${s.stroke}`;
              return `${fill ? "fill+stroke" : "stroke"} ${parseFloat(s.strokeWidth)} ${s.strokeLinecap}`;
            }),
          };
        }, SHAPES);
        expect({ ...drawn, extents: undefined }).toEqual({
          size: [size, size],
          viewBox: "0 0 20 20",
          hidden: "true",
          color,
          extents: undefined,
          paints,
        });
        drawn.extents.forEach((v, i) => expect(Math.abs(v - extents[i]!)).toBeLessThan(0.02));
      });
    }

    // The edges the extents can't see, including each stroke's width. Each pair of points sits
    // just inside and just outside one tuned edge, in the icon's 20-unit box, so a shape that turns
    // fails too: 0.07 from a straight edge or a dot, and 0.1 from a curve (0.15 where an engine's
    // approximation needs it). Each entry is a shape's index, whether its fill or stroke is probed,
    // and pairs of [x, y inside, x, y outside]. The chain link's second link is its first turned
    // half a turn about the center, and the cross's second stroke is its first mirrored across the
    // cross's own center line, x 9.96, so their points are derived.
    type Edges = [number, "fill" | "stroke", number[][]][];
    const halfTurn = (pairs: number[][]) => pairs.map((p) => p.map((v) => 20 - v));
    const mirrored = (pairs: number[][]) =>
      pairs.map(([a, b, c, e]) => [19.92 - a!, b!, 19.92 - c!, e!]);
    const CHAIN: number[][] = [
      [10.68, 5.29, 10.83, 5.41],
      [9.6, 4.41, 9.44, 4.28],
      [11.47, 4.51, 11.6, 4.66],
      [10.52, 3.49, 10.39, 3.34],
      [11.72, 4.31, 11.81, 4.41],
      [10.71, 3.27, 10.61, 3.17],
      [11.93, 4.1, 12.03, 4.2],
      [10.93, 3.06, 10.83, 2.96],
      [12.15, 3.89, 12.25, 3.99],
      [11.14, 2.85, 11.05, 2.75],
      [12.92, 3.29, 13.01, 3.47],
      [12.32, 2.04, 12.23, 1.86],
      [15.29, 3.2, 15.17, 3.47],
      [15.8, 2.01, 15.92, 1.74],
      [16.08, 3.77, 15.94, 3.92],
      [17.03, 2.75, 17.17, 2.61],
      [16.66, 4.54, 16.49, 4.63],
      [17.9, 3.9, 18.08, 3.81],
      [16.91, 6.67, 16.62, 6.59],
      [18.14, 7.05, 18.43, 7.13],
      [16.42, 7.52, 16.26, 7.4],
      [17.54, 8.35, 17.7, 8.47],
      [15.86, 8.07, 15.76, 7.97],
      [16.86, 9.11, 16.96, 9.21],
      [13.9, 9.96, 13.8, 9.86],
      [14.91, 11, 15.01, 11.1],
      [11.95, 11.84, 11.85, 11.74],
      [12.95, 12.89, 13.05, 12.99],
      [11.44, 11.98, 11.46, 11.78],
      [11.3, 13.37, 11.28, 13.57],
      [10.45, 11.75, 10.52, 11.56],
      [9.95, 13.05, 9.88, 13.23],
      [9.55, 11.26, 9.67, 11.1],
      [8.73, 12.39, 8.61, 12.55],
      [7.99, 10.71, 7.85, 10.57],
      [9.55, 5.65, 9.43, 5.81],
      [12.07, 13.42, 12.08, 13.56],
      [11.73, 11.97, 11.73, 11.83],
    ];
    const STROKE: number[][] = [
      [3.73, 4.69, 3.63, 4.79],
      [4.69, 3.73, 4.79, 3.63],
      [6.29, 7.25, 6.19, 7.35],
      [7.25, 6.29, 7.35, 6.19],
      [8.84, 9.8, 8.74, 9.9],
      [9.8, 8.84, 9.9, 8.74],
      [10.12, 11.08, 10.02, 11.18],
      [11.08, 10.12, 11.18, 10.02],
      [12.67, 13.63, 12.57, 13.73],
      [13.63, 12.67, 13.73, 12.57],
      [15.23, 16.19, 15.13, 16.29],
      [16.19, 15.23, 16.29, 15.13],
      [15.87, 15.87, 15.96, 15.96],
      [4.05, 4.05, 3.95, 3.95],
    ];
    const EDGES: [string, string, Edges][] = [
      [
        "trash",
        "trash",
        [
          [
            0,
            "stroke",
            [
              [8.21, 4.05, 8.35, 4.05],
              [6.8, 4.05, 6.66, 4.05],
              [8.21, 3.44, 8.35, 3.44],
              [6.8, 3.44, 6.66, 3.44],
              [8.21, 2.83, 8.35, 2.83],
              [6.8, 2.83, 6.66, 2.83],
              [8.33, 2.56, 8.33, 2.7],
              [8.33, 1.15, 8.33, 1.01],
              [10.15, 2.56, 10.15, 2.7],
              [10.15, 1.15, 10.15, 1.01],
              [11.67, 2.56, 11.67, 2.7],
              [11.67, 1.15, 11.67, 1.01],
              [11.8, 2.83, 11.66, 2.83],
              [13.21, 2.83, 13.35, 2.83],
              [11.8, 3.44, 11.66, 3.44],
              [13.21, 3.44, 13.35, 3.44],
              [11.8, 4.05, 11.66, 4.05],
              [13.21, 4.05, 13.35, 4.05],
              [12.5, 4.28, 12.5, 4.42],
              [7.5, 4.28, 7.5, 4.42],
            ],
          ],
          [
            1,
            "stroke",
            [
              [4.12, 5.05, 4.12, 5.19],
              [4.12, 3.64, 4.12, 3.5],
              [10.17, 5.05, 10.17, 5.19],
              [10.17, 3.64, 10.17, 3.5],
              [15.92, 5.05, 15.92, 5.19],
              [15.93, 3.65, 15.93, 3.51],
              [16.53, 5.77, 16.39, 5.77],
              [17.94, 5.77, 18.08, 5.77],
              [16.03, 6.63, 16.02, 6.43],
              [16.05, 7.97, 16.05, 8.17],
              [15.74, 6.6, 15.74, 6.46],
              [15.74, 8.01, 15.74, 8.15],
              [9.99, 6.6, 9.99, 6.46],
              [9.99, 8.01, 9.99, 8.15],
              [4.24, 6.6, 4.24, 6.46],
              [4.24, 8.01, 4.24, 8.15],
              [3.44, 6.03, 3.64, 6.03],
              [2.1, 6.04, 1.9, 6.04],
              [3.47, 5.73, 3.61, 5.73],
              [2.06, 5.73, 1.92, 5.73],
              [3.55, 5.13, 3.7, 5.28],
              [2.64, 4.22, 2.42, 4],
              [16.46, 5.13, 16.31, 5.28],
              [17.37, 4.22, 17.59, 4],
              [16.46, 6.52, 16.31, 6.37],
              [17.37, 7.43, 17.59, 7.65],
              [3.55, 6.52, 3.7, 6.37],
              [2.64, 7.43, 2.42, 7.65],
            ],
          ],
          [
            2,
            "stroke",
            [
              [3.57, 7.6, 3.43, 7.6],
              [4.98, 7.6, 5.12, 7.6],
              [3.56, 11.84, 3.42, 11.84],
              [4.97, 11.84, 5.11, 11.84],
              [3.57, 16.07, 3.43, 16.07],
              [4.97, 16.07, 5.11, 16.07],
              [4.08, 17.6, 3.84, 17.79],
              [5.06, 16.83, 5.3, 16.64],
              [5.56, 18.42, 5.55, 18.62],
              [5.66, 17.08, 5.68, 16.88],
              [5.91, 18.45, 5.91, 18.59],
              [5.92, 17.05, 5.92, 16.91],
              [10.15, 18.45, 10.15, 18.6],
              [10.15, 17.05, 10.15, 16.91],
              [14.09, 18.45, 14.09, 18.59],
              [14.08, 17.05, 14.08, 16.91],
              [15.62, 17.91, 15.81, 18.15],
              [14.82, 16.95, 14.63, 16.72],
              [16.4, 16.42, 16.6, 16.43],
              [15.06, 16.33, 14.86, 16.32],
              [16.43, 16.07, 16.57, 16.07],
              [15.02, 16.07, 14.88, 16.07],
              [16.43, 11.84, 16.57, 11.84],
              [15.02, 11.84, 14.88, 11.84],
              [16.43, 7.6, 16.57, 7.6],
              [15.02, 7.6, 14.88, 7.6],
              [15.73, 7.37, 15.73, 7.23],
              [4.27, 7.37, 4.27, 7.23],
            ],
          ],
          [
            3,
            "stroke",
            [
              [7.55, 10.66, 7.41, 10.66],
              [8.96, 10.66, 9.1, 10.66],
              [7.55, 12.49, 7.41, 12.49],
              [8.96, 12.49, 9.1, 12.49],
              [7.55, 14.33, 7.41, 14.33],
              [8.96, 14.33, 9.1, 14.33],
              [11.05, 10.81, 10.91, 10.81],
              [12.46, 10.81, 12.6, 10.81],
              [11.05, 12.65, 10.91, 12.65],
              [12.46, 12.65, 12.6, 12.65],
              [11.05, 14.48, 10.91, 14.48],
              [12.46, 14.48, 12.6, 14.48],
              [8.25, 15.43, 8.25, 15.63],
              [8.25, 9.68, 8.25, 9.48],
              [11.75, 15.46, 11.75, 15.66],
              [11.75, 9.69, 11.75, 9.49],
            ],
          ],
        ],
      ],
      [
        "thumbs",
        "thumbs up",
        [
          [
            0,
            "stroke",
            [
              [5.11, 6.775, 5.11, 6.635],
              [5.11, 8.105, 5.11, 8.245],
              [3.91, 6.775, 3.91, 6.635],
              [3.91, 8.105, 3.91, 8.245],
              [2.71, 6.775, 2.71, 6.635],
              [2.71, 8.105, 2.71, 8.245],
              [1.075, 8.27, 0.935, 8.27],
              [2.405, 8.27, 2.545, 8.27],
              [1.075, 11.57, 0.935, 11.57],
              [2.405, 11.57, 2.545, 11.57],
              [1.075, 14.87, 0.935, 14.87],
              [2.405, 14.87, 2.545, 14.87],
              [1.322, 16.26, 1.042, 16.369],
              [2.421, 15.859, 2.701, 15.75],
              [2.55, 17.679, 2.408, 17.943],
              [3.109, 16.651, 3.252, 16.387],
              [3.98, 18.085, 3.98, 18.225],
              [3.992, 16.755, 3.999, 16.615],
              [4.29, 18.085, 4.29, 18.225],
              [4.29, 16.755, 4.29, 16.615],
              [4.89, 18.085, 4.89, 18.225],
              [4.89, 16.755, 4.89, 16.615],
              [5.19, 18.085, 5.19, 18.225],
              [5.19, 16.755, 5.19, 16.615],
              [6.675, 16.44, 6.815, 16.44],
              [5.345, 16.44, 5.205, 16.44],
              [6.675, 12.24, 6.815, 12.24],
              [5.345, 12.24, 5.205, 12.24],
              [6.675, 8.34, 6.815, 8.34],
              [5.345, 8.34, 5.205, 8.34],
            ],
          ],
          [
            1,
            "stroke",
            [
              [6.709, 7.649, 6.818, 7.738],
              [5.706, 6.776, 5.602, 6.682],
              [8.296, 5.826, 8.4, 5.92],
              [7.293, 4.953, 7.189, 4.859],
              [9.683, 4.233, 9.787, 4.327],
              [8.68, 3.36, 8.571, 3.271],
              [10.227, 2.954, 10.508, 3.058],
              [9.133, 2.54, 8.853, 2.432],
              [10.734, 2.366, 10.886, 2.625],
              [10.163, 1.345, 10.028, 1.077],
              [11.511, 2.249, 11.449, 2.542],
              [11.739, 1.101, 11.801, 0.808],
              [12.169, 2.661, 11.929, 2.841],
              [13.091, 1.94, 13.322, 1.749],
              [12.306, 3.315, 12.168, 3.294],
              [13.553, 3.513, 13.849, 3.559],
              [12.247, 3.519, 12.112, 3.481],
              [13.521, 3.9, 13.656, 3.939],
              [11.735, 5.259, 11.601, 5.22],
              [13.012, 5.631, 13.147, 5.669],
              [11.309, 6.71, 11.175, 6.668],
              [12.586, 7.079, 12.72, 7.12],
              [13.14, 8.488, 13.169, 8.625],
              [12.89, 7.182, 12.861, 7.045],
              [14.33, 8.259, 14.35, 8.397],
              [14.071, 6.954, 14.049, 6.816],
              [15.51, 8.031, 15.54, 8.168],
              [15.261, 6.724, 15.23, 6.588],
              [16.199, 7.991, 16.019, 8.231],
              [16.883, 7.041, 17.046, 6.79],
              [16.375, 8.582, 16.235, 8.589],
              [17.705, 8.53, 17.845, 8.53],
              [16.375, 8.86, 16.235, 8.86],
              [17.705, 8.86, 17.845, 8.86],
              [16.375, 10.37, 16.235, 10.37],
              [17.705, 10.37, 17.845, 10.37],
              [16.375, 11.88, 16.235, 11.88],
              [17.705, 11.88, 17.845, 11.88],
              [16.406, 12.999, 16.112, 12.94],
              [17.563, 13.173, 17.86, 13.217],
              [16.116, 13.999, 15.839, 13.883],
              [17.186, 14.472, 17.463, 14.588],
              [15.567, 14.912, 15.341, 14.716],
              [16.487, 15.636, 16.721, 15.823],
              [14.819, 15.639, 14.639, 15.399],
              [15.518, 16.578, 15.698, 16.818],
              [13.901, 16.157, 13.779, 15.883],
              [14.331, 17.245, 14.448, 17.522],
              [12.876, 16.424, 12.844, 16.125],
              [13.023, 17.584, 13.068, 17.881],
              [12.05, 16.375, 12.05, 16.235],
              [12.05, 17.705, 12.05, 17.845],
              [9.03, 16.375, 9.03, 16.235],
              [9.03, 17.705, 9.03, 17.845],
              [6.31, 16.375, 6.31, 16.235],
              [6.31, 17.705, 6.31, 17.845],
              [6.08, 17.04, 5.94, 17.04],
              [6.06, 7.39, 5.96, 7.49],
            ],
          ],
        ],
      ],
      [
        "picked thumbs",
        "picked thumbs up",
        [
          [
            0,
            "stroke",
            [
              [4.27, 6.78, 4.27, 6.64],
              [4.27, 7.69, 4.27, 7.83],
              [3.36, 6.78, 3.36, 6.64],
              [3.36, 7.69, 3.36, 7.83],
              [2.76, 6.78, 2.76, 6.64],
              [2.76, 7.69, 2.76, 7.83],
              [1.53, 7.98, 1.39, 7.98],
              [2.44, 7.98, 2.58, 7.98],
              [1.53, 11.92, 1.39, 11.92],
              [2.44, 11.92, 2.58, 11.92],
              [1.53, 15.87, 1.39, 15.87],
              [2.43, 15.87, 2.57, 15.87],
              [1.91, 17.22, 1.65, 17.38],
              [2.55, 16.84, 2.81, 16.69],
              [2.99, 18.2, 2.92, 18.39],
              [3.29, 17.41, 3.36, 17.22],
              [4.03, 18.38, 4.03, 18.52],
              [4.03, 17.47, 4.03, 17.33],
              [4.34, 18.38, 4.34, 18.52],
              [4.34, 17.47, 4.34, 17.33],
              [5.34, 17.25, 5.48, 17.25],
              [4.43, 17.25, 4.29, 17.25],
              [5.34, 12.4, 5.48, 12.4],
              [4.43, 12.4, 4.29, 12.4],
              [5.34, 7.85, 5.48, 7.85],
              [4.43, 7.85, 4.29, 7.85],
            ],
          ],
          [
            1,
            "stroke",
            [
              [7.62, 6.91, 7.73, 7],
              [6.92, 6.34, 6.81, 6.25],
              [8.76, 5.52, 8.87, 5.61],
              [8.05, 4.94, 7.95, 4.86],
              [9.9, 4.12, 10, 4.21],
              [9.19, 3.55, 9.08, 3.46],
              [10.35, 2.93, 10.54, 3.01],
              [9.58, 2.57, 9.4, 2.49],
              [10.98, 2.27, 11.07, 2.44],
              [10.58, 1.52, 10.48, 1.34],
              [11.87, 2.12, 11.84, 2.32],
              [12.01, 1.28, 12.04, 1.08],
              [12.71, 2.51, 12.49, 2.71],
              [13.26, 1.99, 13.47, 1.78],
              [13.06, 3.35, 12.86, 3.37],
              [13.9, 3.29, 14.1, 3.27],
              [12.95, 3.8, 12.82, 3.76],
              [13.83, 4.02, 13.97, 4.05],
              [12.52, 5.54, 12.38, 5.51],
              [13.4, 5.76, 13.53, 5.8],
              [12.15, 7, 12.02, 6.97],
              [13.04, 7.22, 13.17, 7.25],
              [13.35, 8.29, 13.37, 8.43],
              [13.22, 7.39, 13.2, 7.25],
              [14.84, 8.08, 14.86, 8.22],
              [14.71, 7.18, 14.69, 7.04],
              [16.02, 7.91, 16.04, 8.05],
              [15.9, 7.01, 15.88, 6.87],
              [16.86, 7.92, 16.74, 8.08],
              [17.36, 7.23, 17.48, 7.07],
              [17.07, 8.64, 16.93, 8.64],
              [17.98, 8.64, 18.12, 8.64],
              [17.07, 10.74, 16.93, 10.74],
              [17.98, 10.74, 18.12, 10.74],
              [17.07, 12.85, 16.93, 12.85],
              [17.98, 12.85, 18.12, 12.85],
              [17, 13.95, 16.81, 13.9],
              [17.83, 14.13, 18.03, 14.17],
              [16.63, 14.96, 16.45, 14.86],
              [17.37, 15.36, 17.55, 15.46],
              [15.99, 15.82, 15.84, 15.68],
              [16.59, 16.42, 16.73, 16.56],
              [15.13, 16.48, 15.03, 16.31],
              [15.55, 17.22, 15.65, 17.39],
              [14.13, 16.88, 14.08, 16.68],
              [14.33, 17.7, 14.37, 17.9],
              [13.04, 16.99, 13.03, 16.79],
              [13.04, 17.83, 13.04, 18.03],
              [12.74, 16.95, 12.74, 16.81],
              [12.74, 17.86, 12.74, 18],
              [10.04, 16.95, 10.04, 16.81],
              [10.04, 17.86, 10.04, 18],
              [7.63, 16.95, 7.63, 16.81],
              [7.63, 17.86, 7.63, 18],
              [7.54, 16.76, 7.68, 16.76],
              [6.63, 16.76, 6.49, 16.76],
              [7.53, 11.96, 7.67, 11.96],
              [6.62, 11.96, 6.48, 11.96],
              [7.53, 7.16, 7.67, 7.16],
              [6.62, 7.16, 6.48, 7.16],
            ],
          ],
        ],
      ],
      [
        "file upload arrow",
        "file upload",
        [
          [
            0,
            "stroke",
            [
              [3.81, 10.05, 3.95, 10.05],
              [2.5, 10.05, 2.36, 10.05],
              [3.81, 7.64, 3.95, 7.64],
              [2.5, 7.64, 2.36, 7.64],
              [3.81, 5.23, 3.95, 5.23],
              [2.5, 5.23, 2.36, 5.23],
              [3.88, 4.25, 4.07, 4.32],
              [2.7, 3.83, 2.51, 3.76],
              [4.72, 3.22, 4.86, 3.49],
              [4.19, 2.2, 4.05, 1.94],
              [5.63, 3.06, 5.63, 3.26],
              [5.6, 1.82, 5.59, 1.62],
              [5.91, 3.09, 5.91, 3.23],
              [5.91, 1.78, 5.91, 1.64],
              [9.53, 3.09, 9.53, 3.23],
              [9.53, 1.78, 9.53, 1.64],
              [13.14, 3.1, 13.14, 3.24],
              [13.14, 1.79, 13.14, 1.65],
              [13.42, 3.12, 13.31, 3.21],
              [14.43, 2.28, 14.53, 2.19],
              [14.77, 4.73, 14.66, 4.82],
              [15.78, 3.9, 15.88, 3.81],
              [15.93, 6.12, 15.82, 6.21],
              [16.93, 5.28, 17.04, 5.19],
              [16.07, 6.5, 15.93, 6.5],
              [17.38, 6.5, 17.52, 6.5],
              [16.07, 10.71, 15.93, 10.71],
              [17.38, 10.71, 17.52, 10.71],
              [16.07, 14.63, 15.93, 14.63],
              [17.38, 14.63, 17.52, 14.63],
              [16.03, 15.65, 15.84, 15.59],
              [17.23, 16, 17.42, 16.06],
              [15.26, 16.72, 15.1, 16.47],
              [15.85, 17.71, 16, 17.97],
              [14.37, 16.93, 14.36, 16.73],
              [14.44, 18.18, 14.45, 18.38],
              [13.81, 16.9, 13.81, 16.76],
              [13.81, 18.21, 13.81, 18.35],
              [11.7, 16.9, 11.7, 16.76],
              [11.7, 18.21, 11.7, 18.35],
              [9.89, 16.9, 9.89, 16.76],
              [9.89, 18.21, 9.89, 18.35],
              [8.97, 17.56, 8.77, 17.56],
              [3.15, 10.98, 3.15, 11.18],
            ],
          ],
          [
            1,
            "stroke",
            [
              [11.08, 5.1, 10.94, 5.1],
              [12.39, 5.1, 12.53, 5.1],
              [11.08, 5.41, 10.94, 5.41],
              [12.39, 5.41, 12.53, 5.41],
              [11.08, 5.71, 10.94, 5.71],
              [12.39, 5.71, 12.53, 5.71],
              [11.54, 7.22, 11.3, 7.41],
              [12.44, 6.51, 12.67, 6.32],
              [13.06, 7.92, 13.06, 8.12],
              [13.07, 6.68, 13.08, 6.48],
              [13.37, 7.96, 13.37, 8.1],
              [13.37, 6.65, 13.37, 6.51],
              [13.67, 7.96, 13.67, 8.1],
              [13.67, 6.65, 13.67, 6.51],
              [13.98, 7.96, 13.98, 8.1],
              [13.98, 6.65, 13.98, 6.51],
              [14.9, 7.3, 15.1, 7.3],
              [11.74, 4.18, 11.74, 3.98],
            ],
          ],
          [
            2,
            "stroke",
            [
              [5.81, 17.4, 5.95, 17.4],
              [4.5, 17.4, 4.36, 17.4],
              [5.81, 16.18, 5.95, 16.18],
              [4.5, 16.18, 4.36, 16.18],
              [5.81, 14.97, 5.95, 14.97],
              [4.5, 14.97, 4.36, 14.97],
              [3.47, 15.46, 3.57, 15.56],
              [2.54, 14.53, 2.44, 14.43],
              [3.9, 15.03, 4, 15.13],
              [2.97, 14.1, 2.87, 14],
              [4.11, 14.81, 4.21, 14.91],
              [3.19, 13.89, 3.09, 13.79],
              [5.97, 14.6, 5.88, 14.7],
              [6.9, 13.67, 7, 13.58],
              [6.4, 15.03, 6.3, 15.13],
              [7.33, 14.1, 7.43, 14],
              [6.83, 15.46, 6.73, 15.56],
              [7.76, 14.53, 7.86, 14.43],
              [5.15, 12.23, 5.15, 12.03],
              [5.15, 18.33, 5.15, 18.53],
              [7.95, 15.65, 8.09, 15.79],
              [2.38, 15.62, 2.24, 15.76],
            ],
          ],
        ],
      ],
      ["close cross", "modal close", [[0, "stroke", [...STROKE, ...mirrored(STROKE)]]]],
      [
        "download arrow",
        "table download",
        [
          [
            0,
            "stroke",
            [
              [9.32, 4.3, 9.18, 4.3],
              [10.68, 4.3, 10.82, 4.3],
              [9.32, 7.62, 9.18, 7.62],
              [10.68, 7.62, 10.82, 7.62],
              [9.32, 10.94, 9.18, 10.94],
              [10.68, 10.94, 10.82, 10.94],
              [5.94, 9.9, 5.84, 10],
              [6.9, 8.94, 7, 8.84],
              [7.01, 10.97, 6.91, 11.07],
              [7.97, 10.01, 8.07, 9.91],
              [8.08, 12.04, 7.98, 12.14],
              [9.04, 11.08, 9.14, 10.98],
              [12.03, 11.93, 12.13, 12.03],
              [11.07, 10.97, 10.97, 10.87],
              [13.09, 10.87, 13.19, 10.97],
              [12.13, 9.91, 12.03, 9.81],
              [14.16, 9.8, 14.26, 9.9],
              [13.2, 8.84, 13.1, 8.74],
              [6.45, 16.68, 6.45, 16.82],
              [6.45, 15.32, 6.45, 15.18],
              [10.08, 16.68, 10.08, 16.82],
              [10.08, 15.32, 10.08, 15.18],
              [13.7, 16.68, 13.7, 16.82],
              [13.7, 15.32, 13.7, 15.18],
              [10, 3.35, 10, 3.15],
              [14.45, 8.55, 14.59, 8.41],
              [5.58, 8.58, 5.43, 8.43],
              [14.65, 16, 14.85, 16],
              [5.39, 16, 5.19, 16],
            ],
          ],
        ],
      ],
      [
        "copy squares",
        "table copy",
        [
          [
            0,
            "stroke",
            [
              [8.34, 2.91, 8.34, 3.05],
              [8.34, 1.51, 8.34, 1.37],
              [11.95, 2.91, 11.95, 3.05],
              [11.95, 1.51, 11.95, 1.37],
              [15.56, 2.91, 15.56, 3.05],
              [15.56, 1.51, 15.56, 1.37],
              [17.16, 4.29, 17.02, 4.29],
              [18.56, 4.29, 18.7, 4.29],
              [17.16, 7.9, 17.02, 7.9],
              [18.56, 7.9, 18.7, 7.9],
              [17.16, 11.51, 17.02, 11.51],
              [18.56, 11.51, 18.7, 11.51],
              [15.74, 13.06, 15.74, 12.92],
              [15.74, 14.46, 15.74, 14.6],
              [12.13, 13.06, 12.13, 12.92],
              [12.13, 14.46, 12.13, 14.6],
              [8.52, 13.06, 8.52, 12.92],
              [8.52, 14.46, 8.52, 14.6],
              [6.92, 11.68, 7.06, 11.68],
              [5.52, 11.68, 5.38, 11.68],
              [6.92, 8.07, 7.06, 8.07],
              [5.52, 8.07, 5.38, 8.07],
              [6.92, 4.46, 7.06, 4.46],
              [5.52, 4.46, 5.38, 4.46],
              [7.23, 3.22, 7.37, 3.36],
              [16.85, 3.22, 16.71, 3.36],
              [16.85, 12.75, 16.71, 12.61],
              [7.23, 12.75, 7.37, 12.61],
            ],
          ],
          [
            1,
            "stroke",
            [
              [3.52, 5.02, 3.48, 4.82],
              [3.75, 6.34, 3.78, 6.53],
              [1.9, 6.2, 1.64, 6.05],
              [2.97, 6.82, 3.23, 6.97],
              [1.5, 7.67, 1.36, 7.67],
              [2.9, 7.67, 3.04, 7.67],
              [1.5, 11.88, 1.36, 11.88],
              [2.9, 11.88, 3.04, 11.88],
              [1.5, 15.8, 1.36, 15.8],
              [2.9, 15.79, 3.04, 15.79],
              [1.92, 17.28, 1.67, 17.43],
              [2.98, 16.63, 3.24, 16.47],
              [3.16, 18.32, 3.09, 18.51],
              [3.59, 17.05, 3.65, 16.86],
              [4.27, 18.48, 4.27, 18.62],
              [4.27, 17.08, 4.27, 16.94],
              [8.18, 18.48, 8.18, 18.62],
              [8.18, 17.08, 8.18, 16.94],
              [11.79, 18.48, 11.79, 18.62],
              [11.79, 17.08, 11.79, 16.94],
              [13.26, 18.09, 13.41, 18.35],
              [12.64, 17.01, 12.49, 16.75],
              [14.34, 16.88, 14.53, 16.95],
              [13.08, 16.42, 12.9, 16.35],
              [13.82, 16.13, 13.82, 15.99],
              [3.86, 5.65, 4, 5.65],
            ],
          ],
        ],
      ],
      [
        "chain link",
        "link card link",
        [
          [0, "stroke", CHAIN],
          [1, "stroke", halfTurn(CHAIN)],
        ],
      ],
      [
        "new tab arrow",
        "link card new tab",
        [
          [
            0,
            "stroke",
            [
              [7.85, 4.17, 7.85, 4.03],
              [7.85, 5.48, 7.85, 5.62],
              [6.94, 4.17, 6.94, 4.03],
              [6.94, 5.48, 6.94, 5.62],
              [6.04, 4.17, 6.04, 4.03],
              [6.04, 5.48, 6.04, 5.62],
              [4.69, 4.3, 4.64, 4.11],
              [4.99, 5.51, 5.04, 5.71],
              [2.29, 6.38, 2.1, 6.3],
              [3.44, 6.86, 3.63, 6.93],
              [2.03, 7.79, 1.83, 7.78],
              [3.27, 7.8, 3.47, 7.81],
              [2, 8.1, 1.86, 8.1],
              [3.31, 8.1, 3.45, 8.1],
              [2, 11.11, 1.86, 11.11],
              [3.31, 11.11, 3.45, 11.11],
              [2, 14.12, 1.86, 14.12],
              [3.31, 14.12, 3.45, 14.12],
              [2.2, 15.5, 2, 15.57],
              [3.38, 15.12, 3.57, 15.06],
              [4.11, 17.58, 3.99, 17.86],
              [4.59, 16.54, 4.71, 16.26],
              [5.5, 17.94, 5.49, 18.14],
              [5.54, 16.7, 5.54, 16.5],
              [5.82, 17.97, 5.82, 18.11],
              [5.82, 16.66, 5.82, 16.52],
              [8.83, 17.97, 8.83, 18.11],
              [8.83, 16.66, 8.83, 16.52],
              [11.84, 17.97, 11.84, 18.11],
              [11.84, 16.66, 11.84, 16.52],
              [13.21, 17.81, 13.26, 18.01],
              [12.87, 16.61, 12.81, 16.42],
              [15.36, 15.98, 15.63, 16.11],
              [14.33, 15.46, 14.06, 15.33],
              [15.77, 14.6, 15.97, 14.61],
              [14.52, 14.53, 14.32, 14.52],
              [15.8, 13.96, 15.94, 13.96],
              [14.49, 13.96, 14.35, 13.96],
              [15.8, 13.06, 15.94, 13.06],
              [14.49, 13.06, 14.35, 13.06],
              [15.8, 12.15, 15.94, 12.15],
              [14.49, 12.15, 14.35, 12.15],
              [15.15, 11.23, 15.15, 11.03],
              [8.77, 4.82, 8.97, 4.82],
            ],
          ],
          [
            1,
            "stroke",
            [
              [12.95, 3.5, 12.95, 3.64],
              [12.95, 2.19, 12.95, 2.05],
              [14.16, 3.5, 14.16, 3.64],
              [14.16, 2.19, 14.16, 2.05],
              [15.07, 3.5, 15.07, 3.64],
              [15.07, 2.19, 15.07, 2.05],
              [16.49, 4.7, 16.35, 4.7],
              [17.8, 4.7, 17.94, 4.7],
              [16.49, 5.92, 16.35, 5.92],
              [17.8, 5.92, 17.94, 5.92],
              [16.49, 6.82, 16.35, 6.82],
              [17.8, 6.82, 17.94, 6.82],
              [15.35, 3.73, 15.25, 3.63],
              [16.28, 4.65, 16.38, 4.75],
              [11.93, 7.16, 11.84, 7.06],
              [12.86, 8.09, 12.96, 8.18],
              [8.52, 10.59, 8.42, 10.49],
              [9.45, 11.52, 9.55, 11.62],
              [17.15, 7.97, 17.15, 8.17],
              [12.02, 2.85, 11.82, 2.85],
              [8.33, 11.71, 8.19, 11.85],
              [17.56, 2.44, 17.7, 2.3],
            ],
          ],
        ],
      ],
      [
        "open in new window",
        "image open",
        [
          [
            0,
            "stroke",
            [
              [8.92, 2.38, 8.92, 2.52],
              [8.92, 1.02, 8.92, 0.88],
              [12.24, 2.38, 12.24, 2.52],
              [12.24, 1.02, 12.24, 0.88],
              [15.56, 2.38, 15.56, 2.52],
              [15.56, 1.02, 15.56, 0.88],
              [17.57, 4.34, 17.43, 4.34],
              [18.93, 4.34, 19.07, 4.34],
              [17.57, 7.65, 17.43, 7.65],
              [18.93, 7.65, 19.07, 7.65],
              [17.57, 10.97, 17.43, 10.97],
              [18.93, 10.97, 19.07, 10.97],
              [15.69, 13.1, 15.69, 12.9],
              [15.7, 14.4, 15.71, 14.6],
              [15.4, 13.07, 15.4, 12.93],
              [15.4, 14.43, 15.4, 14.57],
              [12.08, 13.07, 12.08, 12.93],
              [12.08, 14.43, 12.08, 14.57],
              [9.06, 13.07, 9.06, 12.93],
              [9.06, 14.43, 9.06, 14.57],
              [6.87, 11.25, 7.07, 11.25],
              [5.57, 11.28, 5.37, 11.28],
              [6.9, 10.96, 7.04, 10.96],
              [5.54, 10.96, 5.4, 10.96],
              [6.9, 7.64, 7.04, 7.64],
              [5.54, 7.64, 5.4, 7.64],
              [6.9, 4.33, 7.04, 4.33],
              [5.54, 4.32, 5.4, 4.32],
              [7.38, 2.86, 7.52, 3],
              [17.09, 2.86, 16.95, 3],
              [17.09, 12.59, 16.95, 12.45],
              [7.38, 12.59, 7.52, 12.45],
            ],
          ],
          [
            1,
            "stroke",
            [
              [5.92, 5.6, 5.92, 5.46],
              [5.92, 6.96, 5.92, 7.1],
              [5.02, 5.6, 5.02, 5.46],
              [5.02, 6.96, 5.02, 7.1],
              [4.11, 5.6, 4.11, 5.46],
              [4.11, 6.96, 4.11, 7.1],
              [2.67, 5.87, 2.58, 5.68],
              [3.2, 7.05, 3.29, 7.23],
              [1.53, 6.94, 1.28, 6.78],
              [2.56, 7.56, 2.82, 7.71],
              [1.11, 8.39, 0.91, 8.39],
              [2.41, 8.41, 2.61, 8.41],
              [1.08, 8.7, 0.94, 8.7],
              [2.44, 8.7, 2.58, 8.7],
              [1.08, 12.31, 0.94, 12.31],
              [2.44, 12.31, 2.58, 12.31],
              [1.08, 15.62, 0.94, 15.62],
              [2.44, 15.62, 2.58, 15.62],
              [1.27, 17.04, 1.08, 17.1],
              [2.49, 16.59, 2.68, 16.52],
              [2.25, 18.25, 2.07, 18.49],
              [2.95, 17.27, 3.12, 17.03],
              [3.69, 18.78, 3.68, 18.98],
              [3.75, 17.48, 3.76, 17.28],
              [4.03, 18.81, 4.02, 18.95],
              [4.03, 17.45, 4.03, 17.31],
              [7.64, 18.81, 7.64, 18.95],
              [7.64, 17.45, 7.64, 17.31],
              [11.25, 18.81, 11.25, 18.95],
              [11.25, 17.45, 11.25, 17.31],
              [12.67, 18.62, 12.73, 18.81],
              [12.22, 17.4, 12.15, 17.21],
              [13.87, 17.63, 14.12, 17.81],
              [12.89, 16.94, 12.65, 16.77],
              [14.4, 16.19, 14.6, 16.2],
              [13.1, 16.13, 12.9, 16.12],
              [14.43, 15.86, 14.57, 15.86],
              [13.07, 15.86, 12.93, 15.86],
              [14.43, 14.95, 14.57, 14.95],
              [13.07, 14.95, 12.93, 14.95],
              [14.43, 14.05, 14.57, 14.05],
              [13.07, 14.05, 12.93, 14.05],
              [13.75, 13.82, 13.75, 13.68],
              [6.15, 6.28, 6.29, 6.28],
            ],
          ],
          [
            2,
            "stroke",
            [
              [10.88, 5.84, 10.88, 5.98],
              [10.88, 4.51, 10.88, 4.37],
              [11.79, 5.84, 11.79, 5.98],
              [11.79, 4.51, 11.79, 4.37],
              [12.71, 5.84, 12.71, 5.98],
              [12.71, 4.51, 12.71, 4.37],
              [14.19, 7, 14.05, 7],
              [15.52, 7, 15.66, 7],
              [14.19, 8.23, 14.05, 8.23],
              [15.52, 8.23, 15.66, 8.23],
              [14.19, 9.14, 14.05, 9.14],
              [15.52, 9.14, 15.66, 9.14],
              [12.9, 6.16, 12.8, 6.06],
              [13.83, 7.11, 13.93, 7.21],
              [11.16, 7.88, 11.06, 7.78],
              [12.09, 8.83, 12.19, 8.93],
              [9.42, 9.6, 9.32, 9.5],
              [10.35, 10.55, 10.45, 10.65],
              [14.85, 10.12, 14.85, 10.32],
              [9.93, 5.17, 9.73, 5.17],
              [9.22, 10.74, 9.08, 10.88],
              [15.27, 4.75, 15.42, 4.61],
            ],
          ],
          [
            3,
            "stroke",
            [
              [2.3, 12.35, 2.4, 12.45],
              [1.65, 11.7, 1.55, 11.6],
              [4.21, 10.44, 4.31, 10.54],
              [3.56, 9.79, 3.46, 9.69],
              [6.12, 8.53, 6.22, 8.63],
              [5.47, 7.88, 5.37, 7.78],
              [4.79, 13.86, 4.89, 13.96],
              [4.14, 13.21, 4.04, 13.11],
              [5.64, 13.01, 5.74, 13.11],
              [4.99, 12.36, 4.89, 12.26],
              [6.28, 12.37, 6.38, 12.47],
              [5.63, 11.72, 5.53, 11.62],
              [2.45, 16.2, 2.55, 16.3],
              [1.8, 15.55, 1.7, 15.45],
              [3.3, 15.35, 3.4, 15.45],
              [2.65, 14.7, 2.55, 14.6],
              [4.15, 14.5, 4.25, 14.6],
              [3.5, 13.85, 3.4, 13.75],
              [4.42, 18.24, 4.52, 18.34],
              [3.77, 17.59, 3.67, 17.49],
              [6.33, 16.33, 6.43, 16.42],
              [5.68, 15.68, 5.58, 15.58],
              [8.24, 14.41, 8.34, 14.51],
              [7.59, 13.76, 7.49, 13.66],
              [8.51, 18.15, 8.61, 18.25],
              [7.86, 17.5, 7.76, 17.4],
              [10.42, 16.24, 10.52, 16.34],
              [9.77, 15.59, 9.67, 15.49],
              [12.33, 14.32, 12.43, 14.42],
              [11.68, 13.67, 11.58, 13.58],
              [12.59, 18.07, 12.69, 18.16],
              [11.94, 17.42, 11.84, 17.32],
              [13.23, 17.43, 13.33, 17.53],
              [12.58, 16.78, 12.48, 16.68],
              [13.86, 16.79, 13.96, 16.89],
              [13.21, 16.14, 13.11, 16.04],
              [6.17, 7.83, 6.26, 7.74],
              [1.81, 12.19, 1.71, 12.29],
              [6.14, 11.86, 6.24, 11.76],
              [1.81, 16.19, 1.72, 16.28],
              [8.2, 13.8, 8.3, 13.7],
              [3.95, 18.06, 3.86, 18.15],
              [12.17, 13.83, 12.27, 13.73],
              [7.96, 18.05, 7.86, 18.15],
              [13.7, 16.3, 13.8, 16.2],
              [11.94, 18.07, 11.84, 18.17],
            ],
          ],
        ],
      ],
      [
        "vertical ellipsis",
        "image more",
        [
          [
            0,
            "fill",
            [
              [11.63, 4, 11.77, 4],
              [8.37, 4, 8.23, 4],
            ],
          ],
          [
            1,
            "fill",
            [
              [10, 11.63, 10, 11.77],
              [10, 8.37, 10, 8.23],
            ],
          ],
          [
            2,
            "fill",
            [
              [11.63, 16, 11.77, 16],
              [8.37, 16, 8.23, 16],
            ],
          ],
        ],
      ],
      [
        "table",
        "chart table",
        [
          [
            0,
            "stroke",
            [
              [1.61, 5.62, 1.47, 5.62],
              [2.93, 5.62, 3.07, 5.62],
              [1.61, 10.13, 1.47, 10.13],
              [2.93, 10.13, 3.07, 10.13],
              [1.61, 14.63, 1.47, 14.63],
              [2.93, 14.63, 3.07, 14.63],
              [1.88, 16.08, 1.7, 16.16],
              [3.02, 15.53, 3.2, 15.45],
              [2.99, 17.21, 2.9, 17.39],
              [3.56, 16.09, 3.65, 15.91],
              [4.44, 17.51, 4.44, 17.65],
              [4.44, 16.19, 4.44, 16.05],
              [10.15, 17.51, 10.15, 17.65],
              [10.15, 16.19, 10.15, 16.05],
              [15.56, 17.51, 15.56, 17.65],
              [15.56, 16.19, 15.56, 16.05],
              [17.01, 17.21, 17.1, 17.39],
              [16.44, 16.09, 16.35, 15.91],
              [18.12, 16.08, 18.3, 16.16],
              [16.98, 15.53, 16.8, 15.45],
              [18.39, 14.63, 18.53, 14.63],
              [17.07, 14.63, 16.93, 14.63],
              [18.39, 10.13, 18.53, 10.13],
              [17.07, 10.13, 16.93, 10.13],
              [18.39, 5.62, 18.53, 5.62],
              [17.07, 5.62, 16.93, 5.62],
              [17.73, 5.39, 17.73, 5.25],
              [2.27, 5.39, 2.27, 5.25],
            ],
          ],
          [
            1,
            "stroke",
            [
              [2.86, 5.11, 3.06, 5.14],
              [1.73, 4.93, 1.53, 4.9],
              [3.25, 4.39, 3.38, 4.53],
              [2.46, 3.55, 2.32, 3.4],
              [4, 4.05, 4.02, 4.25],
              [3.88, 2.91, 3.86, 2.71],
              [4.54, 4.08, 4.54, 4.22],
              [4.54, 2.87, 4.54, 2.73],
              [10, 4.08, 10, 4.22],
              [10, 2.87, 10, 2.73],
              [15.46, 4.08, 15.46, 4.22],
              [15.46, 2.87, 15.46, 2.73],
              [16.41, 4.16, 16.33, 4.34],
              [16.88, 3.11, 16.96, 2.93],
              [17.01, 4.72, 16.83, 4.81],
              [18.02, 4.18, 18.2, 4.08],
              [17.73, 5.25, 17.73, 5.39],
              [2.27, 5.25, 2.27, 5.39],
            ],
          ],
          [
            2,
            "stroke",
            [
              [2.57, 8.52, 2.57, 8.66],
              [2.57, 7.17, 2.57, 7.03],
              [10.08, 8.52, 10.08, 8.66],
              [10.08, 7.17, 10.08, 7.03],
              [17.28, 8.52, 17.28, 8.66],
              [17.28, 7.17, 17.28, 7.03],
              [2.72, 12.92, 2.72, 13.06],
              [2.72, 11.57, 2.72, 11.43],
              [10.23, 12.92, 10.23, 13.06],
              [10.23, 11.57, 10.23, 11.43],
              [17.43, 12.92, 17.43, 13.06],
              [17.43, 11.57, 17.43, 11.43],
              [17.65, 7.85, 17.79, 7.85],
              [2.34, 7.85, 2.2, 7.85],
              [17.66, 12.25, 17.8, 12.25],
              [2.38, 12.25, 2.24, 12.25],
            ],
          ],
        ],
      ],
      [
        "image",
        "chart image",
        [
          [
            0,
            "stroke",
            [
              [2.79, 3.64, 2.79, 3.78],
              [2.79, 2.44, 2.79, 2.3],
              [10.01, 3.64, 10.01, 3.78],
              [10.01, 2.44, 10.01, 2.3],
              [16.94, 3.64, 16.94, 3.78],
              [16.94, 2.44, 16.94, 2.3],
              [17.29, 3.82, 17.15, 3.82],
              [18.49, 3.82, 18.63, 3.82],
              [17.29, 10.14, 17.15, 10.14],
              [18.49, 10.14, 18.63, 10.14],
              [17.29, 16.46, 17.15, 16.46],
              [18.49, 16.46, 18.63, 16.46],
              [17.2, 16.6, 17.2, 16.46],
              [17.2, 17.8, 17.2, 17.94],
              [9.98, 16.6, 9.98, 16.46],
              [9.98, 17.8, 9.98, 17.94],
              [3.05, 16.6, 3.05, 16.46],
              [3.05, 17.8, 3.05, 17.94],
              [2.7, 16.42, 2.84, 16.42],
              [1.5, 16.42, 1.36, 16.42],
              [2.7, 10.1, 2.84, 10.1],
              [1.5, 10.1, 1.36, 10.1],
              [2.7, 3.78, 2.84, 3.78],
              [1.5, 3.78, 1.36, 3.78],
              [1.81, 2.75, 1.67, 2.61],
              [2.58, 3.52, 2.79, 3.73],
              [18.18, 2.75, 18.32, 2.61],
              [17.41, 3.52, 17.2, 3.73],
              [18.18, 17.49, 18.32, 17.63],
              [17.41, 16.72, 17.2, 16.51],
              [1.81, 17.49, 1.67, 17.63],
              [2.58, 16.72, 2.79, 16.51],
            ],
          ],
          [
            1,
            "stroke",
            [
              [10.37, 7.2, 10.51, 7.2],
              [9.03, 7.2, 8.89, 7.2],
              [8, 4.83, 8, 4.69],
              [8, 6.17, 8, 6.31],
            ],
          ],
          [
            2,
            "stroke",
            [
              [2.71, 13.74, 2.79, 13.86],
              [1.99, 12.68, 1.91, 12.56],
              [4.22, 12.72, 4.3, 12.84],
              [3.5, 11.66, 3.42, 11.54],
              [5.48, 11.87, 5.56, 11.99],
              [4.76, 10.8, 4.68, 10.69],
              [5.7, 12.02, 5.59, 12.11],
              [6.71, 11.22, 6.82, 11.13],
              [6.46, 12.97, 6.35, 13.06],
              [7.47, 12.17, 7.58, 12.08],
              [7.21, 13.92, 7.1, 14.01],
              [8.22, 13.12, 8.33, 13.03],
              [9.57, 13.92, 9.68, 14.01],
              [8.62, 13.05, 8.51, 12.96],
              [11, 12.34, 11.1, 12.43],
              [10.04, 11.47, 9.94, 11.38],
              [12.42, 10.76, 12.53, 10.85],
              [11.47, 9.9, 11.36, 9.8],
              [12.79, 10.59, 12.73, 10.71],
              [13.41, 9.46, 13.48, 9.33],
              [15.19, 11.9, 15.12, 12.02],
              [15.81, 10.76, 15.88, 10.64],
              [17.32, 13.06, 17.26, 13.18],
              [17.94, 11.93, 18.01, 11.81],
              [17.84, 12.61, 17.96, 12.67],
              [2.16, 13.34, 2.04, 13.42],
            ],
          ],
        ],
      ],
      [
        "message bubble",
        "private message",
        [
          [
            0,
            "stroke",
            [
              [18.18, 9.56, 18.38, 9.56],
              [16.9, 9.61, 16.7, 9.62],
              [18.03, 8.27, 18.23, 8.23],
              [16.78, 8.52, 16.58, 8.56],
              [17.68, 7.02, 17.87, 6.95],
              [16.48, 7.46, 16.29, 7.53],
              [17.09, 5.86, 17.36, 5.72],
              [16.06, 6.44, 15.8, 6.58],
              [16.38, 4.79, 16.61, 4.6],
              [15.45, 5.51, 15.21, 5.7],
              [15.54, 3.8, 15.67, 3.65],
              [14.66, 4.73, 14.53, 4.88],
              [14.52, 2.99, 14.63, 2.82],
              [13.8, 4.05, 13.69, 4.22],
              [13.39, 2.35, 13.47, 2.17],
              [12.84, 3.51, 12.76, 3.69],
              [12.17, 1.89, 12.22, 1.7],
              [11.81, 3.12, 11.76, 3.31],
              [10.89, 1.63, 10.92, 1.43],
              [10.74, 2.9, 10.71, 3.1],
              [9.59, 1.62, 9.58, 1.32],
              [9.63, 2.8, 9.64, 3.1],
              [8.31, 1.77, 8.25, 1.47],
              [8.53, 2.93, 8.59, 3.22],
              [7.06, 2.11, 6.96, 1.83],
              [7.46, 3.22, 7.56, 3.5],
              [5.86, 2.6, 5.76, 2.42],
              [6.48, 3.72, 6.57, 3.9],
              [4.77, 3.31, 4.65, 3.16],
              [5.56, 4.33, 5.68, 4.48],
              [3.81, 4.19, 3.66, 4.05],
              [4.74, 5.07, 4.89, 5.2],
              [2.99, 5.2, 2.83, 5.09],
              [4.05, 5.93, 4.22, 6.04],
              [2.35, 6.33, 2.17, 6.25],
              [3.5, 6.88, 3.68, 6.97],
              [1.93, 7.56, 1.64, 7.48],
              [3.06, 7.89, 3.35, 7.98],
              [1.67, 8.83, 1.37, 8.79],
              [2.84, 8.98, 3.14, 9.02],
              [1.55, 10.12, 1.35, 10.13],
              [2.83, 10.09, 3.03, 10.08],
              [1.69, 11.41, 1.49, 11.45],
              [2.95, 11.18, 3.14, 11.14],
              [2.03, 12.67, 1.84, 12.74],
              [3.23, 12.24, 3.42, 12.18],
              [2.56, 13.86, 2.38, 13.96],
              [3.68, 13.25, 3.86, 13.15],
              [3.27, 14.95, 3.11, 15.07],
              [4.28, 14.17, 4.44, 14.05],
              [4.17, 15.88, 3.96, 16.1],
              [4.98, 15.03, 5.19, 14.81],
              [5.17, 16.7, 5, 16.94],
              [5.84, 15.73, 6.01, 15.48],
              [6.29, 17.35, 6.16, 17.62],
              [6.8, 16.28, 6.93, 16.01],
              [7.48, 17.86, 7.43, 18.05],
              [7.85, 16.64, 7.91, 16.44],
              [8.76, 18.14, 8.73, 18.33],
              [8.93, 16.87, 8.95, 16.67],
              [10.04, 18.24, 10.04, 18.38],
              [10.04, 16.9, 10.04, 16.76],
              [13.35, 18.24, 13.35, 18.38],
              [13.35, 16.9, 13.35, 16.76],
              [16.65, 18.24, 16.65, 18.38],
              [16.65, 16.9, 16.65, 16.76],
              [18.22, 16.8, 18.36, 16.8],
              [16.88, 16.8, 16.74, 16.8],
              [18.22, 13.5, 18.36, 13.5],
              [16.88, 13.5, 16.74, 13.5],
              [18.22, 10.19, 18.36, 10.19],
              [16.88, 10.19, 16.74, 10.19],
            ],
          ],
        ],
      ],
      [
        "closed eye",
        "hidden file",
        [
          [
            0,
            "stroke",
            [
              [2.37, 9.45, 2.22, 9.58],
              [3.5, 8.47, 3.65, 8.34],
              [3.21, 10.37, 3.07, 10.51],
              [4.28, 9.32, 4.43, 9.18],
              [4.12, 11.24, 3.99, 11.39],
              [5.11, 10.11, 5.25, 9.96],
              [5.12, 12.03, 5, 12.19],
              [6, 10.82, 6.11, 10.66],
              [6.2, 12.73, 6.1, 12.9],
              [6.93, 11.42, 7.03, 11.25],
              [7.38, 13.29, 7.31, 13.48],
              [7.92, 11.89, 7.99, 11.7],
              [8.66, 13.66, 8.62, 13.86],
              [8.95, 12.19, 8.99, 11.99],
              [10, 13.79, 10, 13.99],
              [10, 12.29, 10, 12.09],
              [11.34, 13.66, 11.38, 13.86],
              [11.05, 12.19, 11.01, 11.99],
              [12.62, 13.29, 12.69, 13.48],
              [12.08, 11.89, 12.01, 11.7],
              [13.8, 12.73, 13.9, 12.9],
              [13.07, 11.42, 12.97, 11.25],
              [14.88, 12.03, 15, 12.19],
              [14, 10.82, 13.89, 10.66],
              [15.88, 11.24, 16.01, 11.39],
              [14.89, 10.11, 14.75, 9.96],
              [16.79, 10.37, 16.93, 10.51],
              [15.72, 9.32, 15.57, 9.18],
              [17.63, 9.45, 17.78, 9.58],
              [16.5, 8.47, 16.35, 8.34],
              [17.74, 8.16, 17.87, 8],
              [2.26, 8.16, 2.13, 8],
            ],
          ],
          [
            1,
            "stroke",
            [
              [9.31, 14.21, 9.17, 14.21],
              [10.69, 14.21, 10.83, 14.21],
              [9.31, 14.51, 9.17, 14.51],
              [10.69, 14.51, 10.83, 14.51],
              [9.31, 14.81, 9.17, 14.81],
              [10.69, 14.81, 10.83, 14.81],
              [5.96, 13.44, 5.82, 13.4],
              [7.29, 13.81, 7.42, 13.85],
              [5.88, 13.73, 5.74, 13.69],
              [7.21, 14.1, 7.34, 14.14],
              [12.72, 13.83, 12.58, 13.87],
              [14.05, 13.46, 14.18, 13.42],
              [12.8, 14.12, 12.66, 14.16],
              [14.13, 13.75, 14.26, 13.71],
              [3.52, 11.36, 3.4, 11.27],
              [4.64, 12.17, 4.75, 12.25],
              [3.16, 11.84, 3.05, 11.76],
              [4.28, 12.65, 4.4, 12.74],
              [2.99, 12.09, 2.87, 12.01],
              [4.11, 12.9, 4.22, 12.98],
              [15.42, 12.25, 15.31, 12.33],
              [16.54, 11.44, 16.66, 11.36],
              [15.78, 12.74, 15.66, 12.82],
              [16.9, 11.93, 17.01, 11.85],
              [15.95, 12.98, 15.84, 13.06],
              [17.07, 12.17, 17.19, 12.09],
              [10, 15.97, 10, 16.17],
              [10, 13.25, 10, 13.05],
              [6.23, 15.02, 6.18, 15.22],
              [6.9, 12.64, 6.95, 12.45],
              [13.77, 15.04, 13.83, 15.23],
              [13.11, 12.66, 13.05, 12.47],
              [2.94, 13.34, 2.82, 13.5],
              [4.68, 10.93, 4.8, 10.77],
              [17.08, 13.35, 17.19, 13.52],
              [15.32, 10.93, 15.2, 10.77],
            ],
          ],
          [
            1,
            "stroke",
            [
              [10.69, 14.6, 10.83, 14.6],
              [9.31, 14.6, 9.17, 14.6],
            ],
          ],
        ],
      ],
      [
        "padlock",
        "private canvas",
        [
          [
            0,
            "stroke",
            [
              [5.05, 8.9, 5.05, 9.04],
              [5.05, 7.57, 5.05, 7.43],
              [10.15, 8.9, 10.15, 9.04],
              [10.15, 7.57, 10.15, 7.43],
              [14.95, 8.9, 14.95, 9.04],
              [14.95, 7.57, 14.95, 7.43],
              [15.57, 9.63, 15.43, 9.63],
              [16.9, 9.63, 17.04, 9.63],
              [15.57, 12.93, 15.43, 12.93],
              [16.9, 12.93, 17.04, 12.93],
              [15.57, 15.93, 15.43, 15.93],
              [16.9, 15.93, 17.04, 15.93],
              [14.95, 16.65, 14.95, 16.51],
              [14.95, 17.98, 14.95, 18.12],
              [9.85, 16.65, 9.85, 16.51],
              [9.85, 17.98, 9.85, 18.12],
              [5.05, 16.65, 5.05, 16.51],
              [5.05, 17.98, 5.05, 18.12],
              [4.42, 15.93, 4.56, 15.93],
              [3.09, 15.93, 2.95, 15.93],
              [4.42, 12.63, 4.56, 12.63],
              [3.09, 12.63, 2.95, 12.63],
              [4.42, 9.63, 4.56, 9.63],
              [3.09, 9.63, 2.95, 9.63],
              [4.5, 8.98, 4.64, 9.12],
              [3.64, 8.12, 3.42, 7.9],
              [15.5, 8.98, 15.36, 9.12],
              [16.36, 8.12, 16.58, 7.9],
              [15.5, 16.58, 15.36, 16.44],
              [16.36, 17.44, 16.58, 17.66],
              [4.5, 16.58, 4.64, 16.44],
              [3.64, 17.44, 3.42, 17.66],
            ],
          ],
          [
            1,
            "stroke",
            [
              [6.95, 7.94, 7.09, 7.94],
              [5.62, 7.94, 5.48, 7.94],
              [6.95, 7.03, 7.09, 7.03],
              [5.62, 7.03, 5.48, 7.03],
              [6.95, 6.42, 7.09, 6.42],
              [5.62, 6.42, 5.48, 6.42],
              [7, 5.35, 7.2, 5.4],
              [5.76, 5.07, 5.57, 5.03],
              [8.88, 3.11, 8.98, 3.39],
              [8.46, 2.02, 8.35, 1.74],
              [9.87, 2.96, 9.88, 3.16],
              [9.82, 1.69, 9.81, 1.49],
              [10.87, 3.08, 10.81, 3.27],
              [11.23, 1.86, 11.28, 1.67],
              [12.9, 4.86, 12.62, 4.97],
              [13.98, 4.42, 14.26, 4.3],
              [13.07, 5.85, 12.87, 5.86],
              [14.34, 5.78, 14.54, 5.76],
              [13.05, 6.42, 12.91, 6.42],
              [14.38, 6.42, 14.52, 6.42],
              [13.05, 7.33, 12.91, 7.33],
              [14.38, 7.33, 14.52, 7.33],
              [13.05, 7.94, 12.91, 7.94],
              [14.38, 7.94, 14.52, 7.94],
              [13.71, 8.17, 13.71, 8.31],
              [6.29, 8.17, 6.29, 8.31],
            ],
          ],
        ],
      ],
      [
        "channel hash",
        "private channel hash",
        [
          [
            0,
            "stroke",
            [
              [8.34, 2.19, 8.2, 2.17],
              [9.64, 2.4, 9.78, 2.43],
              [7.06, 9.9, 6.92, 9.87],
              [8.36, 10.11, 8.5, 10.14],
              [5.78, 17.61, 5.64, 17.58],
              [7.08, 17.82, 7.22, 17.84],
              [13.12, 2.19, 12.98, 2.17],
              [14.42, 2.4, 14.56, 2.43],
              [11.84, 9.9, 11.7, 9.87],
              [13.14, 10.11, 13.28, 10.14],
              [10.56, 17.61, 10.42, 17.58],
              [11.86, 17.82, 12, 17.84],
              [6.4, 17.91, 6.37, 18.05],
              [9.03, 2.07, 9.05, 1.93],
              [11.17, 17.94, 11.15, 18.08],
              [13.81, 2.09, 13.83, 1.95],
            ],
          ],
          [
            1,
            "stroke",
            [
              [3.57, 7.35, 3.57, 7.49],
              [3.57, 6.04, 3.57, 5.9],
              [10.5, 7.35, 10.5, 7.49],
              [10.5, 6.04, 10.5, 5.9],
              [17.43, 7.35, 17.43, 7.49],
              [17.43, 6.04, 17.43, 5.9],
              [2.7, 14.38, 2.7, 14.52],
              [2.7, 13.07, 2.7, 12.93],
              [9.63, 14.38, 9.63, 14.52],
              [9.63, 13.07, 9.63, 12.93],
              [16.56, 14.38, 16.56, 14.52],
              [16.56, 13.07, 16.56, 12.93],
              [17.8, 6.7, 17.94, 6.7],
              [3.34, 6.7, 3.2, 6.7],
              [16.79, 13.72, 16.93, 13.72],
              [2.36, 13.72, 2.22, 13.72],
            ],
          ],
        ],
      ],
    ];
    for (const [drawing, spot, edges] of EDGES) {
      it(`puts the ${drawing}'s edges where they were tuned`, async () => {
        const svg = await svgOf(spot);
        for (const [index, part, pairs] of edges) {
          const hits = await svg.evaluate(
            (el, [shapes, index, part, pairs]) => {
              const root = el as SVGSVGElement;
              const shape = root.querySelectorAll<SVGGeometryElement>(shapes)[index]!;
              // From the icon's box into the shape's own units, through any turn or flip.
              const toShape = root
                .getScreenCTM()!
                .inverse()
                .multiply(shape.getScreenCTM()!)
                .inverse();
              const hit = (x: number, y: number) => {
                const p = new DOMPoint(x, y).matrixTransform(toShape);
                return part === "fill" ? shape.isPointInFill(p) : shape.isPointInStroke(p);
              };
              return pairs.map(([ix, iy, ox, oy]) => [hit(ix!, iy!), hit(ox!, oy!)]);
            },
            [SHAPES, index, part, pairs] as const,
          );
          expect(hits).toEqual(pairs.map(() => [true, false]));
        }
      });
    }
  });

  describe("links", () => {
    it("shows the shared focus ring and no underline for keyboard focus", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "section",
            text: { type: "mrkdwn", text: "Read <https://example.com|the docs>" },
          },
        ],
      });
      await tabTo(page, ".sbk-link");
      const s = await style(page, ".sbk-link");
      expect(s.outlineStyle).toBe("none");
      expect(s.boxShadow.startsWith(`${BLUE} 0px 0px 0px 1px`)).toBe(true);
      expect(s.textDecorationLine).toBe("none");
    });

    // extra/fidelity/rich-text-citation/default: Slack's citation chip darkens on a blue tint,
    // brighter text in the dark theme.
    for (const [theme, text] of [
      ["light", "rgb(11, 76, 140)"],
      ["dark", "rgb(64, 179, 228)"],
    ] as const) {
      it(`tints a citation under the pointer in the ${theme} theme`, async () => {
        const page = await harness.open({
          ...(await fixture("extra/fidelity/rich-text-citation/default")),
          theme,
        });
        await page.hover(".sbk-rich-text__citation");
        await settle(page);
        const s = await style(page, ".sbk-rich-text__citation");
        expect([s.color, s.backgroundColor]).toEqual([text, "rgba(29, 155, 209, 0.2)"]);
      });

      // extra/fidelity/rich-text-canvas/default@hover-entity-1, rich-text-list-record the same,
      // rich-text-work-object-mention@hover-link-1: an entity pill takes the citation's colors.
      for (const name of ["canvas", "list-record", "work-object-mention"]) {
        it(`tints a ${name} pill under the pointer in the ${theme} theme`, async () => {
          const page = await harness.open({
            ...(await fixture(`extra/fidelity/rich-text-${name}/default`)),
            theme,
          });
          await page.hover(".sbk-rich-text__slug");
          await settle(page);
          const s = await style(page, ".sbk-rich-text__slug");
          expect([s.color, s.backgroundColor]).toEqual([text, "rgba(29, 155, 209, 0.2)"]);
        });
      }
    }

    // extra/fidelity/rich-text-message-mention/default@hover-entity-1: a pill the viewer can't
    // open keeps its gray under the pointer.
    it("leaves a grayed pill as it is under the pointer", async () => {
      const page = await harness.open(
        await fixture("extra/fidelity/rich-text-message-mention/default"),
      );
      const pill = ".sbk-rich-text__slug--disabled";
      const rest = await style(page, pill);
      expect([rest.color, rest.backgroundColor]).toEqual([
        "rgb(29, 28, 29)",
        "rgba(29, 28, 29, 0.06)",
      ]);
      await page.hover(pill);
      await settle(page);
      const hovered = await style(page, pill);
      expect([hovered.color, hovered.backgroundColor]).toEqual([rest.color, rest.backgroundColor]);
    });
  });

  describe("videos", () => {
    // catalog/container/media-preview@focus-video-1: Slack rings the thumbnail's overlay button,
    // a box the thumbnail's size rounded 8px, inside an overlay that clips it. Only the ring's
    // corners, between the rounding and the box's square edge, show.
    it("rings a thumbnail reached with the keyboard inside its box, rounded 8px", async () => {
      const page = await harness.open(await fixture("catalog/container/media-preview"));
      await tabTo(page, ".sbk-video__frame");
      await settle(page);
      const frame = await style(page, ".sbk-video__frame");
      const ring = await page
        .locator(".sbk-video__frame")
        .first()
        .evaluate((el) => {
          const s = getComputedStyle(el, "::after");
          const box = el.getBoundingClientRect();
          return {
            boxShadow: s.boxShadow,
            radius: s.borderTopLeftRadius,
            size: [s.width, s.height],
            frame: [`${box.width}px`, `${box.height}px`],
            clip: getComputedStyle(el).overflow,
          };
        });
      expect({
        outline: frame.outlineStyle,
        shadow: frame.boxShadow,
        ring: ring.boxShadow.startsWith(`${BLUE} 0px 0px 0px 1px`),
        radius: ring.radius,
        size: ring.size,
        clip: ring.clip,
      }).toEqual({
        outline: "none",
        shadow: "none",
        ring: true,
        radius: "8px",
        size: ring.frame,
        clip: "hidden",
      });
    });
  });

  // Since 18 December 2026 Slack draws the caret after an image's or a video's title as a
  // `c-icon_button--size_xsmall`: a 24px square, its 14px glyph centered, in the icon buttons'
  // secondary gray. It's taller than the line it sits on, so an image's title row grows from
  // 22.5px to 24.5px (catalog/image/title, catalog/container/media-preview).
  describe("image and video carets", () => {
    const caret = (page: Page, button: string) =>
      page
        .locator(button)
        .first()
        .evaluate((el) => {
          const box = el.getBoundingClientRect();
          const glyph = el.querySelector("svg")!.getBoundingClientRect();
          return {
            button: [box.width, box.height],
            glyph: [glyph.width, glyph.height],
            centered: [glyph.left - box.left, glyph.top - box.top],
            radius: getComputedStyle(el).borderTopLeftRadius,
            color: getComputedStyle(el).color,
          };
        });
    const SLACK = { button: [24, 24], glyph: [14, 14], centered: [5, 5], radius: "8px" };

    for (const [theme, color] of [
      ["light", "rgb(69, 68, 71)"],
      ["dark", "rgb(185, 186, 189)"],
    ] as const) {
      it(`draws an image's caret as a 24px icon button in the ${theme} theme`, async () => {
        const page = await harness.open({ ...(await fixture("catalog/image/title")), theme });
        expect(await caret(page, ".sbk-image__toggle")).toEqual({ ...SLACK, color });
      });

      it(`draws a video's caret as a 24px icon button in the ${theme} theme`, async () => {
        const page = await harness.open({
          ...(await fixture("catalog/container/media-preview")),
          theme,
        });
        expect(await caret(page, ".sbk-video__expand")).toEqual({ ...SLACK, color });
      });
    }

    // Where the 24px button lands on the caption's baseline depends on the engine's font metrics:
    // Chromium, which the references are measured in, lays the row out at Slack's 24.5px, while
    // Firefox and WebKit land a quarter pixel either side on Linux (24.75px and 24.25px).
    it("makes an image's title row about 2px taller, as Slack's caret button does", async () => {
      const page = await harness.open(await fixture("catalog/image/title"));
      const row = await page.locator(".sbk-image__title").first().boundingBox();
      if (engine === "chromium") expect(row!.height).toBe(24.5);
      else expect(Math.abs(row!.height - 24.5)).toBeLessThanOrEqual(0.25);
    });
  });

  // Video and image icons: triangles of our own, tuned against Slack's pixels, each filled and
  // stroked in its text color so the stroke's round joins round its corners. These read one
  // where it shows on the page.
  type TriangleEdges = [number, "fill" | "stroke", number[][]][];
  /** A triangle's corners in its 20-unit box (without the stroke), stroke width and page size. */
  const drawnTriangle = (svg: Locator) =>
    svg.evaluate((el) => {
      const path = el.querySelector("path")!;
      const b = path.getBBox();
      const box = el.getBoundingClientRect();
      return {
        box: [b.x, b.y, b.x + b.width, b.y + b.height],
        stroke: getComputedStyle(path).strokeWidth,
        size: [box.width, box.height],
        shapes: el.querySelectorAll("path, circle, rect, polygon").length,
      };
    });
  const expectDrawn = async (
    svg: Locator,
    expected: { box: number[]; stroke: string; size: number[] },
  ) => {
    const drawn = await drawnTriangle(svg);
    drawn.box.forEach((v, i) => expect(Math.abs(v - expected.box[i]!)).toBeLessThan(0.02));
    expect({ stroke: drawn.stroke, size: drawn.size, shapes: drawn.shapes }).toEqual({
      stroke: expected.stroke,
      size: expected.size,
      shapes: 1,
    });
  };
  // The edges the corners can't see. Each pair of points sits just inside and just outside one
  // tuned edge, in the icon's own units: the fill's edges 0.07 inside and outside each side, and
  // the stroke's 0.07 from either side of each side and 0.15 from each round join, whose
  // hit-testing engines approximate. Pairs are [x, y inside, x, y outside].
  const expectEdges = async (svg: Locator, edges: TriangleEdges) => {
    for (const [index, part, pairs] of edges) {
      const hits = await svg.evaluate(
        (el, [index, part, pairs]) => {
          const shape = el.querySelectorAll<SVGGeometryElement>("path")[index]!;
          return pairs.map(([ix, iy, ox, oy]) => {
            const hit = (x: number, y: number) =>
              part === "fill"
                ? shape.isPointInFill(new DOMPoint(x, y))
                : shape.isPointInStroke(new DOMPoint(x, y));
            return [hit(ix!, iy!), hit(ox!, oy!)];
          });
        },
        [index, part, pairs] as const,
      );
      expect({ part, hits }).toEqual({ part, hits: pairs.map(() => [true, false]) });
    }
  };
  // Geometry can't see paint. The triangle fills and strokes in the icon's text color at full
  // opacity, with round joins, and every element from it up to the svg is opaque and visible.
  const expectPaint = async (svg: Locator, color: string) => {
    const paint = await svg.evaluate((el) => {
      const path = el.querySelector("path")!;
      const style = getComputedStyle(path);
      let opacity = 1;
      for (let e: Element | null = path; e && e !== el.parentElement; e = e.parentElement) {
        opacity *= Number(getComputedStyle(e).opacity);
      }
      return {
        color: getComputedStyle(el).color,
        fill: [style.fill, Number(style.fillOpacity)],
        stroke: [style.stroke, Number(style.strokeOpacity)],
        join: style.strokeLinejoin,
        visibility: style.visibility,
        opacity,
      };
    });
    expect(paint).toEqual({
      color,
      fill: [color, 1],
      stroke: [color, 1],
      join: "round",
      visibility: "visible",
      opacity: 1,
    });
  };
  // The expand caret after a video's or an image's title is one drawing (MediaCaret), pointing
  // down, at 14px in the icon buttons' gray.
  const MEDIA_CARET_DOWN = {
    drawn: { box: [6.4, 8.13, 13.6, 12.18], stroke: "1.78px", size: [14, 14] },
    edges: [
      [
        0,
        "fill",
        [
          [10.0, 8.2, 10.0, 8.06],
          [11.75, 10.11, 11.85, 10.2],
          [8.25, 10.11, 8.15, 10.2],
        ],
      ],
      [
        0,
        "stroke",
        [
          [10.0, 8.95, 10.0, 9.09],
          [10.0, 7.31, 10.0, 7.17],
          [11.19, 9.61, 11.08, 9.52],
          [12.41, 10.7, 12.52, 10.79],
          [8.81, 9.61, 8.92, 9.52],
          [7.59, 10.7, 7.48, 10.79],
          [5.72, 7.83, 5.45, 7.7],
          [14.28, 7.83, 14.55, 7.7],
          [10.0, 12.92, 10.0, 13.22],
        ],
      ],
    ] as TriangleEdges,
    color: "rgb(69, 68, 71)",
  };

  describe("video icon drawings", () => {
    // The play pill's triangle and the title's expand caret, where they show in a reference
    // fixture.
    const SPOTS: Record<string, string> = {
      play: ".sbk-video__play svg",
      caret: ".sbk-video__expand svg",
    };
    const svgOf = async (name: string) => {
      const page = await harness.open(await fixture("catalog/container/media-preview"));
      return page.locator(SPOTS[name]!).first();
    };

    const DRAWN: [string, { box: number[]; stroke: string; size: number[] }][] = [
      ["play", { box: [4.14, 3.03, 16.49, 16.97], stroke: "3.29px", size: [20, 20] }],
      ["caret", MEDIA_CARET_DOWN.drawn],
    ];
    for (const [name, expected] of DRAWN) {
      it(`draws the ${name} icon at its tuned size`, async () => {
        await expectDrawn(await svgOf(name), expected);
      });
    }

    const PROBES: Record<string, TriangleEdges> = {
      play: [
        [
          0,
          "fill",
          [
            [10.28, 6.58, 10.35, 6.45],
            [10.28, 13.42, 10.35, 13.55],
            [4.21, 10.0, 4.07, 10.0],
          ],
        ],
        [
          0,
          "stroke",
          [
            [9.54, 7.89, 9.47, 8.01],
            [11.09, 5.14, 11.16, 5.02],
            [9.54, 12.11, 9.47, 11.99],
            [11.09, 14.86, 11.16, 14.98],
            [5.71, 10.0, 5.85, 10.0],
            [2.56, 10.0, 2.42, 10.0],
            [3.39, 1.74, 3.23, 1.48],
            [17.98, 10.0, 18.28, 10.0],
            [3.39, 18.26, 3.23, 18.52],
          ],
        ],
      ],
      caret: MEDIA_CARET_DOWN.edges,
    };
    for (const [name, edges] of Object.entries(PROBES)) {
      it(`puts the ${name} icon's edges where they were tuned`, async () => {
        await expectEdges(await svgOf(name), edges);
      });
    }

    // White on the play pill, the icon buttons' gray for the caret.
    for (const [name, color] of [
      ["play", "rgb(255, 255, 255)"],
      ["caret", MEDIA_CARET_DOWN.color],
    ] as const) {
      it(`paints the ${name} icon opaque, in its text color`, async () => {
        await expectPaint(await svgOf(name), color);
      });
    }
  });

  describe("image caret drawings", () => {
    // The caret after catalog/image/title's caption: pointing down while the image shows, and
    // right once the caret is pressed and the image hidden (catalog/image/title@hidden). The down
    // caret is the video title's; the right one is it turned a quarter.
    const svgOf = async (name: string) => {
      const page = await harness.open(await fixture("catalog/image/title"));
      if (name === "right") {
        await page.locator(".sbk-image__toggle").first().click();
        // Off the button, so it shows its resting gray rather than its hover color.
        await page.mouse.move(0, 0);
        await settle(page);
      }
      return page.locator(".sbk-image__caret").first();
    };

    const DRAWN: [string, { box: number[]; stroke: string; size: number[] }][] = [
      ["down", MEDIA_CARET_DOWN.drawn],
      ["right", { ...MEDIA_CARET_DOWN.drawn, box: [8.13, 6.4, 12.18, 13.6] }],
    ];
    for (const [name, expected] of DRAWN) {
      it(`draws the ${name} caret at its tuned size`, async () => {
        await expectDrawn(await svgOf(name), expected);
      });
    }

    const PROBES: Record<string, TriangleEdges> = {
      down: MEDIA_CARET_DOWN.edges,
      right: [
        [
          0,
          "fill",
          [
            [10.11, 8.25, 10.2, 8.15],
            [10.11, 11.75, 10.2, 11.85],
            [8.2, 10.0, 8.06, 10.0],
          ],
        ],
        [
          0,
          "stroke",
          [
            [9.61, 8.81, 9.52, 8.92],
            [10.7, 7.59, 10.79, 7.48],
            [9.61, 11.19, 9.52, 11.08],
            [10.7, 12.41, 10.79, 12.52],
            [8.95, 10.0, 9.09, 10.0],
            [7.31, 10.0, 7.17, 10.0],
            [7.83, 5.72, 7.7, 5.45],
            [12.92, 10.0, 13.22, 10.0],
            [7.83, 14.28, 7.7, 14.55],
          ],
        ],
      ],
    };
    for (const [name, edges] of Object.entries(PROBES)) {
      it(`puts the ${name} caret's edges where they were tuned`, async () => {
        await expectEdges(await svgOf(name), edges);
      });
    }

    for (const [name] of DRAWN) {
      it(`paints the ${name} caret opaque, in the icon buttons' gray`, async () => {
        await expectPaint(await svgOf(name), MEDIA_CARET_DOWN.color);
      });
    }
  });

  // Rings drawn with box-shadow vanish in forced-colours mode (Windows High Contrast), which drops
  // shadows, so there the focused control draws an outline in the system colour instead. Everywhere
  // else it keeps Slack's `outline: none`.
  describe("focus in forced-colours mode", () => {
    for (const [what, selector, mount] of [
      [
        "a link",
        ".sbk-link",
        {
          blocks: [
            {
              type: "section",
              text: { type: "mrkdwn", text: "Read <https://example.com|the docs>" },
            },
          ],
        },
      ],
      [
        "a select",
        ".sbk-select__control",
        {
          blocks: [
            {
              type: "actions",
              elements: [{ type: "static_select", action_id: "s", options: [option("Alpha")] }],
            },
          ],
        },
      ],
    ] satisfies [string, string, Mount][]) {
      it(`draws no outline on ${what} normally, as Slack, and a solid one in forced colours`, async () => {
        const page = await harness.open(mount);
        // A select's control or the field inside it takes focus; the control draws the ring.
        await tabTo(page, `${selector}, ${selector} *`);
        expect((await style(page, selector)).outlineStyle).toBe("none");
        await page.emulateMedia({ forcedColors: "active" });
        // Not every engine can emulate forced colours; where it can't, the media query never applies.
        if (!(await page.evaluate(() => matchMedia("(forced-colors: active)").matches))) return;
        const s = await style(page, selector);
        expect([s.outlineStyle, s.outlineWidth]).toEqual(["solid", "2px"]);
      });
    }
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

  describe("select and time picker triggers", () => {
    const triggers: Mount = {
      blocks: [
        {
          type: "actions",
          elements: [
            {
              type: "static_select",
              action_id: "s",
              placeholder: plain("Pick one"),
              options: [option("Alpha"), option("Bravo")],
            },
            { type: "timepicker", action_id: "t", placeholder: plain("Pick a time") },
          ],
        },
      ],
    };

    for (const [name, control, chevron, menu] of [
      ["select", ".sbk-select__control", ".sbk-select__chevron", ".sbk-select__menu"],
      [
        "time picker",
        ".sbk-timepicker__control",
        ".sbk-timepicker__chevron",
        ".sbk-timepicker__menu",
      ],
    ] as const) {
      it(`${name}: fills grey while pressed`, async () => {
        const page = await harness.open(triggers);
        await page.hover(control);
        await page.mouse.down();
        await settle(page);
        const fill = (await style(page, control)).backgroundColor;
        await page.mouse.up();
        expect(fill).toBe(SURFACE_SEC);
      });

      // Every `c-select_input` in the references draws its chevron in the text color, with or without
      // the pointer over it (catalog/actions/all-selects, @dark).
      for (const [theme, color] of [
        ["light", TEXT],
        ["dark", "rgb(248, 248, 248)"],
      ] as const) {
        it(`${name}: draws the chevron in the text color in ${theme}`, async () => {
          const page = await harness.open({ ...triggers, theme });
          expect((await style(page, `${control} ${chevron}`)).color).toBe(color);
        });
      }

      it(`${name}: opens a grey menu`, async () => {
        const page = await harness.open(triggers);
        await page.click(control);
        await settle(page);
        expect((await style(page, menu)).backgroundColor).toBe(SURFACE_SEC);
      });

      // Slack's dark `base-sec` equals its `base-pry`, #1a1d21 (measured in Block Kit Builder).
      it(`${name}: opens a menu on the page colour in the dark theme`, async () => {
        const page = await harness.open({ ...triggers, theme: "dark" });
        await page.click(control);
        await settle(page);
        expect((await style(page, menu)).backgroundColor).toBe("rgb(26, 29, 33)");
      });
    }

    // Slack wraps a multi-select's placeholder across the field, and the field's padding edge clips
    // it, so the first line shows whole and ends on a word and the top of the second reaches into
    // the bottom padding. Its `placeholder__` sits 6px inside the border and 12px in from each side
    // (extra/fidelity/multi-static-select/long-content, multi-users-select/long-content).
    for (const type of ["multi_static_select", "multi_users_select"]) {
      it(`${type}: shows a long placeholder's first line whole, where Slack puts it`, async () => {
        const page = await harness.open({
          blocks: [
            {
              type: "input",
              label: plain("Colours"),
              element: {
                type,
                action_id: "m",
                placeholder: plain(
                  "This sentence is here to make the text long enough to wrap onto several lines at the desktop width, and further still on a phone",
                ),
                ...(type === "multi_static_select" ? { options: [option("Alpha")] } : {}),
              },
            },
          ],
        });
        const got = await page.locator(".sbk-select__placeholder").evaluate((el) => {
          const s = getComputedStyle(el);
          const line = parseFloat(s.lineHeight);
          const box = el.getBoundingClientRect();
          const control = el.closest(".sbk-select__control")!;
          const field = control.getBoundingClientRect();
          // The field clips at its padding edge, inside its 1px border.
          const clipBottom = field.bottom - 1;
          return {
            textOverflow: s.textOverflow,
            fieldClips: getComputedStyle(control).overflow,
            wholeLines: Math.floor((clipBottom - box.top) / line),
            secondLineCut: box.top + line < clipBottom && box.top + 2 * line > clipBottom,
            wraps: box.height > line,
            top: box.top - field.top,
            left: box.left - field.left,
            right: field.right - box.right,
          };
        });
        expect(got).toEqual({
          textOverflow: "clip",
          fieldClips: "hidden",
          wholeLines: 1,
          secondLineCut: true,
          wraps: true,
          top: 7,
          left: 13,
          right: 1,
        });
      });
    }
  });

  describe("multi-select section accessory", () => {
    // `catalog/section/multi-conversations-select@focus-field-1`, captured 14 December 2026: the
    // keyboard-focused button keeps its 4px corners under the ring, its border transparent (8px
    // until December 2026, as Slack's other buttons).
    it("keeps the focused button's 4px corners, as Slack's outline buttons now do", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "section",
            text: plain("Pick some"),
            accessory: {
              type: "multi_conversations_select",
              action_id: "m",
              placeholder: plain("Select conversations"),
            },
          },
        ],
      });
      const control = ".sbk-section__accessory .sbk-select__control";
      await tabTo(page, control);
      await settle(page);
      const focused = await page.$eval(control, (el) => {
        const s = getComputedStyle(el);
        return [s.borderTopLeftRadius, s.borderTopColor];
      });
      expect(focused).toEqual(["4px", "rgba(0, 0, 0, 0)"]);
    });

    // Captured in Block Kit Builder (`catalog/section/multi-static-select@dialog`): a 520 x 208
    // dialog with a 68px header, the field 14px below it (468 x 36, 8px corners), and a 76px
    // footer of 36px modal buttons.
    it("lays the selection dialog out at Slack's 520 x 208", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "section",
            text: plain("Pick some"),
            accessory: {
              type: "multi_static_select",
              action_id: "m",
              placeholder: plain("Select options"),
              options: [option("Alpha"), option("Bravo")],
            },
          },
        ],
      });
      await page.click(".sbk-section__accessory .sbk-select__control");
      await settle(page);
      const geometry = await page.evaluate(() => {
        const dialog = document.querySelector(".sbk-select-dialog")!.getBoundingClientRect();
        const rel = (selector: string) => {
          const r = document.querySelector(selector)!.getBoundingClientRect();
          return [r.x - dialog.x, r.y - dialog.y, r.width, r.height].map(Math.round);
        };
        const buttons = [...document.querySelectorAll(".sbk-select-dialog__footer button")].map(
          (b) => {
            const r = b.getBoundingClientRect();
            const c = getComputedStyle(b);
            // The label's width depends on the font, so check Slack's 80px minimum instead.
            return [c.minWidth, Math.round(r.height), c.fontSize, c.borderTopLeftRadius];
          },
        );
        return {
          dialog: [Math.round(dialog.width), Math.round(dialog.height)],
          header: rel(".sbk-select-dialog__header"),
          close: rel(".sbk-select-dialog__close"),
          field: rel(".sbk-select-dialog__field"),
          fieldRadius: getComputedStyle(document.querySelector(".sbk-select-dialog__field")!)
            .borderTopLeftRadius,
          buttons,
        };
      });
      expect(geometry).toEqual({
        dialog: [520, 208],
        header: [0, 0, 520, 68],
        close: [468, 16, 36, 36],
        field: [24, 82, 468, 36],
        fieldRadius: "8px",
        buttons: [
          ["80px", 36, "15px", "8px"],
          ["80px", 36, "15px", "8px"],
        ],
      });
    });

    // Captured in Block Kit Builder (`contexts/multi_static_select/accessory@open-hover-option-1`):
    // a click on the dialog's field opens its list on a grey first row with the Enter key 24px from
    // the row's right, and a click pick drops it (`accessory@open-pick-option-1`).
    it("opens the dialog's list on a grey first row with the Enter key at its end", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "section",
            text: plain("Pick some"),
            accessory: {
              type: "multi_static_select",
              action_id: "m",
              placeholder: plain("Select options"),
              options: [option("Alpha"), option("Bravo")],
            },
          },
        ],
      });
      await page.click(".sbk-section__accessory .sbk-select__control");
      await page.click(".sbk-select-dialog__input");
      await settle(page);
      const typed = ".sbk-select__menu [data-typed]";
      expect(await page.locator(typed).textContent()).toBe("AlphaEnter");
      const row = (await page.locator(typed).boundingBox())!;
      const key = (await page.locator(`${typed} .sbk-select__keycap`).boundingBox())!;
      expect(Math.round(row.x + row.width - (key.x + key.width))).toBe(24);
      await page.click('.sbk-select__menu [role="option"]:nth-child(2)');
      expect(await page.locator(".sbk-select__menu [data-typed]").count()).toBe(0);
    });

    // Captured in Block Kit Builder (`@dialog` references): users and conversations multi-selects
    // open the same selection dialog, titled with their placeholder.
    for (const [type, title] of [
      ["multi_users_select", "Select users"],
      ["multi_conversations_select", "Select conversations"],
    ] as const) {
      it(`opens ${type} as a section accessory in the selection dialog`, async () => {
        const page = await harness.open({
          blocks: [
            {
              type: "section",
              text: plain("Pick some"),
              accessory: { type, action_id: "m", placeholder: plain(title) },
            },
          ],
        });
        await page.click(".sbk-section__accessory .sbk-select__control");
        await settle(page);
        expect(await page.getByRole("dialog", { name: title }).count()).toBe(1);
        expect(await page.locator(".sbk-select__menu").count()).toBe(0);
      });
    }

    // catalog/section/multi-static-select@dialog(+dark): Slack's field is a `multiSelectInput` with
    // the select border of the theme, and its placeholder is its own element 6px below and 12px
    // in from the border's inner edge, in the tertiary text colour.
    for (const [theme, border, color] of [
      ["light", "rgb(124, 122, 127)", "rgb(94, 93, 96)"],
      ["dark", "rgb(121, 124, 129)", "rgb(154, 155, 158)"],
    ] as const) {
      it(`draws the dialog field's border and placeholder as Slack does in ${theme}`, async () => {
        const page = await harness.open({
          theme,
          blocks: [
            {
              type: "section",
              text: { type: "mrkdwn", text: "Pick some" },
              accessory: {
                type: "multi_static_select",
                action_id: "m",
                placeholder: plain("Select options"),
                options: [option("Alpha")],
              },
            },
          ],
        });
        await page.click(".sbk-section__accessory .sbk-select__control");
        await settle(page);
        const measured = await page.evaluate(() => {
          const field = document.querySelector(".sbk-select-dialog__field") as HTMLElement;
          const label = document.querySelector(".sbk-select-dialog__placeholder") as HTMLElement;
          if (!label) return null;
          const f = field.getBoundingClientRect();
          const l = label.getBoundingClientRect();
          return {
            border: getComputedStyle(field).borderTopColor,
            text: label.textContent,
            color: getComputedStyle(label).color,
            x: Math.round(l.left - f.left),
            y: Math.round(l.top - f.top),
          };
        });
        expect(measured).toEqual({ border, text: "Select options", color, x: 13, y: 7 });
      });
    }

    // contexts/multi_static_select/accessory@dialog-focus-tab-3(+dark): Slack's header keeps 6px
    // between a 438px title and the close button, whose icon is in the secondary color, and a
    // keyboard-focused Cancel shows the focus ring without its border.
    for (const [theme, icon] of [
      ["light", CONTENT_SEC],
      ["dark", "rgb(185, 186, 189)"],
    ] as const) {
      it(`draws the dialog's title, close icon and focused Cancel as Slack does in ${theme}`, async () => {
        const page = await harness.open({
          theme,
          blocks: [
            {
              type: "section",
              text: plain("Pick some"),
              accessory: {
                type: "multi_static_select",
                action_id: "m",
                placeholder: plain("Select options"),
                options: [option("Alpha")],
              },
            },
          ],
        });
        await page.click(".sbk-section__accessory .sbk-select__control");
        await settle(page);
        const title = (await page.locator(".sbk-select-dialog__title").boundingBox())!;
        const close = (await page.locator(".sbk-select-dialog__close").boundingBox())!;
        expect([Math.round(title.width), Math.round(close.x - title.x - title.width)]).toEqual([
          438, 6,
        ]);
        expect((await style(page, ".sbk-select-dialog__close")).color).toBe(icon);

        const cancel = ".sbk-select-dialog__footer button:first-child";
        const rest = await style(page, cancel);
        expect(rest.borderTopColor).not.toBe("rgba(0, 0, 0, 0)");
        await tabTo(page, cancel);
        await settle(page);
        const focused = await style(page, cancel);
        expect(focused.borderTopColor).toBe("rgba(0, 0, 0, 0)");
        expect(focused.boxShadow).not.toBe("none");
      });
    }

    // extra/fidelity/multi-conversations-select/long-content@dialog: a placeholder too long for one
    // line wraps inside Slack's 36px field, which hides its overflow, so only the first line shows
    // and the footer stays where it is.
    it("clips a long placeholder to the dialog field's single line", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "section",
            text: plain("Pick some"),
            accessory: {
              type: "multi_conversations_select",
              action_id: "m",
              placeholder: plain(
                "This sentence is here to make the text long enough to wrap onto several lines at the desktop width, and further still on a phone",
              ),
            },
          },
        ],
      });
      await page.click(".sbk-section__accessory .sbk-select__control");
      await settle(page);
      const measured = await page.evaluate(() => {
        const field = document.querySelector(".sbk-select-dialog__field") as HTMLElement;
        const label = document.querySelector(".sbk-select-dialog__placeholder") as HTMLElement;
        const dialog = document.querySelector(".sbk-select-dialog")!.getBoundingClientRect();
        return {
          overflow: getComputedStyle(field).overflow,
          fieldHeight: Math.round(field.getBoundingClientRect().height),
          wraps: label.getBoundingClientRect().height > 22,
          dialogHeight: Math.round(dialog.height),
        };
      });
      expect(measured).toEqual({
        overflow: "hidden",
        fieldHeight: 36,
        wraps: true,
        dialogHeight: 208,
      });
    });

    it("opens a 520px Select options dialog with its field at rest, and shows the count after Confirm", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "section",
            text: { type: "mrkdwn", text: "Pick some" },
            accessory: {
              type: "multi_static_select",
              action_id: "m",
              placeholder: plain("Select options"),
              options: [option("Alpha"), option("Bravo")],
            },
          },
        ],
      });
      await page.click(".sbk-section__accessory .sbk-select__control");
      await settle(page);
      expect((await page.locator(".sbk-select-dialog").boundingBox())?.width).toBe(520);
      // Slack focuses the dialog, and its field opens at rest: grey border, no focus ring
      // (catalog/section/multi-static-select@dialog). Tab reaches Close, then the field, in
      // Slack's order.
      expect(
        await page.evaluate(() => document.activeElement?.classList.contains("sbk-select-dialog")),
      ).toBe(true);
      expect(
        await page.locator(".sbk-select-dialog__field").evaluate((el) => {
          const s = getComputedStyle(el);
          return [s.borderTopColor, s.boxShadow];
        }),
      ).toEqual(["rgb(124, 122, 127)", "none"]);
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
        "Close",
      );
      await page.keyboard.press("Tab");
      expect(
        await page.evaluate(() =>
          document.activeElement?.classList.contains("sbk-select-dialog__input"),
        ),
      ).toBe(true);
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      // The list stays open over the footer while picking, as Slack's does; a press elsewhere in
      // the dialog closes it.
      await page.click(".sbk-select-dialog__title");
      await page.getByRole("button", { name: "Confirm" }).click();
      await settle(page);
      expect(await page.locator(".sbk-select-dialog").count()).toBe(0);
      expect(await page.locator(".sbk-section__accessory .sbk-select__control").textContent()).toBe(
        "1 selected",
      );
    });
  });

  describe("static select list", () => {
    const select: Mount = {
      blocks: [
        {
          type: "actions",
          elements: [
            {
              type: "static_select",
              action_id: "s",
              placeholder: plain("Pick one"),
              options: [option("Alpha"), option("Bravo"), option("Charlie")],
            },
          ],
        },
      ],
    };

    it("opens a 322px list that starts 12px left of the field", async () => {
      const page = await harness.open(select);
      await page.click(".sbk-select__control");
      await settle(page);
      const [field, menu] = await Promise.all(
        [".sbk-select__control", ".sbk-select__menu"].map((s) => page.locator(s).boundingBox()),
      );
      expect(menu?.width).toBe(322);
      expect(Math.round((menu?.x ?? 0) - (field?.x ?? 0))).toBe(-12);
    });

    // Measured in Block Kit Builder: Slack's menus cover the field's bottom 4px.
    it("opens over the field's bottom 4px", async () => {
      const page = await harness.open(select);
      await page.click(".sbk-select__control");
      await settle(page);
      const [field, menu] = await Promise.all(
        [".sbk-select__control", ".sbk-select__menu"].map((s) => page.locator(s).boundingBox()),
      );
      expect(Math.round(menu?.y ?? 0) - Math.round((field?.y ?? 0) + (field?.height ?? 0))).toBe(
        -4,
      );
    });

    it("highlights the first option on open and narrows the list to what's typed", async () => {
      const page = await harness.open(select);
      await page.click(".sbk-select__control");
      await settle(page);
      const active = () =>
        page.locator(".sbk-select__option[data-active] .sbk-select__option-text").allTextContents();
      expect(await active()).toEqual(["Alpha"]);
      // Slack matches the start of a word: "ch" finds Charlie, "ar" would find nothing.
      await page.keyboard.type("ch");
      await settle(page);
      expect(await page.locator(".sbk-select__option-text").allTextContents()).toEqual(["Charlie"]);
      expect(await active()).toEqual(["Charlie"]);
    });

    // extra/fidelity/static-select/many-items@scroll-field-1: Slack starts scrolling when the
    // ninth option is highlighted, keeping the list's 12px padding below it.
    it("keeps the list's padding in view as the arrow keys scroll it", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "actions",
            elements: [
              {
                type: "static_select",
                action_id: "s",
                placeholder: plain("Pick one"),
                options: Array.from({ length: 20 }, (_, i) => option(`Option ${i + 1}`)),
              },
            ],
          },
        ],
      });
      await page.click(".sbk-select__control");
      await settle(page);
      const scrollTops: number[] = [];
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press("ArrowDown");
        scrollTops.push(await page.locator(".sbk-select__menu").evaluate((el) => el.scrollTop));
      }
      expect(scrollTops).toEqual([0, 0, 0, 0, 0, 0, 0, 12, 40, 68, 96, 124]);
    });
  });

  // Measured in Block Kit Builder (light theme): the states Slack's option lists show as you type.
  describe("select list states", () => {
    const select: Mount = {
      blocks: [
        {
          type: "actions",
          elements: [
            {
              type: "static_select",
              action_id: "s",
              placeholder: plain("Pick one"),
              options: [option("Alpha"), option("Bravo"), option("Charlie")],
            },
          ],
        },
      ],
    };
    const grouped: Mount = {
      blocks: [
        {
          type: "actions",
          elements: [
            {
              type: "static_select",
              action_id: "g",
              placeholder: plain("Grouped"),
              option_groups: [
                { label: plain("Group one"), options: [option("Alpha"), option("Bravo")] },
                { label: plain("Group two"), options: [option("Charlie")] },
              ],
            },
          ],
        },
      ],
    };
    const multi: Mount = {
      blocks: [
        {
          type: "input",
          label: plain("Multi"),
          element: {
            type: "multi_static_select",
            action_id: "m",
            placeholder: plain("Pick some"),
            initial_options: [option("Alpha")],
            options: [option("Alpha"), option("Bravo"), option("Charlie")],
          },
        },
      ],
    };
    type Box = { x: number; y: number; width: number; height: number };
    const box = (page: Page, selector: string): Promise<Box> =>
      page
        .locator(selector)
        .first()
        .evaluate((el) => {
          const r = el.getBoundingClientRect();
          return { x: r.x, y: r.y, width: r.width, height: r.height };
        });
    const css = (page: Page, selector: string, props: string[]) =>
      page
        .locator(selector)
        .first()
        .evaluate(
          (el, ps) =>
            Object.fromEntries(ps.map((p) => [p, getComputedStyle(el).getPropertyValue(p)])),
          props,
        );
    const TYPED = ".sbk-select__option[data-active][data-typed]";

    // Captured in Block Kit Builder (`catalog/section/static-select@open`): as a section's
    // accessory the list opens over the field's bottom 4px even when the section's text wraps.
    it("opens a section accessory's list under the field, not under a wrapping section", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "section",
            text: plain(
              "A section whose text wraps over several lines, so the section is much taller than its select.",
            ),
            accessory: {
              type: "static_select",
              action_id: "s",
              placeholder: plain("Pick one"),
              options: [option("Alpha"), option("Bravo")],
            },
          },
        ],
      });
      await page.click(".sbk-select__control");
      await settle(page);
      const [field, menu] = (await Promise.all(
        [".sbk-select__control", ".sbk-select__menu"].map((s) => box(page, s)),
      )) as [Box, Box];
      expect(Math.round(menu.y) - Math.round(field.y + field.height)).toBe(-4);
    });

    // Captured in Block Kit Builder (`catalog/input/static-select@open`): in an input block the
    // single select's list is 22px wider than the field and starts 12px to its left, as the
    // multi-select's does.
    it("opens an input block's single select list 22px wider than the field, 12px to its left", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "input",
            label: plain("Label"),
            element: {
              type: "static_select",
              action_id: "s",
              placeholder: plain("Select an item"),
              options: [option("Alpha"), option("Bravo")],
            },
          },
        ],
      });
      await page.click(".sbk-select__control");
      await settle(page);
      const [field, menu] = (await Promise.all(
        [".sbk-select__control", ".sbk-select__menu"].map((s) => box(page, s)),
      )) as [Box, Box];
      expect([Math.round(menu.x - field.x), Math.round(menu.width - field.width)]).toEqual([
        -12, 22,
      ]);
    });

    // Captured in Block Kit Builder (`extra/actions/more-elements@open`): the external select is
    // typed into; its list opens at 322 x 52, 12px left of the field and over its bottom 4px, with
    // the minimum-length hint in the no-results text.
    it("opens a typed-into external select on its minimum-length hint", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "actions",
            elements: [
              {
                type: "external_select",
                action_id: "e",
                placeholder: plain("Search tickets"),
                min_query_length: 2,
              },
            ],
          },
        ],
      });
      await page.click(".sbk-select__control");
      await settle(page);
      const [field, menu] = (await Promise.all(
        [".sbk-select__control", ".sbk-select__menu"].map((s) => box(page, s)),
      )) as [Box, Box];
      expect([
        Math.round(menu.x - field.x),
        Math.round(menu.y) - Math.round(field.y + field.height),
        Math.round(menu.width),
        Math.round(menu.height),
      ]).toEqual([-12, -4, 322, 52]);
      const hint = page.getByText("Type a minimum of 2 characters to see options.");
      expect(await hint.evaluate((el) => getComputedStyle(el).color)).toBe("rgb(69, 68, 71)");
    });

    // Slack's hint is a paragraph inside its ellipsis label, so the ellipsis never reaches it: in
    // the 274px between the row's 24px paddings, "…to see op" is cut off mid-word
    // (`contexts/external_select/actions@open`).
    it("cuts a long minimum-length hint off at the row's padding, with no ellipsis", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "actions",
            elements: [
              {
                type: "external_select",
                action_id: "e",
                placeholder: plain("Search tickets"),
                min_query_length: 2,
              },
            ],
          },
        ],
      });
      await page.click(".sbk-select__control");
      await settle(page);
      const hint = await page.locator(".sbk-select__no-results").evaluate((el) => {
        const row = el.parentElement!.getBoundingClientRect();
        const box = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return {
          clipped: el.scrollWidth > el.clientWidth,
          inset: [box.left - row.left, row.right - box.right],
          overflow: style.overflowX,
          textOverflow: style.textOverflow,
        };
      });
      expect(hint).toEqual({
        clipped: true,
        inset: [24, 24],
        overflow: "hidden",
        textOverflow: "clip",
      });
    });

    /** Opens the list from the keyboard: focus the field, then ArrowDown. */
    async function openWithKeyboard(page: Page) {
      await page.focus(".sbk-select__control input");
      await page.keyboard.press("ArrowDown");
      await settle(page);
    }

    // Captured in Block Kit Builder (`@open` references): a click opens the list on the blue
    // highlight, first row, white text, with no Enter key.
    it("opens on the blue highlight, without the key, when clicked", async () => {
      const page = await harness.open(select);
      await page.click(".sbk-select__control");
      await settle(page);
      expect(await page.locator(".sbk-select__keycap").count()).toBe(0);
      expect(
        await css(page, ".sbk-select__option[data-active]", ["background-color", "color"]),
      ).toEqual({ "background-color": BLUE, color: "rgb(255, 255, 255)" });
      expect(await page.locator(".sbk-select__option[data-active]").textContent()).toBe("Alpha");
    });

    it("opens on a grey typed highlight with Slack's Enter key 24px from the right, from the keyboard", async () => {
      const page = await harness.open(select);
      await openWithKeyboard(page);
      expect(await css(page, TYPED, ["background-color", "color"])).toEqual({
        "background-color": "rgba(29, 28, 29, 0.06)",
        color: TEXT,
      });
      const [menu, row, key] = (await Promise.all(
        [".sbk-select__menu", TYPED, `${TYPED} .sbk-select__keycap`].map((s) => box(page, s)),
      )) as [Box, Box, Box];
      expect(Math.round(menu.x + menu.width - (key.x + key.width))).toBe(24);
      expect([Math.round(key.height), Math.round(key.y - row.y)]).toEqual([20, 6]);
      expect(Math.abs(key.width - 38.7)).toBeLessThan(1.5);
      expect(
        await css(page, `${TYPED} .sbk-select__keycap`, [
          "background-color",
          "border-bottom",
          "border-radius",
          "font-size",
        ]),
      ).toEqual({
        "background-color": "rgb(234, 234, 234)",
        "border-bottom": "1px solid rgba(94, 93, 96, 0.13)",
        "border-radius": "4px",
        "font-size": "13px",
      });
    });

    it("turns the typed highlight into the blue keyboard one, without the key, on an arrow key", async () => {
      const page = await harness.open(select);
      await openWithKeyboard(page);
      await page.keyboard.press("ArrowDown");
      await settle(page);
      expect(await page.locator(".sbk-select__keycap").count()).toBe(0);
      expect(
        await css(page, ".sbk-select__option[data-active]", ["background-color", "color"]),
      ).toEqual({ "background-color": BLUE, color: "rgb(255, 255, 255)" });
      expect(await page.locator(".sbk-select__option[data-active]").textContent()).toBe("Alpha");
    });

    it("says nothing could be found in a 52px list when nothing matches", async () => {
      const page = await harness.open(select);
      await page.click(".sbk-select__control");
      await page.keyboard.type("zz");
      await settle(page);
      const menu = await box(page, ".sbk-select__menu");
      expect([menu.width, menu.height]).toEqual([322, 52]);
      expect(await page.locator(".sbk-select__option").textContent()).toBe(
        "😕 Nothing could be found.",
      );
      expect((await css(page, ".sbk-select__no-results", ["color"])).color).toBe("rgb(69, 68, 71)");
    });

    it("heads option groups with 28px labels and splits them with a 16px rule", async () => {
      const page = await harness.open(grouped);
      await page.click(".sbk-select__control");
      await settle(page);
      expect((await box(page, ".sbk-select__menu")).height).toBe(180);
      expect(
        await css(page, ".sbk-select__group-label", [
          "height",
          "font-size",
          "color",
          "padding-left",
        ]),
      ).toEqual({
        height: "28px",
        "font-size": "15px",
        color: "rgb(69, 68, 71)",
        "padding-left": "24px",
      });
      expect(
        (await css(page, ".sbk-select__group .sbk-select__option", ["padding-left"]))[
          "padding-left"
        ],
      ).toBe("32px");
      expect((await box(page, ".sbk-select__divider")).height).toBe(16);
      const rule = await page
        .locator(".sbk-select__divider")
        .evaluate((el) => getComputedStyle(el, "::before").borderTopColor);
      expect(rule).toBe("rgb(221, 221, 221)");
    });

    it("opens an input block's multi-select list 22px wider than the field, 12px to its left", async () => {
      const page = await harness.open(multi);
      await page.click(".sbk-select__control");
      await settle(page);
      const [field, menu] = (await Promise.all(
        [".sbk-select__control", ".sbk-select__menu"].map((s) => box(page, s)),
      )) as [Box, Box];
      expect(Math.round(menu.width - field.width)).toBe(22);
      expect(Math.round(menu.x - field.x)).toBe(-12);
    });

    it("ticks a multi-select's chosen option in Slack's blue, in the 16px before its label", async () => {
      const page = await harness.open(multi);
      await page.click(".sbk-select__control");
      await settle(page);
      const chosen = ".sbk-select__option--selected";
      const [row, check, label] = (await Promise.all(
        [chosen, `${chosen} .sbk-select__check`, `${chosen} .sbk-select__option-text`].map((s) =>
          box(page, s),
        ),
      )) as [Box, Box, Box];
      expect([Math.round(check.x - row.x), Math.round(check.width)]).toEqual([6, 16]);
      expect(Math.round(label.x - row.x)).toBe(24);
      expect((await css(page, `${chosen} .sbk-select__check`, ["color"])).color).toBe(BLUE);
      expect(await page.locator(".sbk-select__check").count()).toBe(1);
    });
  });

  describe("time picker list", () => {
    const picker: Mount = {
      blocks: [
        {
          type: "actions",
          elements: [{ type: "timepicker", action_id: "t", initial_time: "13:37" }],
        },
      ],
    };

    // catalog/actions/timepicker@focus-field-1+dark: tabbed into, Slack's field selects its time, and
    // the selection shows over the time drawn above the field's transparent text.
    it("selects the chosen time when tabbed into, with the list closed", async () => {
      const page = await harness.open(picker);
      await page.keyboard.press("Tab");
      await settle(page);
      const got = await page.evaluate(() => {
        const input = document.activeElement as HTMLInputElement;
        return {
          field: input.classList.contains("sbk-timepicker__input"),
          selected: input.value.slice(input.selectionStart ?? 0, input.selectionEnd ?? 0),
          open: !!document.querySelector(".sbk-timepicker__menu"),
        };
      });
      expect(got).toEqual({ field: true, selected: "1:37 PM", open: false });
    });

    // From catalog/input/timepicker@open: in an input block the list is the field's width plus 22px
    // (454 for a 432px field), starts 12px left of it, and opens with a 28px "Clear selection" row
    // above 12:00 AM.
    it("opens an input block's list 22px wider than the field, Clear selection first", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "input",
            label: plain("When"),
            element: { type: "timepicker", action_id: "t", initial_time: "13:37" },
          },
        ],
      });
      await page.click(".sbk-timepicker__control");
      await settle(page);
      const geometry = await page.evaluate(() => {
        const field = document.querySelector(".sbk-timepicker__control")!.getBoundingClientRect();
        const menu = document.querySelector(".sbk-timepicker__menu")!.getBoundingClientRect();
        const rows = [...document.querySelectorAll(".sbk-timepicker__menu [role=option]")];
        return {
          widthOverField: Math.round(menu.width - field.width),
          left: Math.round(menu.x - field.x),
          first: rows[0]?.textContent,
          rowGap: Math.round(
            rows[1]!.getBoundingClientRect().y - rows[0]!.getBoundingClientRect().y,
          ),
        };
      });
      expect(geometry).toEqual({
        widthOverField: 22,
        left: -12,
        first: "Clear selection",
        rowGap: 28,
      });
    });

    it("opens a 212px list that starts 12px left of the field and is at most 264px tall", async () => {
      const page = await harness.open(picker);
      await page.click(".sbk-timepicker__control");
      await settle(page);
      const [field, menu] = await Promise.all(
        [".sbk-timepicker__control", ".sbk-timepicker__menu"].map((s) =>
          page.locator(s).boundingBox(),
        ),
      );
      expect(menu?.width).toBe(212);
      expect(Math.round((menu?.x ?? 0) - (field?.x ?? 0))).toBe(-12);
      expect(menu?.height).toBe(264);
      expect(Math.round(menu?.y ?? 0) - Math.round((field?.y ?? 0) + (field?.height ?? 0))).toBe(
        -4,
      );
    });

    // Measured in Block Kit Builder: typing neither filters nor highlights Slack's time list.
    it("keeps all 24 hours, with nothing highlighted, while typing", async () => {
      const page = await harness.open(picker);
      await page.click(".sbk-timepicker__control");
      await page.keyboard.type("3");
      await settle(page);
      expect([
        await page.locator(".sbk-timepicker__option").count(),
        await page.locator(".sbk-timepicker__option[data-active]").count(),
      ]).toEqual([24, 0]);
    });

    // Measured in Block Kit Builder: reopened, the field holds the chosen time as selected text,
    // so what's typed replaces it.
    it("replaces the chosen time with what's typed after reopening", async () => {
      const page = await harness.open(picker);
      await page.click(".sbk-timepicker__control");
      await settle(page);
      expect(
        await page.locator(".sbk-timepicker__input").evaluate((el) => {
          const input = el as HTMLInputElement;
          return [input.value, input.selectionStart, input.selectionEnd];
        }),
      ).toEqual(["1:37 PM", 0, 7]);
      await page.keyboard.type("3:15 pm");
      await page.keyboard.press("Enter");
      await settle(page);
      expect(await page.locator(".sbk-timepicker__content-text").textContent()).toBe("3:15 PM");
    });

    // From catalog/actions/timepicker@open+dark: open, Slack types into a `c-input_text` that fills
    // the field, with an 18px line, in the primary text colour (#f8f8f8 in the dark theme), not the
    // #d1d2d3 the closed field draws its time in. An input taller than its line-height is laid out
    // on a normal line in Chromium, so Slack's selected time is highlighted 16px tall, not 18px
    // (contexts/timepicker/accessory@open); ours fills the field (inside its border) to do the same.
    it("types the open field's time into an input that fills the field, as Slack's does", async () => {
      const page = await harness.open({ ...picker, theme: "dark" });
      await page.click(".sbk-timepicker__control");
      await settle(page);
      const field = await page.evaluate(() => {
        const control = document.querySelector(".sbk-timepicker__control")!.getBoundingClientRect();
        const input = document.querySelector(".sbk-timepicker__input")!;
        const box = input.getBoundingClientRect();
        const c = getComputedStyle(input);
        return {
          top: box.y - control.y,
          height: box.height,
          lineHeight: c.lineHeight,
          color: c.color,
        };
      });
      expect(field).toEqual({
        top: 4,
        height: 20,
        lineHeight: "18px",
        color: "rgb(248, 248, 248)",
      });
    });

    it("names the time zone as Slack does", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "actions",
            elements: [{ type: "timepicker", action_id: "t", timezone: "Europe/Madrid" }],
          },
        ],
      });
      expect(await page.locator(".sbk-timepicker__hint").textContent()).toBe(
        "Time zone: Amsterdam, Berlin, Bern, Rome, Stockholm, Vienna",
      );
    });
  });

  describe("multi-select chips", () => {
    const chips: Mount = {
      blocks: [
        {
          type: "input",
          block_id: "b",
          label: plain("Pick some"),
          element: {
            type: "multi_static_select",
            action_id: "m",
            options: [option("Alpha"), option("Bravo"), option("Charlie")],
            initial_options: [option("Alpha"), option("Bravo")],
          },
        },
      ],
    };
    const REMOVE = ".sbk-select__chip-remove";

    it("darkens the remove button on a faint tint under the pointer", async () => {
      const page = await harness.open(chips);
      await page.hover(REMOVE);
      await settle(page);
      const s = await style(page, REMOVE);
      expect([s.color, s.backgroundColor]).toEqual([TEXT, "rgba(29, 28, 29, 0.06)"]);
    });

    it("removes a chip with Enter on its remove button", async () => {
      const page = await harness.open(chips);
      await tabTo(page, REMOVE);
      await page.keyboard.press("Enter");
      await settle(page);
      expect(await page.locator(".sbk-select__chip").allTextContents()).toEqual(["Bravo"]);
    });

    // extra/fidelity/multi-users-select/initial-value: a person Slack can't resolve keeps a 178px
    // chip: its 120px name bar keeps 4px after it, as Slack's member name does, so the member's box
    // is 150px and the remove button starts 155px in, past the chip's 1px border and 4px gap.
    it("keeps an unresolved person's chip 178px wide, its remove button 155px in", async () => {
      const page = await harness.open(
        await fixture("extra/fidelity/multi-users-select/initial-value"),
      );
      const geometry = await page.evaluate(() => {
        const chip = document.querySelector(".sbk-select__chip")!.getBoundingClientRect();
        const bar = document.querySelector(".sbk-select__chip-skeleton-name")!;
        const remove = document.querySelector(".sbk-select__chip-remove")!.getBoundingClientRect();
        return {
          chip: chip.width,
          remove: remove.x - chip.x,
          gap: parseFloat(getComputedStyle(bar).marginRight),
        };
      });
      expect(geometry).toEqual({ chip: 178, remove: 155, gap: 4 });
    });

    // catalog/input/multi-users-select@pick: Slack's member name keeps 4px after it, before the
    // member's own 4px. extra/fidelity/multi-channels-select/empty@pick: a channel has only its
    // token's 4px, as an option has (catalog/input/multi-static-select@pick+mobile).
    describe("the space between a chip's text and its remove button", () => {
      const people = [
        { type: "user", id: "U01", name: "Ada", self: true },
        { type: "user", id: "U02", name: "Grace" },
        { type: "channel", id: "C01", name: "general" },
      ] as const;
      const directorySelect = (type: string, initial: object): Mount => ({
        directory: [...people],
        blocks: [
          {
            type: "input",
            block_id: "b",
            label: plain("Pick some"),
            element: { type, action_id: "m", ...initial },
          },
        ],
      });
      const spaces = (page: Page) =>
        page.locator(".sbk-select__chip").evaluateAll((all) =>
          all.map((chip) => {
            const text = chip.querySelector(".sbk-select__chip-text > *")!.getBoundingClientRect();
            const remove = chip.querySelector(".sbk-select__chip-remove")!.getBoundingClientRect();
            return Math.round((remove.left - text.right) * 10) / 10;
          }),
        );

      it("is 8px after a person, with or without (you), in a users select", async () => {
        const page = await harness.open(
          directorySelect("multi_users_select", { initial_users: ["U01", "U02"] }),
        );
        expect(await spaces(page)).toEqual([8, 8]);
      });

      it("is 8px after a person and 4px after a channel in a conversations select", async () => {
        const page = await harness.open(
          directorySelect("multi_conversations_select", { initial_conversations: ["U02", "C01"] }),
        );
        expect(await spaces(page)).toEqual([8, 4]);
      });

      it("is 4px after a channel in a channels select, and after an option", async () => {
        const page = await harness.open(
          directorySelect("multi_channels_select", { initial_channels: ["C01"] }),
        );
        expect(await spaces(page)).toEqual([4]);
        expect(await spaces(await harness.open(chips))).toEqual([4, 4]);
      });
    });
  });

  describe("transitions", () => {
    it("eases every button colour change on Slack's curve", async () => {
      const page = await harness.open({
        blocks: [
          { type: "actions", elements: [{ type: "button", text: plain("Go"), action_id: "b" }] },
        ],
      });
      await expectSlackButtonTransition(page, ".sbk-button");
    });

    it("eases the modal footer buttons on the same curve", async () => {
      const page = await harness.open({
        view: {
          type: "modal",
          title: plain("Title"),
          submit: plain("Submit"),
          close: plain("Cancel"),
          blocks: [{ type: "section", text: plain("Body") }],
        },
      });
      await expectSlackButtonTransition(page, ".sbk-modal__button");
    });

    // Since December 2026 the carousel's buttons are Slack's outline icon buttons, which ease colour,
    // background and border over 80ms; the cards slide by `transform`, easing out
    // (catalog/card-and-carousel/carousel's meta records both).
    it("eases the carousel's buttons like any icon button", async () => {
      const page = await harness.open(await fixture("catalog/card-and-carousel/carousel"));
      await expectSlackButtonTransition(page, ".sbk-carousel__arrow");
    });

    it("slides the carousel's cards over 80ms, easing out", async () => {
      const page = await harness.open(await fixture("catalog/card-and-carousel/carousel"));
      const s = await style(page, ".sbk-carousel__item");
      expect([s.transitionProperty, s.transitionDuration, s.transitionTimingFunction]).toEqual([
        "transform",
        "0.08s",
        "cubic-bezier(0, 0, 0.2, 1)",
      ]);
    });

    it("changes the carousel's card at once when motion is reduced", async () => {
      const page = await harness.open(await fixture("catalog/card-and-carousel/carousel"), {
        reducedMotion: true,
      });
      const s = await style(page, ".sbk-carousel__item");
      expect(s.transitionDuration).toBe("0s");
    });

    describe("code block copy control", () => {
      const code: Mount = {
        blocks: [
          {
            type: "rich_text",
            elements: [
              {
                type: "rich_text_preformatted",
                elements: [
                  { type: "text", text: "curl " },
                  { type: "link", url: "https://example.com" },
                ],
              },
            ],
          },
        ],
      };
      const PRE = ".sbk-rich-text__pre";
      const COPY = ".sbk-rich-text__pre-copy";

      it("fades in over 80ms from fully transparent", async () => {
        const page = await harness.open(code);
        const s = await style(page, COPY);
        expect([s.opacity, s.transitionProperty, s.transitionDuration]).toEqual([
          "0",
          "opacity",
          "0.08s",
        ]);
        expect(s.transitionTimingFunction).toBe("ease-in-out");
      });

      it("shows while the code block is hovered", async () => {
        const page = await harness.open(code);
        await page.hover(PRE);
        await settle(page);
        expect((await style(page, COPY)).opacity).toBe("1");
      });

      it("shows while the code block holds keyboard focus", async () => {
        const page = await harness.open(code);
        await tabTo(page, `${PRE} a`);
        await settle(page);
        expect((await style(page, COPY)).opacity).toBe("1");
      });
    });
  });

  // The copy button is Slack's `c-icon_button--default` in both kinds of code block: catalog/
  // rich-text/kitchen-sink@focus-copy-1 and @hover-copy-1 (+dark), and the state styles of
  // catalog/markdown/code(@dark).
  describe("copy buttons", () => {
    const NONE = "rgba(0, 0, 0, 0)";
    for (const [name, mount, selector] of [
      ["preformatted text", "catalog/rich-text/kitchen-sink", ".sbk-rich-text__pre-copy"],
      ["a fenced code block", "catalog/markdown/code", ".sbk-code-block__copy"],
    ] as const) {
      for (const [theme, gray, text, fill] of [
        ["light", CONTENT_SEC, TEXT, "rgb(234, 234, 234)"],
        ["dark", "rgb(185, 186, 189)", "rgb(248, 248, 248)", "rgb(33, 36, 40)"],
      ] as const) {
        it(`colors ${name}'s copy button as Slack does in ${theme}`, async () => {
          const page = await harness.open({ ...(await fixture(mount)), theme });
          const button = page.locator(selector).first();
          const look = async () => {
            await settle(page);
            return button.evaluate((el) => {
              const s = getComputedStyle(el);
              return [s.color, s.backgroundColor, s.borderTopLeftRadius];
            });
          };
          expect(await look()).toEqual([gray, NONE, "8px"]);
          await button.hover();
          expect(await look()).toEqual([text, fill, "8px"]);
        });
      }
    }
  });

  describe("input hints", () => {
    it("colours hints, the dispatch hint and its return icon with Slack's tertiary grey", async () => {
      const page = await harness.open(hints("light"));
      const colors = await page.$$eval(".sbk-input__hint-text, .sbk-input__hint-icon", (els) =>
        els.map((el) => getComputedStyle(el).color),
      );
      expect(colors.length).toBeGreaterThanOrEqual(3);
      expect(new Set(colors)).toEqual(new Set([CONTENT_TER]));
    });

    it("keeps the dark theme's hint grey", async () => {
      const page = await harness.open(hints("dark"));
      expect((await style(page, ".sbk-input__hint-text")).color).toBe("rgb(154, 155, 158)");
    });
  });

  // Slack's `c-label__optional_tag` follows the label after a 4px margin. On most fields that's all;
  // a file input's label is a `legend`, with a space there too (extra/modal/optional-inputs). Where
  // Slack has no space, ours keeps one for screen readers that takes no room.
  describe("optional label", () => {
    const open = async (label: string, type = "plain_text_input", dir = "ltr") => {
      const page = await harness.open({
        view: {
          type: "modal",
          title: plain("Form"),
          blocks: [
            {
              type: "input",
              optional: true,
              label: plain(label),
              element: { type, action_id: "e" },
            },
          ],
        },
      });
      await page.evaluate((d) => document.documentElement.setAttribute("dir", d), dir);
      return page;
    };
    /**
     * The room between the label's own words and "(optional)", whichever comes first, and the width
     * of a space in the label's font, which depends on the platform's font hinting.
     */
    const measure = (page: Page) =>
      page.locator(".sbk-input__label").evaluate((el) => {
        const box = (node: Node, start: number, end: number) => {
          const range = document.createRange();
          range.setStart(node, start);
          range.setEnd(node, end);
          return range.getBoundingClientRect();
        };
        const words: Node[] = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (node.textContent!.trim()) words.push(node);
        }
        const [label, tag] = words.map((node) => {
          const text = node.textContent!;
          return box(node, text.length - text.trimStart().length, text.trimEnd().length);
        }) as [DOMRect, DOMRect];
        // Its own element, since WebKit rounds the box of a single character inside a text.
        const space = document.createElement("span");
        space.style.whiteSpace = "pre";
        space.textContent = " ";
        const gap = Math.max(tag.left - label.right, label.left - tag.right);
        el.append(space);
        return {
          gap,
          space: space.getBoundingClientRect().width,
        };
      });

    const HEBREW = "\u05e9\u05dd \u05de\u05dc\u05d0";
    for (const [what, label, type, dir, spaces] of [
      ["4px after a text field's label", "Full name", "plain_text_input", "ltr", 0],
      ["a space and 4px after a file input's label", "Attached files", "file_input", "ltr", 1],
      ["4px from a right-to-left label", HEBREW, "plain_text_input", "rtl", 0],
      [
        "4px from an English label on a right-to-left page",
        "Full name",
        "plain_text_input",
        "rtl",
        0,
      ],
    ] as const) {
      it(`sets the tag ${what}`, async () => {
        const { gap, space } = await measure(await open(label, type, dir));
        const margin = gap - spaces * space;
        // Within a tenth of a pixel, compare Slack's margin with itself; otherwise show both.
        expect(Math.abs(margin - 4) < 0.1 ? 4 : margin).toBe(4);
      });
    }

    it("names the field with the words apart", async () => {
      const page = await open("External");
      expect(
        await page.getByRole("textbox", { name: "External (optional)", exact: true }).count(),
      ).toBe(1);
    });
  });

  // Measured in the references captured in Block Kit Builder on 13 December 2026.
  describe("input field metrics", () => {
    const metrics = (page: Page, selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((el) => {
          const s = getComputedStyle(el);
          return {
            height: el.getBoundingClientRect().height,
            padding: s.padding,
            lineHeight: s.lineHeight,
          };
        });
    const field = (element: Record<string, unknown>, hint?: string): Mount => ({
      blocks: [
        {
          type: "input",
          label: plain("Label"),
          ...(hint ? { hint: plain(hint) } : {}),
          element: { action_id: "f", ...element },
        },
      ],
    });

    // `catalog/input/plain-text-input`: Slack's small `c-input_text` pads 8px on every side.
    it("pads a plain text input 8px on every side", async () => {
      const page = await harness.open(field({ type: "plain_text_input" }));
      expect(await metrics(page, ".sbk-text-input")).toEqual({
        height: 28,
        padding: "8px",
        lineHeight: "18px",
      });
    });

    // `catalog/input/datepicker`: 8px above and below the date, 28px beside it for the icons.
    it("pads a date picker's field 8px above and below the date", async () => {
      const page = await harness.open(field({ type: "datepicker", initial_date: "1990-04-28" }));
      expect((await metrics(page, ".sbk-datepicker__input")).padding).toBe("8px 28px");
    });

    // `extra/input/text-inputs`: a hint is one 22.5px line, like the label above the field.
    it("sets a hint on a 22.5px line", async () => {
      const page = await harness.open(field({ type: "plain_text_input" }, "A hint"));
      const hint = await metrics(page, ".sbk-input__hint");
      expect({ height: hint.height, lineHeight: hint.lineHeight }).toEqual({
        height: 22.5,
        lineHeight: "22.5px",
      });
    });

    // `extra/modal/dispatch-rich-text`: Slack's `c-button--medium` keeps the font's own line height.
    it("keeps the modal footer buttons on the font's own line height", async () => {
      const page = await harness.open({
        view: {
          type: "modal",
          title: plain("Title"),
          submit: plain("Submit"),
          close: plain("Cancel"),
          blocks: [{ type: "section", text: plain("Body") }],
        },
      });
      const buttons = await page.$$eval(".sbk-modal__button", (els) =>
        els.map((el) => getComputedStyle(el).lineHeight),
      );
      expect(buttons).toEqual(["normal", "normal"]);
    });
  });

  describe("invalid inputs", () => {
    const invalid: Mount = {
      errors: { text: "Required", select: "Required", date: "Required", time: "Required" },
      blocks: [
        {
          type: "input",
          block_id: "text",
          label: plain("Name"),
          element: { type: "plain_text_input", action_id: "a" },
        },
        {
          type: "input",
          block_id: "select",
          label: plain("Team"),
          element: {
            type: "static_select",
            action_id: "a",
            options: [option("Alpha"), option("Bravo")],
          },
        },
        {
          type: "input",
          block_id: "date",
          label: plain("Due"),
          element: { type: "datepicker", action_id: "a" },
        },
        {
          type: "input",
          block_id: "time",
          label: plain("At"),
          element: { type: "timepicker", action_id: "a" },
        },
      ],
    };

    // Text fields show the ring on any focus; buttons only for keyboard focus, as Slack does. The
    // time picker's field is an input inside its box, so the box draws the ring.
    for (const [name, focused, ringed] of [
      ["text input", ".sbk-text-input", ".sbk-text-input"],
      ["select", ".sbk-select__input", ".sbk-select__control"],
      ["date picker", ".sbk-datepicker__input", ".sbk-datepicker__input"],
      ["time picker", ".sbk-timepicker__input", ".sbk-timepicker__control"],
    ] as const) {
      it(`${name}: shows a red focus ring`, async () => {
        const page = await harness.open(invalid);
        await tabTo(page, focused);
        await settle(page);
        expect((await style(page, ringed)).boxShadow.startsWith(`${RED} 0px 0px 0px 1px`)).toBe(
          true,
        );
      });
    }

    // Measured in Block Kit Builder's dark theme: the error ring stays #e01e5a, while the focus ring
    // turns #2ba5ce.
    it("keeps Slack's #e01e5a error ring in dark mode", async () => {
      const page = await harness.open({ ...invalid, theme: "dark" });
      await tabTo(page, ".sbk-text-input");
      await settle(page);
      expect(
        (await style(page, ".sbk-text-input")).boxShadow.startsWith(`${RED} 0px 0px 0px 1px`),
      ).toBe(true);
    });
  });

  // Slack counts the characters left inside the field while typing, below zero and red past
  // max_length, with the red ring; and puts a hint and the dispatch hint on one line.
  describe("text input limits", () => {
    const limited = (multiline = false): Mount => ({
      blocks: [
        {
          type: "input",
          label: plain("Title"),
          element: { type: "plain_text_input", action_id: "t", max_length: 5, multiline },
        },
      ],
    });
    const FIELD = ".sbk-text-input";
    const COUNT = ".sbk-text-input__count";

    /** The count's box relative to the field's, its colour and padding, and the field's room for it. */
    const count = (page: Page) =>
      page.evaluate(
        ([fieldSel, countSel]) => {
          const fieldEl = document.querySelector(fieldSel)!;
          const field = fieldEl.getBoundingClientRect();
          const el = document.querySelector(countSel)!;
          const box = el.getBoundingClientRect();
          const c = getComputedStyle(el);
          return {
            text: el.textContent,
            color: c.color,
            font: `${c.fontSize}/${c.lineHeight}`,
            padding: c.padding,
            right: Math.round(field.right - box.right) || 0,
            top: Math.round(box.top - field.top) || 0,
            room: Math.abs(parseFloat(getComputedStyle(fieldEl).paddingRight) - box.width) < 1,
          };
        },
        [FIELD, COUNT] as const,
      );

    // Measured in Block Kit Builder: `c-input_character_count__characters-remaining` sits at the
    // field's top-right corner with 8px 12px padding, 13px/18px in content-sec, and the field's
    // right padding grows to the count's width.
    it("counts the characters left at the field's top right, in Slack's grey", async () => {
      const page = await harness.open(limited());
      await page.click(FIELD);
      await page.keyboard.type("abc");
      expect(await count(page)).toEqual({
        text: "2",
        color: CONTENT_SEC,
        font: "13px/18px",
        padding: "8px 12px",
        right: 0,
        top: 0,
        room: true,
      });
    });

    it("counts below zero in red past the limit, with the red ring", async () => {
      const page = await harness.open(limited());
      await page.click(FIELD);
      await page.keyboard.type("abcdefg");
      await settle(page);
      const c = await count(page);
      expect([c.text, c.color, c.room]).toEqual(["-2", RED, true]);
      expect((await style(page, FIELD)).boxShadow.startsWith(`${RED} 0px 0px 0px 1px`)).toBe(true);
      // Typing isn't cut off at the limit.
      expect(await page.locator(FIELD).inputValue()).toBe("abcdefg");
    });

    // In Slack's dark theme the count is #b9babd, and past the limit it keeps the light theme's
    // #e01e5a rather than the dark danger red.
    it("keeps Slack's count colours in dark mode", async () => {
      const page = await harness.open({ ...limited(), theme: "dark" });
      await page.click(FIELD);
      await page.keyboard.type("abc");
      const under = (await count(page)).color;
      await page.keyboard.type("defg");
      expect([under, (await count(page)).color]).toEqual(["rgb(185, 186, 189)", RED]);
    });

    // Slack describes the field with a hidden "N characters remaining", not a bare number.
    it("describes the field with the characters remaining", async () => {
      const page = await harness.open(limited());
      await page.click(FIELD);
      await page.keyboard.type("abcdefg");
      const described = await page.locator(FIELD).evaluate((el) =>
        (el.getAttribute("aria-describedby") ?? "")
          .split(" ")
          .map((id) => document.getElementById(id)?.textContent ?? "")
          .join(" | "),
      );
      expect(described).toContain("-2 characters remaining");
    });

    it("keeps focus in the field when the count first appears", async () => {
      const page = await harness.open(limited());
      await page.click(FIELD);
      await page.keyboard.type("ab");
      expect(await page.evaluate(() => document.activeElement?.className)).toContain(
        "sbk-text-input",
      );
    });

    it("counts at the top right of a multiline field too, as in Slack", async () => {
      const page = await harness.open(limited(true));
      await page.click(FIELD);
      await page.keyboard.type("abc");
      const c = await count(page);
      expect([c.right, c.top, c.room]).toEqual([0, 0, true]);
    });

    // extra/fidelity/plain-text-input/long-content: an untouched 380-character value under a
    // max_length of 400 shows no count, yet Slack's 15px textarea keeps 41.4px of right padding,
    // 12px either side of "20" in the field's own font, so "further" wraps onto line 4 at 320px.
    it("keeps the hidden count's room in an untouched field, measured in the field's font", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "input",
            label: plain("Notes"),
            element: {
              type: "plain_text_input",
              action_id: "n",
              multiline: true,
              max_length: 400,
              initial_value: "a".repeat(380),
            },
          },
        ],
      });
      const padding = await page.$eval(FIELD, (el) =>
        parseFloat(getComputedStyle(el).paddingRight),
      );
      expect(await page.locator(COUNT).count()).toBe(0);
      // 41.4px where glyphs keep their fractional advances (macOS, and compare.ts on Linux); Linux
      // Chromium's default hinting rounds "20" up to 18px, so within a pixel of it, past the 40px
      // fallback.
      expect(padding).toBeGreaterThan(40.5);
      expect(Math.abs(padding - 41.4)).toBeLessThan(1);
    });

    it("puts the hint and \"Press 'enter' to submit\" on one line", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "input",
            label: plain("Search"),
            dispatch_action: true,
            hint: plain("A hint"),
            element: { type: "plain_text_input", action_id: "q" },
          },
        ],
      });
      const tops = await page.$$eval(".sbk-input__hint-text", (els) =>
        els.map((el) => Math.round(el.getBoundingClientRect().top)),
      );
      expect(tops.length).toBe(2);
      expect(tops[0]).toBe(tops[1]);
    });
  });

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
  });

  describe("card slack icon drawings", () => {
    // extra/fidelity/slack-icon/mixed shows each icon once, in this order.
    const ORDER = ["rocket", "calendar", "bug", "lightbulb", "star-filled", "warning"];
    const opened = async () => harness.open(await fixture("extra/fidelity/slack-icon/mixed"));
    const icon = (page: Page, name: string) =>
      page.locator(".sbk-card__icon--slack svg").nth(ORDER.indexOf(name));
    /** An icon's shapes, without strokes: their left, top, right and bottom inside its box. */
    const extents = (page: Page, name: string) =>
      icon(page, name).evaluate((svg) => {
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
      });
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
      ["calendar", [3.84, 3.78, 20.16, 20.04]],
      ["bug", [2.16, 2.376, 21.84, 21.096]],
      ["lightbulb", [5.628, 2.136, 18.372, 21.96]],
      ["star-filled", [3.6, 3.6, 20.4, 20.268]],
      ["warning", [2.312, 3.396, 21.689, 20.46]],
    ];
    for (const [name, expected] of EXTENTS) {
      it(`draws the ${name} icon at its tuned size`, async () => {
        const box = await extents(await opened(), name);
        box.forEach((v, i) => expect(Math.abs(v - expected[i]!)).toBeLessThan(0.02));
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

  describe("context rows", () => {
    // `extra/fidelity/context/long-content@mobile`: Slack's 20px image sits on the baseline of a
    // 22.5px line, so a row holding one is 25.5px tall and wrapped text starts 25.5px down.
    it("starts text that wraps below an image 25.5px down, like Slack", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "context",
            elements: [
              { type: "image", image_url: WIDE_GREEN_ICON, alt_text: "Icon" },
              { type: "mrkdwn", text: "Long enough to need a row of its own. ".repeat(8) },
            ],
          },
        ],
      });
      const offset = await page.evaluate(() => {
        const block = document.querySelector(".sbk-context")!.getBoundingClientRect();
        const text = document.querySelector(".sbk-context__text")!.getBoundingClientRect();
        return text.top - block.top;
      });
      expect(offset).toBe(25.5);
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
  });

  describe("overflow menu", () => {
    const overflow: Mount = {
      blocks: [
        {
          type: "section",
          text: { type: "mrkdwn", text: "A section with an overflow menu." },
          accessory: {
            type: "overflow",
            action_id: "o",
            options: [option("Edit"), option("Delete")],
          },
        },
      ],
    };

    // Measured in Block Kit Builder: 250px wide, its left edge under the trigger's, 4px below it.
    // An accessory sits too near the window's right edge for that (the menu would shift inside
    // it), so this trigger sits on the left, in an actions block.
    // Captured in Block Kit Builder (`extra/home/dashboard@open`): as the accessory of a section
    // with two lines of text, the menu still opens 4px below the button.
    it("opens 4px below the button beside a two-line section", async () => {
      type Rect = { x: number; y: number; width: number; height: number };
      const page = await harness.open({
        view: {
          type: "home",
          blocks: [
            {
              type: "section",
              text: { type: "mrkdwn", text: "*Login page times out*\nOpened 2 days ago · High" },
              accessory: {
                type: "overflow",
                action_id: "o",
                options: [option("Close"), option("Reassign")],
              },
            },
          ],
        },
      });
      await page.click(".sbk-overflow button");
      await settle(page);
      const [button, menu] = (await Promise.all(
        [".sbk-overflow button", ".sbk-overflow__menu"].map((s) =>
          page.locator(s).first().boundingBox(),
        ),
      )) as [Rect, Rect];
      expect(Math.round(menu.y) - Math.round(button.y + button.height)).toBe(4);
    });

    // Captured in Block Kit Builder (`catalog/section/overflow@open`): each option's label
    // (`c-menu_item__label`) sits 1px above its 28px row.
    it("raises each option's label 1px in its row", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "section",
            text: plain("Menu"),
            accessory: { type: "overflow", action_id: "o", options: [option("Edit")] },
          },
        ],
      });
      await page.click(".sbk-overflow button");
      await settle(page);
      const offset = await page.evaluate(() => {
        const row = document.querySelector('.sbk-overflow__menu [role="menuitem"]')!;
        const label = row.firstElementChild;
        return label ? label.getBoundingClientRect().y - row.getBoundingClientRect().y : null;
      });
      expect(offset).toBe(-1);
    });

    it("opens a 250px menu left-aligned 4px below the trigger", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "actions",
            elements: [{ type: "overflow", action_id: "o", options: [option("Edit")] }],
          },
        ],
      });
      await page.click(".sbk-overflow__button");
      const trigger = (await page.locator(".sbk-overflow__button").boundingBox())!;
      const menu = (await page.locator(".sbk-overflow__menu").boundingBox())!;
      expect({
        width: menu.width,
        left: Math.round(menu.x - trigger.x),
        gap: Math.round(menu.y) - Math.round(trigger.y + trigger.height),
      }).toEqual({ width: 250, left: 0, gap: 4 });
    });

    it("moves focus into the menu, and the first ArrowDown highlights the first item", async () => {
      const page = await harness.open(overflow);
      await page.click(".sbk-overflow__button");
      expect(await page.evaluate(() => document.activeElement?.getAttribute("role"))).toBe("menu");
      await page.keyboard.press("ArrowDown");
      expect(await page.locator(".sbk-overflow__option[data-active]").textContent()).toBe("Edit");
    });

    it("returns focus to the trigger when Escape closes it", async () => {
      const page = await harness.open(overflow);
      await page.click(".sbk-overflow__button");
      await page.keyboard.press("Escape");
      expect(await page.locator(".sbk-overflow__menu").count()).toBe(0);
      expect(
        await page.evaluate(() =>
          document.activeElement?.classList.contains("sbk-overflow__button"),
        ),
      ).toBe(true);
    });
  });

  // A phone-width window: a popover that keeps Slack's alignment would run past an edge (the
  // right-aligned calendar off the left, the left-aligned menus off the right), so it shifts
  // just enough to stay inside the window instead.
  describe("popovers in a narrow window", () => {
    const NARROW = { width: 390, height: 844 };
    const cases = [
      {
        name: "datepicker calendar",
        mount: {
          blocks: [
            {
              type: "actions",
              elements: [{ type: "datepicker", action_id: "d", initial_date: "1990-04-28" }],
            },
          ],
        },
        trigger: ".sbk-datepicker__input",
        popover: ".sbk-datepicker__popup",
      },
      {
        name: "overflow menu",
        mount: {
          blocks: [
            {
              type: "section",
              text: plain("A section with an overflow menu."),
              accessory: { type: "overflow", action_id: "o", options: [option("Edit")] },
            },
          ],
        },
        trigger: ".sbk-overflow__button",
        popover: ".sbk-overflow__menu",
      },
      {
        name: "select menu",
        mount: {
          blocks: [
            {
              type: "section",
              text: plain("Pick one"),
              accessory: {
                type: "static_select",
                action_id: "s",
                placeholder: plain("Pick one"),
                options: [option("Alpha"), option("Bravo")],
              },
            },
          ],
        },
        trigger: ".sbk-select__control",
        popover: ".sbk-select__menu",
      },
      {
        name: "time picker list",
        mount: {
          blocks: [
            {
              type: "section",
              text: plain("Pick a time"),
              accessory: { type: "timepicker", action_id: "t", initial_time: "13:37" },
            },
          ],
        },
        trigger: ".sbk-timepicker__control",
        popover: ".sbk-timepicker__menu",
      },
    ] satisfies { name: string; mount: Mount; trigger: string; popover: string }[];

    for (const { name, mount, trigger, popover } of cases) {
      it(`keeps the ${name} inside the window`, async () => {
        const page = await harness.open(mount, { viewport: NARROW });
        await page.click(trigger);
        const box = (await page.locator(popover).boundingBox())!;
        expect({
          left: box.x >= 0,
          right: box.x + box.width <= NARROW.width,
        }).toEqual({ left: true, right: true });
      });
    }
  });

  describe("table actions", () => {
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

  // A chart's "More actions" menu opens in the page's popover layer, like the overflow menu: the
  // card clips its content, so a menu inside it was cut off and scrolled the card sideways.
  describe("chart actions menu", () => {
    const DESKTOP = { width: 800, height: 700 };
    const PHONE = { width: 390, height: 844 };
    // Room to the right of the chart for the menu, as in the Builder's 1440px window.
    const WIDE = { width: 1440, height: 846 };
    const chart = async (theme: "light" | "dark"): Promise<Mount> => ({
      ...(await fixture("catalog/data-visualization/bar-single-series")),
      theme,
    });
    const TRIGGER = ".sbk-hover-actions--chart .sbk-hover-actions__button";
    const MENU = ".sbk-hover-actions__menu";
    const card = (page: Page) =>
      page.evaluate(() => {
        const el = document.querySelector<HTMLElement>(".sbk-dataviz")!;
        return { scrollLeft: el.scrollLeft, scrollTop: el.scrollTop, width: el.offsetWidth };
      });
    const focusedClass = (page: Page) =>
      page.evaluate(() => document.activeElement?.className ?? "");

    // Measured in Block Kit Builder (Desktop, both themes): Slack's "More actions" menu is 300px
    // wide and opens beside its button, top edges aligned; a chart's to the right, flush with the
    // button, an image's to the left with 4px between them.
    it("opens a chart's menu 300px wide, right of the button, top edges aligned", async () => {
      const page = await harness.open(await chart("light"), { viewport: WIDE });
      await page.hover(".sbk-dataviz");
      await page.click(TRIGGER);
      await settle(page);
      const button = (await page.locator(TRIGGER).boundingBox())!;
      const menu = (await page.locator(MENU).boundingBox())!;
      expect({
        width: menu.width,
        left: Math.round(menu.x - (button.x + button.width)),
        top: Math.round(menu.y) - Math.round(button.y),
      }).toEqual({ width: 300, left: 0, top: 0 });
    });

    it("opens an image's menu 300px wide, 4px left of the button, top edges aligned", async () => {
      const image = ".sbk-hover-actions--image";
      // Served inline at the Builder's size: the harness answers every network request 404.
      const photo = `data:image/svg+xml,${encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#888"/></svg>',
      )}`;
      const page = await harness.open(
        { blocks: [{ type: "image", image_url: photo, alt_text: "A grey square" }] },
        { viewport: WIDE },
      );
      await page.hover(".sbk-hover-actions-host");
      await page.click(`${image} button.sbk-hover-actions__button`);
      await settle(page);
      const button = (await page
        .locator(`${image} button.sbk-hover-actions__button`)
        .boundingBox())!;
      const menu = (await page.locator(MENU).boundingBox())!;
      expect({
        width: menu.width,
        right: Math.round(button.x - (menu.x + menu.width)),
        top: Math.round(menu.y) - Math.round(button.y),
      }).toEqual({ width: 300, right: 4, top: 0 });
    });

    for (const theme of ["light", "dark"] as const) {
      for (const [label, viewport] of [
        ["desktop", DESKTOP],
        ["a phone", PHONE],
      ] as const) {
        describe(`${theme}, ${label}`, () => {
          it("opens the menu outside the card, inside the window, without moving the card", async () => {
            const page = await harness.open(await chart(theme), { viewport });
            const before = await card(page);
            await page.hover(".sbk-dataviz");
            await page.click(TRIGGER);
            await page.keyboard.press("ArrowDown");
            await page.keyboard.press("ArrowDown");
            await settle(page);
            const box = (await page.locator(MENU).boundingBox())!;
            expect({
              inCard: await page.evaluate(
                (s) => Boolean(document.querySelector(`.sbk-dataviz ${s}`)),
                MENU,
              ),
              card: await card(page),
              inWindow:
                box.x >= 0 &&
                box.y >= 0 &&
                box.x + box.width <= viewport.width &&
                box.y + box.height <= viewport.height,
            }).toEqual({ inCard: false, card: before, inWindow: true });
          });

          it("moves focus into the menu, steps with the arrows and returns it on Escape", async () => {
            const page = await harness.open(await chart(theme), { viewport });
            await page.focus(TRIGGER);
            await page.keyboard.press("Enter");
            await settle(page);
            expect(await page.evaluate(() => document.activeElement?.getAttribute("role"))).toBe(
              "menu",
            );
            await page.keyboard.press("ArrowDown");
            const first = await page.locator(`${MENU} [data-active]`).textContent();
            await page.keyboard.press("ArrowDown");
            const second = await page.locator(`${MENU} [data-active]`).textContent();
            await page.keyboard.press("Escape");
            // The focus comes back on the next frame, once the menu has closed.
            await settle(page);
            expect({
              first,
              second,
              open: await page.locator(MENU).count(),
              focus: await focusedClass(page),
            }).toEqual({
              first: "View as table",
              second: "Download chart data",
              open: 0,
              focus: "sbk-hover-actions__button",
            });
          });

          it("closes on a click outside", async () => {
            const page = await harness.open(await chart(theme), { viewport });
            await page.hover(".sbk-dataviz");
            await page.click(TRIGGER);
            await settle(page);
            await page.mouse.click(2, viewport.height - 2);
            expect(await page.locator(MENU).count()).toBe(0);
          });
        });
      }
    }
  });

  // The state styles of catalog/data-visualization/area-multi-series(@dark) and
  // catalog/image/slack-image(@dark): a chart's "More actions" button takes a 4% tint under the
  // pointer, keeping a dark theme's icon at its body text grey; an image's turns an opaque grey and
  // a pressed one adds Slack's pressed overlay on top.
  describe("chart and image menu button states", () => {
    const photo = `data:image/svg+xml,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#888"/></svg>',
    )}`;
    const mounts = {
      chart: async (theme: "light" | "dark"): Promise<Mount> => ({
        ...(await fixture("catalog/data-visualization/bar-single-series")),
        theme,
      }),
      image: async (theme: "light" | "dark"): Promise<Mount> => ({
        theme,
        blocks: [{ type: "image", image_url: photo, alt_text: "A grey square" }],
      }),
    };
    const button = (host: "chart" | "image") =>
      `.sbk-hover-actions--${host} button.sbk-hover-actions__button`;
    const hovered = async (host: "chart" | "image", theme: "light" | "dark") => {
      const page = await harness.open(await mounts[host](theme));
      await page.hover(".sbk-hover-actions-host");
      await page.hover(button(host));
      await settle(page);
      return page;
    };

    const HOVER = {
      chart: {
        light: { background: "rgba(29, 28, 29, 0.04)", color: "rgb(29, 28, 29)" },
        dark: { background: "rgba(232, 232, 232, 0.04)", color: "rgb(209, 210, 211)" },
      },
      image: {
        light: { background: "rgb(234, 234, 234)", color: "rgb(29, 28, 29)" },
        dark: { background: "rgb(33, 36, 40)", color: "rgb(248, 248, 248)" },
      },
    } as const;
    for (const host of ["chart", "image"] as const) {
      for (const theme of ["light", "dark"] as const) {
        it(`tints a ${theme} ${host}'s button like Slack under the pointer`, async () => {
          const page = await hovered(host, theme);
          const s = await style(page, button(host));
          expect({ background: s.backgroundColor, color: s.color }).toEqual(HOVER[host][theme]);
        });
      }
    }

    const PRESSED = {
      light: "linear-gradient(rgba(69, 68, 71, 0.13), rgba(69, 68, 71, 0.13))",
      dark: "linear-gradient(rgba(248, 248, 248, 0.18), rgba(248, 248, 248, 0.18))",
    } as const;
    for (const theme of ["light", "dark"] as const) {
      it(`lays Slack's pressed overlay over a ${theme} image's pressed button`, async () => {
        const page = await hovered("image", theme);
        await page.mouse.down();
        await settle(page);
        const s = await style(page, button("image"));
        await page.mouse.up();
        expect(s.backgroundImage).toBe(PRESSED[theme]);
      });
    }
  });

  // Measured in Block Kit Builder (light and dark). A chart's "More actions" menu lists "View as
  // table" and "Download chart data", each with a 15px icon, then a separator and "Copy as image",
  // which the Builder shows disabled. "View as table" opens the data in a modal, as a `table` block;
  // "Download chart data" saves it as a TSV. An image's menu lists "Copy link" and "Hide image",
  // without icons. None of them reaches the app (Slack sends no block_actions for them), and none
  // shows a toast.
  describe("chart and image menu items", () => {
    const WIDE = { width: 1440, height: 846 };
    const CHART_TRIGGER = ".sbk-hover-actions--chart .sbk-hover-actions__button";
    const IMAGE_TRIGGER = ".sbk-hover-actions--image button.sbk-hover-actions__button";
    const MENU = ".sbk-hover-actions__menu";
    const DIALOG = ".sbk-chart-table";
    const PHOTO = `data:image/svg+xml,${encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><rect width="1200" height="800" fill="#888"/></svg>',
    )}`;
    const image: Mount = {
      blocks: [{ type: "image", image_url: PHOTO, alt_text: "A grey square" }],
    };
    const chart = async (name = "bar-multi-series", theme: "light" | "dark" = "light") => ({
      ...(await fixture(`catalog/data-visualization/${name}`)),
      theme,
    });
    const openMenu = async (page: Page, trigger: string) => {
      await page.focus(trigger);
      await page.keyboard.press("Enter");
      await settle(page);
    };
    const choose = async (page: Page, label: string) =>
      page.locator(`${MENU} [role="menuitem"]`, { hasText: label }).click();
    const focusedLabel = (page: Page) =>
      page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? null);
    /** Replaces the clipboard with a recorder: `window.copied` collects what each write receives. */
    const recordClipboard = (page: Page) =>
      page.evaluate(() => {
        const w = window as unknown as { copied: string[] };
        w.copied = [];
        const clipboard = {
          writeText: async (text: string) => void w.copied.push(text),
          write: async () => void w.copied.push("(image)"),
        };
        Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });
      });
    const copied = (page: Page) =>
      page.evaluate(() => (window as unknown as { copied: string[] }).copied);

    // A probe's `{ "click": "menu-1" }`: the pointer reaches the block before the button, which
    // only shows while the block is hovered, as in Slack.
    it("lets a probe step reach a chart's menu button, shown on hover", async () => {
      const page = await harness.open(await chart());
      const trigger = (await page.$(CHART_TRIGGER))!;
      const reachable = () =>
        trigger.evaluate(
          (el) => getComputedStyle(el.closest(".sbk-hover-actions")!).pointerEvents !== "none",
        );
      expect(await reachable()).toBe(false);
      await reveal(trigger);
      expect(await reachable()).toBe(true);
      await trigger.click({ timeout: 2000 });
      expect(await page.$(MENU)).not.toBeNull();
    });

    // catalog/data-visualization/area-multi-series@poke-menu-1: Escape closes the menu and gives
    // the focus back to the button, which shows its "More actions" tooltip again.
    it("shows the menu button's tooltip again once Escape closes the menu", async () => {
      const page = await harness.open(await chart());
      await openMenu(page, CHART_TRIGGER);
      await page.keyboard.press("Escape");
      await settle(page);
      expect(
        await page.evaluate(() =>
          [...document.querySelectorAll(".sbk-tooltip")].map((t) => t.textContent),
        ),
      ).toEqual(["More actions"]);
    });

    it("lists Slack's chart actions, with a separator before a disabled Copy as image", async () => {
      const page = await harness.open(await chart());
      await openMenu(page, CHART_TRIGGER);
      expect(
        await page.$$eval(`${MENU} > *`, (els) =>
          els.map((el) =>
            el.matches("hr")
              ? "---"
              : `${el.textContent}${el.querySelector("svg") ? " (icon)" : ""}${
                  el.getAttribute("aria-disabled") === "true" ? " (disabled)" : ""
                }`,
          ),
        ),
      ).toEqual([
        "View as table (icon)",
        "Download chart data (icon)",
        "---",
        "Copy as image (icon) (disabled)",
      ]);
    });

    it("draws a down arrow above a line for Download chart data", async () => {
      const page = await harness.open(await chart());
      await openMenu(page, CHART_TRIGGER);
      const item = page.getByRole("menuitem", { name: "Download chart data" });
      const { PNG } = await import("pngjs");
      const png = PNG.sync.read(await item.locator("svg").screenshot());
      const red = (x: number, y: number) => png.data[(y * png.width + x) * 4]!;
      // Shaft, both sides of the arrowhead, gap and line.
      expect(red(7, 5)).toBeLessThan(150);
      expect(red(5, 8)).toBeLessThan(150);
      expect(red(9, 8)).toBeLessThan(150);
      expect(red(5, 11)).toBeGreaterThan(220);
      expect(red(5, 13)).toBeLessThan(180);
    });

    // Each row: the 15px icon 24px in and 6.5px down (Slack's 20px icon box plus 8px), the label
    // 52px in and raised 1px, as in the overflow menu.
    it("places each item's icon and label as Slack does", async () => {
      const page = await harness.open(await chart(), { viewport: WIDE });
      await openMenu(page, CHART_TRIGGER);
      const rows = await page.$$eval(`${MENU} [role="menuitem"]`, (els) =>
        els.map((el) => {
          const row = el.getBoundingClientRect();
          const icon = el.querySelector("svg")!.getBoundingClientRect();
          const label = el.querySelector(".sbk-hover-actions__label")!.getBoundingClientRect();
          return [
            icon.x - row.x,
            icon.y - row.y,
            icon.width,
            icon.height,
            label.x - row.x,
            label.y - row.y,
          ];
        }),
      );
      expect(rows).toEqual(Array(3).fill([24, 6.5, 15, 15, 52, -1]));
    });

    for (const [theme, colour] of [
      ["light", "rgb(94, 93, 96)"],
      ["dark", "rgb(154, 155, 158)"],
    ] as const) {
      it(`greys out Copy as image in ${theme} and leaves it unhighlighted`, async () => {
        const page = await harness.open(await chart("bar-multi-series", theme));
        await openMenu(page, CHART_TRIGGER);
        for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowDown");
        const item = page.locator(`${MENU} [role="menuitem"]`, { hasText: "Copy as image" });
        expect(
          await item.evaluate((el) => ({
            active: el.hasAttribute("data-active"),
            color: getComputedStyle(el).color,
            background: getComputedStyle(el).backgroundColor,
          })),
        ).toEqual({ active: true, color: colour, background: "rgba(0, 0, 0, 0)" });
      });
    }

    it("does nothing when Copy as image is chosen", async () => {
      const page = await harness.open(await chart());
      await recordClipboard(page);
      await openMenu(page, CHART_TRIGGER);
      let downloaded = false;
      page.on("download", () => (downloaded = true));
      // Playwright waits for an aria-disabled element to become enabled; click it regardless.
      await page
        .locator(`${MENU} [role="menuitem"]`, { hasText: "Copy as image" })
        .click({ force: true });
      await page.keyboard.press("Enter");
      await settle(page);
      expect({
        downloaded,
        copied: await copied(page),
        open: await page.locator(MENU).count(),
      }).toEqual({ downloaded: false, copied: [], open: 1 });
    });

    it("opens the chart's data as a table in a modal, one row per series", async () => {
      const page = await harness.open(await chart());
      await openMenu(page, CHART_TRIGGER);
      await choose(page, "View as table");
      const dialog = page.locator(DIALOG);
      expect({
        role: await dialog.getAttribute("role"),
        title: await dialog.locator("h1").textContent(),
        rows: await dialog
          .locator("tr")
          .evaluateAll((rows) =>
            rows.map((row) => [...row.children].map((cell) => cell.textContent)),
          ),
        actions: await dialog.locator(".sbk-hover-actions").count(),
        chart: await page.locator(".sbk-dataviz svg[role='img']").count(),
      }).toEqual({
        role: "dialog",
        title: "Messages sent by platform",
        rows: [
          ["Series", "Mon", "Tue", "Wed", "Thu", "Fri"],
          ["Desktop", "1500", "1400", "1700", "1600", "1280"],
          ["Mobile", "800", "750", "920", "880", "700"],
        ],
        actions: 0,
        chart: 1,
      });
    });

    it("heads a pie's table Label and Value", async () => {
      const page = await harness.open(await chart("pie-multi-segment"));
      await openMenu(page, CHART_TRIGGER);
      await choose(page, "View as table");
      expect(
        await page
          .locator(`${DIALOG} tr`)
          .evaluateAll((rows) =>
            rows.map((row) => [...row.children].map((cell) => cell.textContent)),
          ),
      ).toEqual([
        ["Label", "Value"],
        ["Free", "4200"],
        ["Pro", "2300"],
        ["Business+", "1100"],
        ["Enterprise", "480"],
      ]);
    });

    // Measured in a 1440 x 846 window: the modal fills it but for 28px on each side (at most 1280px
    // wide), its title 28px in and 20px down, the 36px close button 20px from the top and right,
    // and the table 28px in, straight under the 70px header.
    it("lays the table modal out as Slack does", async () => {
      const page = await harness.open(await chart(), { viewport: WIDE });
      await openMenu(page, CHART_TRIGGER);
      await choose(page, "View as table");
      const box = async (s: string) => {
        const b = (await page.locator(s).first().boundingBox())!;
        return [b.x, b.y, b.width, b.height].map(Math.round);
      };
      expect({
        dialog: await box(DIALOG),
        title: (await box(`${DIALOG} h1`)).slice(0, 2),
        close: await box(`${DIALOG} [aria-label="Close"]`),
        table: (await box(`${DIALOG} table`)).slice(0, 3),
      }).toEqual({
        dialog: [80, 28, 1280, 790],
        title: [108, 48],
        close: [1304, 48, 36, 36],
        table: [108, 98, 1224],
      });
    });

    for (const [theme, want] of [
      [
        "light",
        {
          background: "rgb(255, 255, 255)",
          title: "rgb(29, 28, 29)",
          close: "rgb(69, 68, 71)",
          cell: "rgb(29, 28, 29)",
          border: "rgba(94, 93, 96, 0.13)",
          dim: "rgba(0, 0, 0, 0.6)",
        },
      ],
      [
        "dark",
        {
          background: "rgb(26, 29, 33)",
          title: "rgb(209, 210, 211)",
          close: "rgb(185, 186, 189)",
          cell: "rgb(209, 210, 211)",
          border: "rgba(121, 124, 129, 0.3)",
          dim: "rgba(0, 0, 0, 0.6)",
        },
      ],
    ] as const) {
      it(`colours the table modal as Slack does in ${theme}`, async () => {
        const page = await harness.open(await chart("bar-multi-series", theme));
        await openMenu(page, CHART_TRIGGER);
        await choose(page, "View as table");
        await settle(page);
        expect(
          await page.evaluate((s) => {
            const dialog = document.querySelector(s)!;
            const c = (el: Element | null, p = "color") =>
              getComputedStyle(el!).getPropertyValue(p);
            return {
              background: c(dialog, "background-color"),
              title: c(dialog.querySelector("h1")),
              close: c(dialog.querySelector('[aria-label="Close"]')),
              cell: c(dialog.querySelector("td")),
              border: c(dialog.querySelector("td"), "border-right-color"),
              dim: getComputedStyle(dialog.parentElement!, "::before").backgroundColor,
            };
          }, DIALOG),
        ).toEqual(want);
      });
    }

    // extra/fidelity/chart-table-modal/many-items@table-focus-tab-2, and measured in a 1440-wide
    // window: Tab reaches the table's scroll container first (28px in, as wide as the table, drawn
    // with the browser's own focus outline), then the close button, and wraps.
    it("tabs through the table modal's table and close button", async () => {
      const page = await harness.open(await chart(), { viewport: WIDE });
      await openMenu(page, CHART_TRIGGER);
      await choose(page, "View as table");
      await settle(page);
      const focused = () =>
        page.evaluate(() => {
          const el = document.activeElement!;
          const r = el.getBoundingClientRect();
          return {
            name: el.getAttribute("aria-label") ?? el.getAttribute("role"),
            box: [r.x, r.y, r.width].map(Math.round),
            outline: getComputedStyle(el).outlineStyle,
          };
        });
      const order = [];
      for (const key of ["Tab", "Tab", "Tab", "Shift+Tab"]) {
        await page.keyboard.press(key);
        order.push(await focused());
      }
      const table = { name: "region", box: [108, 98, 1224], outline: "auto" };
      expect(order.map((f) => f.name)).toEqual(["region", "Close", "region", "Close"]);
      expect(order[0]).toEqual(table);
    });

    it("closes the table modal with Escape, the close button or the overlay", async () => {
      const page = await harness.open(await chart(), { viewport: WIDE });
      const results: (number | string | null)[] = [];
      for (const close of ["Escape", "button", "overlay"] as const) {
        await openMenu(page, CHART_TRIGGER);
        await choose(page, "View as table");
        await settle(page);
        if (close === "Escape") await page.keyboard.press("Escape");
        else if (close === "button") await page.click(`${DIALOG} [aria-label="Close"]`);
        else await page.mouse.click(10, 400);
        results.push(await page.locator(DIALOG).count(), await focusedLabel(page));
      }
      // Slack leaves focus on the page; this returns it to the button that opened the menu.
      expect(results).toEqual([0, "More actions", 0, "More actions", 0, "More actions"]);
    });

    it("downloads the chart's data as a TSV named after its title", async () => {
      const page = await harness.open(await chart());
      await openMenu(page, CHART_TRIGGER);
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        choose(page, "Download chart data"),
      ]);
      expect({
        name: download.suggestedFilename(),
        tsv: await Bun.file(await download.path()).text(),
      }).toEqual({
        name: "messages-sent-by-platform.tsv",
        tsv: "Series\tMon\tTue\tWed\tThu\tFri\nDesktop\t1500\t1400\t1700\t1600\t1280\nMobile\t800\t750\t920\t880\t700",
      });
    });

    it("slugs the file name as Slack does", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "data_visualization",
            title: "Q3: Revenue (USD) & more!  Ünïcode_x 2024",
            chart: {
              type: "bar",
              series: [
                {
                  name: "A",
                  data: [
                    { label: "Mon", value: 1.5 },
                    { label: "Tue", value: -2 },
                  ],
                },
              ],
              axis_config: { categories: ["Mon", "Tue"] },
            },
          },
        ],
      });
      await openMenu(page, CHART_TRIGGER);
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        choose(page, "Download chart data"),
      ]);
      expect({
        name: download.suggestedFilename(),
        tsv: await Bun.file(await download.path()).text(),
      }).toEqual({
        name: "q3-revenue-usd-more-unicode_x-2024.tsv",
        tsv: "Series\tMon\tTue\nA\t1.5\t-2",
      });
    });

    it("lists Slack's image actions, without icons", async () => {
      const page = await harness.open(image, { viewport: WIDE });
      await openMenu(page, IMAGE_TRIGGER);
      expect(
        await page.$$eval(`${MENU} [role="menuitem"]`, (els) =>
          els.map((el) => `${el.textContent}${el.querySelector("svg") ? " (icon)" : ""}`),
        ),
      ).toEqual(["Copy link", "Hide image"]);
    });

    it("copies the image's link and returns focus to the button", async () => {
      const page = await harness.open(image, { viewport: WIDE });
      await recordClipboard(page);
      await openMenu(page, IMAGE_TRIGGER);
      await choose(page, "Copy link");
      await page.waitForFunction(
        () => (window as unknown as { copied: unknown[] }).copied.length > 0,
      );
      expect({ copied: await copied(page), focus: await focusedLabel(page) }).toEqual({
        copied: [PHOTO],
        focus: "More actions",
      });
    });

    it("hides the image as its caret does, leaving focus on the caret", async () => {
      const page = await harness.open(image, { viewport: WIDE });
      await openMenu(page, IMAGE_TRIGGER);
      await choose(page, "Hide image");
      expect({
        frame: await page.locator(".sbk-image__frame").count(),
        expanded: await page.locator(".sbk-image__toggle").getAttribute("aria-expanded"),
        focus: await page.evaluate(() => document.activeElement?.className),
      }).toEqual({ frame: 0, expanded: "false", focus: "sbk-icon-button sbk-image__toggle" });
    });
  });

  // Measured in Block Kit Builder (Desktop, both themes), whose charts are ECharts. Over a bar,
  // line or area plot the pointer picks a category (the bar's band, or the nearest point): a
  // dashed #b7b9be line marks it and a tooltip lists every series' value there. A pie shows the
  // slice under the pointer. Hovered marks lift to floor(channel x 1.1) of their colour: a bar
  // chart's bars in that category, every line of a line chart, the pie's slice (which also grows
  // 5px); an area chart's lines and fills don't change. The tooltip sits 20px right of and below
  // the pointer, on the other side where it would leave the chart's 406 x 360 box.
  describe("chart hover", () => {
    const PALETTE = {
      light: {
        base: ["rgb(233, 104, 37)", "rgb(32, 162, 113)", "rgb(196, 116, 211)", "rgb(14, 157, 211)"],
        lift: ["rgb(255, 114, 40)", "rgb(35, 178, 124)", "rgb(215, 127, 232)", "rgb(15, 172, 232)"],
        tooltip: { background: "rgb(255, 255, 255)", color: "rgb(29, 28, 29)" },
      },
      dark: {
        base: ["rgb(213, 106, 55)", "rgb(37, 155, 105)", "rgb(178, 110, 195)", "rgb(22, 153, 202)"],
        lift: ["rgb(234, 116, 60)", "rgb(40, 170, 115)", "rgb(195, 121, 214)", "rgb(24, 168, 222)"],
        tooltip: { background: "rgb(26, 29, 33)", color: "rgb(248, 248, 248)" },
      },
    } as const;
    const chart = async (name: string, theme: "light" | "dark"): Promise<Mount> => ({
      ...(await fixture(`catalog/data-visualization/${name}`)),
      theme,
    });
    const paint = (page: Page, selector: string, property: "fill" | "stroke") =>
      page.$$eval(
        selector,
        (els, p) => els.map((el) => getComputedStyle(el).getPropertyValue(p)),
        property,
      );
    /** The tooltip's text, row by row: its title, then each series' name and value. */
    const tooltip = (page: Page) =>
      page.$$eval(".sbk-chart-tooltip", (tips) =>
        tips.map((tip) => ({
          title: tip.querySelector(".sbk-chart-tooltip__title")?.textContent ?? null,
          rows: [...tip.querySelectorAll(".sbk-chart-tooltip__row")].map((row) =>
            [...row.children].map((c) => c.textContent).filter(Boolean),
          ),
        })),
      );
    const visibleTooltips = (page: Page) =>
      page.$$eval(
        ".sbk-chart-tooltip",
        (tips) => tips.filter((t) => getComputedStyle(t).visibility === "visible").length,
      );
    const center = async (page: Page, selector: string, nth = 0) => {
      const box = (await page.locator(selector).nth(nth).boundingBox())!;
      // Whole pixels: Firefox and WebKit round the pointer's position.
      return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
    };

    for (const theme of ["light", "dark"] as const) {
      const { base, lift } = PALETTE[theme];
      describe(theme, () => {
        it("draws the series in Slack's colours at rest", async () => {
          const page = await harness.open(await chart("pie-multi-segment", theme));
          expect({
            slices: await paint(page, ".sbk-chart__slice", "fill"),
            legend: await page.$$eval(".sbk-dataviz__legend-dot", (dots) =>
              dots.map((d) => getComputedStyle(d).backgroundColor),
            ),
          }).toEqual({ slices: [...base], legend: [...base] });
        });

        it("lifts a bar chart's hovered category and lists its values", async () => {
          const page = await harness.open(await chart("bar-multi-series", theme));
          // Bars are in series order, then category order: Wednesday's first bar is the third.
          const at = await center(page, ".sbk-chart__bar", 2);
          await page.mouse.move(at.x, at.y);
          await settle(page);
          const bars = await paint(page, ".sbk-chart__bar", "fill");
          const pointer = await page.locator(".sbk-chart__pointer").evaluate((el) => ({
            stroke: getComputedStyle(el).stroke,
            dash: el.getAttribute("stroke-dasharray"),
            vertical: el.getAttribute("x1") === el.getAttribute("x2"),
          }));
          expect({ bars, pointer, tooltip: await tooltip(page) }).toEqual({
            bars: [
              ...[0, 1, 2, 3, 4].map((i) => (i === 2 ? lift[0] : base[0])),
              ...[0, 1, 2, 3, 4].map((i) => (i === 2 ? lift[1] : base[1])),
            ],
            pointer: { stroke: "rgb(183, 185, 190)", dash: "4 2", vertical: true },
            tooltip: [
              {
                title: "Wed",
                rows: [
                  ["Desktop", "1,700"],
                  ["Mobile", "920"],
                ],
              },
            ],
          });
        });

        it("lifts every line of a line chart and picks the nearest category", async () => {
          const page = await harness.open(await chart("line-multi-series", theme));
          const box = (await page.locator(".sbk-chart__svg").boundingBox())!;
          // Just right of the middle of the plot: Wednesday is the nearest of five categories.
          await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.9);
          await settle(page);
          expect({
            lines: await paint(page, ".sbk-chart__line", "stroke"),
            pointer: await page.locator(".sbk-chart__pointer").count(),
            title: (await tooltip(page))[0]?.title,
          }).toEqual({ lines: [lift[0], lift[1]], pointer: 1, title: "Wed" });
        });

        it("keeps an area chart's colours while it shows the pointer and tooltip", async () => {
          const page = await harness.open(await chart("area-multi-series", theme));
          const box = (await page.locator(".sbk-chart__svg").boundingBox())!;
          await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.9);
          await settle(page);
          expect({
            lines: await paint(page, ".sbk-chart__line", "stroke"),
            pointer: await page.locator(".sbk-chart__pointer").count(),
            tooltip: await tooltip(page),
          }).toEqual({
            lines: [base[0], base[1]],
            pointer: 1,
            tooltip: [
              {
                title: "Wed",
                rows: [
                  ["Desktop", "3,400"],
                  ["Mobile", "1,700"],
                ],
              },
            ],
          });
        });

        it("lifts and grows the hovered pie slice and names it", async () => {
          const page = await harness.open(await chart("pie-multi-segment", theme));
          const before = (await page.locator(".sbk-chart__slice").first().boundingBox())!;
          const at = await center(page, ".sbk-chart__slice");
          await page.mouse.move(at.x, at.y);
          const after = (await page.locator(".sbk-chart__slice[data-hovered]").boundingBox())!;
          // The pie is drawn at its own size (radius 144) in a plot as wide as the card.
          expect({
            fills: await paint(page, ".sbk-chart__slice:not([data-hovered])", "fill"),
            hovered: await paint(page, ".sbk-chart__slice[data-hovered]", "fill"),
            grows: Math.round(after.height - before.height),
            tooltip: await tooltip(page),
          }).toEqual({
            fills: [base[1], base[2], base[3]],
            hovered: [lift[0]],
            grows: 10,
            tooltip: [{ title: null, rows: [["Free", "4,200"]] }],
          });
        });

        it("draws the tooltip on Slack's surface, 20px right of and below the pointer", async () => {
          const page = await harness.open(await chart("bar-multi-series", theme));
          const at = await center(page, ".sbk-chart__bar", 0);
          await page.mouse.move(at.x, at.y);
          const tip = page.locator(".sbk-chart-tooltip");
          const box = (await tip.boundingBox())!;
          const surface = await tip.evaluate((el) => {
            const s = getComputedStyle(el);
            return {
              background: s.backgroundColor,
              color: s.color,
              shadow: s.boxShadow,
              radius: s.borderTopLeftRadius,
              padding: s.paddingTop,
              font: s.fontSize,
            };
          });
          expect({
            surface,
            left: Math.round(box.x - at.x),
            top: Math.round(box.y - at.y),
          }).toEqual({
            surface: {
              ...PALETTE[theme].tooltip,
              shadow: "rgba(0, 0, 0, 0.2) 1px 2px 10px 0px",
              radius: "4px",
              padding: "10px",
              font: "13px",
            },
            left: 20,
            top: 20,
          });
        });

        it("opens the tooltip left of the pointer near the chart's right edge", async () => {
          const page = await harness.open(await chart("bar-multi-series", theme));
          // Friday's second bar, at the plot's right edge.
          const at = await center(page, ".sbk-chart__bar", 9);
          await page.mouse.move(at.x, at.y);
          const box = (await page.locator(".sbk-chart-tooltip").boundingBox())!;
          expect(Math.round(at.x - (box.x + box.width))).toBe(20);
        });

        it("clears the hover when the pointer leaves the chart", async () => {
          const page = await harness.open(await chart("bar-multi-series", theme));
          const at = await center(page, ".sbk-chart__bar", 2);
          await page.mouse.move(at.x, at.y);
          await page.mouse.move(5, 5);
          // The tooltip fades out (0.2s) rather than vanish.
          await page.waitForTimeout(300);
          expect({
            bars: await paint(page, ".sbk-chart__bar", "fill"),
            pointer: await page.locator(".sbk-chart__pointer").count(),
            tooltip: await visibleTooltips(page),
          }).toEqual({
            bars: [...Array(5).fill(base[0]), ...Array(5).fill(base[1])],
            pointer: 0,
            tooltip: 0,
          });
        });
      });
    }
  });

  // Slack's charts are ECharts, whose tooltip shows at once the first time (see "draws the tooltip
  // on Slack's surface" above), then follows the pointer with a 0.4s slide and shows and hides with a 0.2s fade (cubic-bezier(0.23, 1, 0.32, 1)). Hidden
  // for more than 500ms, it comes back with the fade only, where the pointer is.
  describe("chart tooltip motion", () => {
    const EASE = "cubic-bezier(0.23, 1, 0.32, 1)";
    const motion = (page: Page) =>
      page.locator(".sbk-chart-tooltip").evaluate((el) => {
        const s = getComputedStyle(el);
        return {
          property: s.transitionProperty,
          duration: s.transitionDuration,
          ease: s.transitionTimingFunction,
        };
      });
    const bars = async (options?: { reducedMotion?: boolean }) => {
      const page = await harness.open(
        await fixture("catalog/data-visualization/bar-multi-series"),
        options,
      );
      const at = async (nth: number) => {
        const box = (await page.locator(".sbk-chart__bar").nth(nth).boundingBox())!;
        return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
      };
      // Moves the pointer over a bar and waits for the tooltip to be there. React draws it a moment
      // after the move; on a busy machine a next move that takes the pointer off the chart can come
      // first, and then the tooltip never appears.
      const hover = async (nth: number) => {
        const { x, y } = await at(nth);
        await page.mouse.move(x, y);
        await page
          .locator(".sbk-chart-tooltip--open.sbk-chart-tooltip--animated")
          .waitFor({ state: "attached" });
      };
      return { page, hover };
    };

    it("slides the tooltip after the pointer and fades it, with ECharts' timing", async () => {
      const { page, hover } = await bars();
      await hover(0);
      await hover(2);
      expect(await motion(page)).toEqual({
        property: "opacity, visibility, transform",
        duration: "0.2s, 0.2s, 0.4s",
        ease: `${EASE}, ${EASE}, ${EASE}`,
      });
    });

    it("fades the tooltip out when the pointer leaves", async () => {
      const { page, hover } = await bars();
      await hover(0);
      await hover(2);
      const tip = page.locator(".sbk-chart-tooltip");
      // Recorded in the page: read afterwards, the fade could be over before a busy machine asks.
      await tip.evaluate((el) => {
        el.addEventListener("transitionrun", (e) => {
          if ((e as TransitionEvent).propertyName === "opacity") el.setAttribute("data-faded", "");
        });
      });
      await page.mouse.move(5, 5);
      // Leaving starts the fade; once it's done the tooltip is hidden.
      await tip.waitFor({ state: "hidden" });
      expect(await tip.getAttribute("data-faded")).toBe("");
    });

    it("brings the tooltip back with the fade only after a long hide", async () => {
      const { page, hover } = await bars();
      await hover(0);
      await page.mouse.move(5, 5);
      // The 500ms count starts once the tooltip has closed, which a busy browser can take a while
      // to get to: wait for that, then well past it.
      await page
        .locator(".sbk-chart-tooltip:not(.sbk-chart-tooltip--open)")
        .waitFor({ state: "attached" });
      await page.waitForTimeout(1000);
      await hover(4);
      expect(await motion(page)).toEqual({
        property: "opacity, visibility",
        duration: "0.2s, 0.2s",
        ease: `${EASE}, ${EASE}`,
      });
    });

    it("keeps the tooltip from sliding when motion is reduced", async () => {
      const { page, hover } = await bars({ reducedMotion: true });
      await hover(0);
      await hover(2);
      expect((await motion(page)).property).toBe("opacity, visibility");
    });
  });

  // Measured in Block Kit Builder: a datetimepicker is a date field and a time field, each with its
  // own popover.
  describe("datetime picker", () => {
    const picker = (initial?: number): Mount => ({
      blocks: [
        {
          type: "actions",
          elements: [
            {
              type: "datetimepicker",
              action_id: "dt",
              ...(initial === undefined ? {} : { initial_date_time: initial }),
            },
          ],
        },
      ],
    });
    const DATE = ".sbk-datetimepicker .sbk-datepicker__input";
    const TIME = ".sbk-datetimepicker__control--time";
    const box = async (page: Page, selector: string) =>
      (await page.locator(selector).first().boundingBox())!;

    // Only the time field is a `c-select_input`: the date field's chevron is a button of its own, in
    // the secondary color (contexts/datetimepicker/actions, @dark).
    for (const [theme, time, date] of [
      ["light", TEXT, CONTENT_SEC],
      ["dark", "rgb(248, 248, 248)", "rgb(185, 186, 189)"],
    ] as const) {
      it(`draws the time chevron in the text color and the date one in gray in ${theme}`, async () => {
        const page = await harness.open({ ...picker(), theme });
        expect([
          (await style(page, ".sbk-datetimepicker__chevron")).color,
          (await style(page, ".sbk-datetimepicker .sbk-datepicker__chevron")).color,
        ]).toEqual([time, date]);
      });
    }

    it("shows Slack's placeholders, Select a date and Time", async () => {
      const page = await harness.open(picker());
      const texts = await page.evaluate(() => [
        (document.querySelector(".sbk-datetimepicker .sbk-datepicker__input") as HTMLInputElement)
          ?.placeholder,
        (document.querySelector(".sbk-datetimepicker__control--time input") as HTMLInputElement)
          ?.placeholder,
      ]);
      expect(texts).toEqual(["Select a date", "Time"]);
    });

    // extra/fidelity/datetimepicker/empty: Slack's time input is as tall as its field. Shorter and
    // centered, it starts on a quarter pixel and draws "Time" a pixel too high.
    it("fills the time field with its input, so the placeholder sits on whole pixels", async () => {
      const page = await harness.open(picker());
      const input = await page.locator(`${TIME} input`).evaluate((el) => {
        const field = el.parentElement!;
        const { paddingTop, paddingBottom } = getComputedStyle(field);
        const f = field.getBoundingClientRect();
        const i = el.getBoundingClientRect();
        return {
          above: i.top - f.top - field.clientTop - parseFloat(paddingTop),
          below: f.bottom - i.bottom - field.clientTop - parseFloat(paddingBottom),
        };
      });
      expect(input).toEqual({ above: 0, below: 0 });
    });

    it("opens the datepicker's 348 x 372 calendar from the date field, with no Apply", async () => {
      // A datetimepicker can't be a section accessory, so give the field room on its left for a
      // calendar aligned to its right edge; otherwise it would shift inside the window.
      const page = await harness.open(picker(), { viewport: { width: 1000, height: 700 } });
      await page.addStyleTag({ content: "#sbk-render { margin-left: 300px; }" });
      await page.click(DATE);
      await settle(page);
      const field = await box(page, DATE);
      const popup = await box(page, ".sbk-datepicker__popup");
      expect({
        size: [popup.width, popup.height],
        right: Math.round(popup.x + popup.width - (field.x + field.width)),
        gap: Math.round(popup.y) - Math.round(field.y + field.height),
        apply: await page.getByText("Apply").count(),
      }).toEqual({ size: [348, 372], right: -4, gap: -4, apply: 0 });
    });

    it("opens a 230px hourly list from the time field, 12px to its left", async () => {
      const page = await harness.open(picker());
      await page.click(TIME);
      await settle(page);
      const field = await box(page, TIME);
      const menu = await box(page, ".sbk-timepicker__menu");
      expect({
        size: [menu.width, menu.height],
        left: Math.round(menu.x - field.x),
        gap: Math.round(menu.y) - Math.round(field.y + field.height),
        first: await page.locator(".sbk-timepicker__option").first().textContent(),
      }).toEqual({ size: [230, 264], left: -12, gap: -4, first: "12:00 AM" });
    });

    it("leads the time list with a grey Clear selection once a value is chosen", async () => {
      // 2026-01-01 10:00 UTC
      const page = await harness.open(picker(1_767_261_600));
      await page.click(TIME);
      await settle(page);
      const first = page.locator(".sbk-timepicker__option").first();
      expect([
        await first.textContent(),
        await first.evaluate((el) => getComputedStyle(el).color),
      ]).toEqual(["Clear selection", "rgb(69, 68, 71)"]);
    });

    // contexts/datetimepicker/modal-input@submit: Slack opens the time list scrolled so the chosen
    // time, highlighted, sits above the list's 12px bottom padding (scrollTop 96 for 11:00 AM,
    // where flush with the edge would be 84), and keeps that gap as ArrowDown moves on.
    // Slack scrolls the chosen time into view with the list's bottom padding below it, without
    // highlighting it (contexts/datetimepicker/modal-input@submit, scrollTop 96).
    it("keeps the list's bottom padding below the chosen time", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "input",
            label: plain("Label"),
            element: { type: "datetimepicker", action_id: "dt", initial_date_time: 1767261600 },
          },
        ],
      });
      const gap = () =>
        page.evaluate(() => {
          const list = document.querySelector(".sbk-timepicker__menu")!.getBoundingClientRect();
          const row = document.querySelector('.sbk-timepicker__option[aria-selected="true"]')!;
          return Math.round(list.bottom - row.getBoundingClientRect().bottom);
        });
      await page.click(TIME);
      await settle(page);
      expect(await gap()).toBe(12);
    });

    it("fills the time and sends the action as soon as a day is picked", async () => {
      const page = await harness.open(picker());
      await page.click(DATE);
      await page.locator(".sbk-calendar__cell:not(.sbk-calendar__cell--empty)").nth(14).click();
      await settle(page);
      const time = await page.locator(".sbk-datetimepicker__content-text").textContent();
      expect(time).toMatch(/^\d{1,2}:\d{2} [AP]M$/);
      expect(await page.locator(".sbk-datepicker__popup").count()).toBe(0);
    });
  });

  describe("datepicker calendar", () => {
    const datepicker: Mount = {
      blocks: [
        {
          type: "actions",
          elements: [{ type: "datepicker", action_id: "d", initial_date: "1990-04-28" }],
        },
      ],
    };

    const optionalInput: Mount = {
      blocks: [
        {
          type: "input",
          optional: true,
          label: plain("Due"),
          element: { type: "datepicker", action_id: "d", initial_date: "1990-04-28" },
        },
      ],
    };
    const POPUP = ".sbk-datepicker__popup";
    const DAY = (n: number) =>
      `.sbk-calendar__cell[data-date="1990-04-${String(n).padStart(2, "0")}"]`;
    const NAV = ".sbk-calendar__nav";

    // From the open-calendar references: Slack's weekday cells start at 24.5px into the popup, in a
    // 29.5625px row whose 13px labels sit on a 19.5px line, and the first week's day buttons
    // start at 101.5px: rendered, the reference's buttons sit 29.5px below the weekday row's top
    // (extra/fidelity/datepicker/empty@open), so the grid lines fall on whole pixels.
    it("places the weekday row and the first week as Slack does", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      const geometry = await page.evaluate(() => {
        const popup = document.querySelector(".sbk-datepicker__popup")!.getBoundingClientRect();
        const weekday = document.querySelector(".sbk-calendar__weekdays > *")!;
        const cell = weekday.getBoundingClientRect();
        const day = document
          .querySelector(".sbk-calendar__cell:not(.sbk-calendar__cell--empty)")!
          .getBoundingClientRect();
        return {
          weekdayLeft: cell.x - popup.x,
          weekdayLineHeight: parseFloat(getComputedStyle(weekday).lineHeight),
          firstDayTop: day.y - popup.y,
        };
      });
      // Engines round sub-pixel layout differently (Firefox works in 1/60px), so compare to a few
      // hundredths of a pixel.
      expect(geometry.weekdayLeft).toBe(24.5);
      expect(geometry.weekdayLineHeight).toBeCloseTo(19.5, 2);
      expect(geometry.firstDayTop).toBeCloseTo(101.5, 1);
    });

    // contexts/datetimepicker/actions@open: Slack's day buttons set their digits on an 18.75px
    // line in a 20px content box, and its Clear selection on a 22.5px line. A 20px line puts every
    // digit 0.375px lower, and a `normal` one (a `font` shorthand resets it) moves Clear selection.
    it("sets the day numbers and Clear selection on Slack's line heights", async () => {
      const page = await harness.open(optionalInput);
      await page.click(".sbk-datepicker__input");
      const [day, clear] = await page.evaluate(
        (selectors) =>
          selectors.map((s) => getComputedStyle(document.querySelector(s)!).lineHeight),
        [DAY(28), ".sbk-calendar__clear"],
      );
      expect([day, clear]).toEqual(["18.75px", "22.5px"]);
    });

    // contexts/datepicker/actions@open: Slack's calendar is a popover holding a month grid, not a
    // dialog. Our rows and gridcells are `display: contents`, which every engine must still expose.
    it("exposes the month as a grid of gridcells, and the arrows still cross weeks", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      const grid = page.getByRole("grid", { name: "April 1990" });
      expect([
        await page.getByRole("dialog").count(),
        await grid.getByRole("columnheader").count(),
        await grid.getByRole("row").count(),
        await grid.getByRole("gridcell", { selected: true }).textContent(),
      ]).toEqual([0, 7, 6, "28"]);
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowUp");
      expect(await page.evaluate(() => document.activeElement?.getAttribute("data-date"))).toBe(
        "1990-04-21",
      );
    });

    it("opens over the field's bottom edge with its right edge on the field's", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "section",
            text: plain("Pick a date"),
            accessory: { type: "datepicker", action_id: "d", initial_date: "1990-04-28" },
          },
        ],
      });
      await page.click(".sbk-datepicker__input");
      const field = (await page.locator(".sbk-datepicker").boundingBox())!;
      const popup = (await page.locator(POPUP).boundingBox())!;
      expect({
        right: Math.round(popup.x + popup.width - (field.x + field.width)),
        gap: Math.round(popup.y) - Math.round(field.y + field.height),
      }).toEqual({ right: 0, gap: -4 });
    });

    // contexts/datepicker/{modal-input,home}@open: the medium field (modals, App Home) opens
    // Slack's dropdown with its right edge 4px inside the field's, where the small one lines up.
    it("opens 4px inside a medium field's right edge, in a modal", async () => {
      const page = await harness.open({
        view: {
          type: "modal",
          title: plain("Picker"),
          blocks: [
            {
              type: "input",
              label: plain("Label"),
              element: { type: "datepicker", action_id: "d", initial_date: "1990-04-28" },
            },
          ],
        },
      });
      await page.click(".sbk-datepicker__input");
      const field = (await page.locator(".sbk-datepicker").boundingBox())!;
      const popup = (await page.locator(POPUP).boundingBox())!;
      expect({
        right: Math.round(popup.x + popup.width - (field.x + field.width)),
        gap: Math.round(popup.y) - Math.round(field.y + field.height),
      }).toEqual({ right: -4, gap: -4 });
    });

    // Slack's calendar keeps room for six weeks (`min-height: 340px`), so a five-week month like
    // April 1990 opens at the same 348 x 372 as any other.
    it("opens at Slack's 348 x 372, with room for six weeks", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      const popup = (await page.locator(POPUP).boundingBox())!;
      expect([popup.width, popup.height]).toEqual([348, 372]);
    });

    it("adds Slack's 45px Clear selection footer in an optional input", async () => {
      const page = await harness.open(optionalInput);
      await page.click(".sbk-datepicker__input");
      const popup = (await page.locator(POPUP).boundingBox())!;
      expect([popup.width, popup.height]).toEqual([348, 417]);
    });

    it("lays out the header like Slack: year and month buttons around a centred month", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      const boxes = await page.evaluate(() => {
        const popup = document.querySelector(".sbk-datepicker__popup")!.getBoundingClientRect();
        const header = [...document.querySelector(".sbk-calendar__header")!.children];
        return header.map((el) => {
          const r = el.getBoundingClientRect();
          return [r.x - popup.x, r.y - popup.y, r.width, r.height].map(Math.round);
        });
      });
      expect(boxes).toEqual([
        [24, 24, 32, 32],
        [56, 24, 32, 32],
        [88, 29, 172, 23],
        [260, 24, 32, 32],
        [292, 24, 32, 32],
      ]);
    });

    it("heads the week with Slack's bold 13px day names", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      const s = await page
        .locator(".sbk-calendar__weekdays > *")
        .first()
        .evaluate((el) => {
          const c = getComputedStyle(el);
          return [c.fontSize, c.fontWeight, c.color];
        });
      expect(s).toEqual(["13px", "700", "rgb(69, 68, 71)"]);
    });

    /** The cell's border and fill, as Slack's stylesheet resolves them. */
    const cell = (page: Page, selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((el) => {
          const c = getComputedStyle(el);
          return { border: c.borderTopColor, fill: c.backgroundColor, text: c.color };
        });
    const GRID = "rgb(221, 221, 221)";
    const WASH = "rgba(29, 155, 209, 0.2)";
    const WASH_BORDER = "rgba(29, 155, 209, 0.3)";

    it("draws a day at rest with Slack's grey grid line", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      await page.mouse.move(790, 690);
      await settle(page);
      expect((await cell(page, DAY(10))).border).toBe(GRID);
    });

    // extra/fidelity/datepicker/empty@open: the day an empty calendar opens on (today, Slack's
    // `--is_active` tab stop) keeps the grey grid line and no wash until it's hovered or focused.
    it("draws the day it opens on like any other until it's hovered or focused", async () => {
      const page = await harness.open({
        blocks: [{ type: "actions", elements: [{ type: "datepicker", action_id: "d" }] }],
      });
      await page.click(".sbk-datepicker__input");
      await page.mouse.move(790, 690);
      await settle(page);
      const look = async (selector: string) => {
        const { border, fill } = await cell(page, selector);
        return { border, fill };
      };
      expect(await look(".sbk-calendar__cell--active")).toEqual({
        border: GRID,
        fill: (
          await look(
            ".sbk-calendar__cell:not(.sbk-calendar__cell--empty, .sbk-calendar__cell--active)",
          )
        ).fill,
      });
    });

    it("washes a hovered day light blue", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      await page.hover(DAY(10));
      await settle(page);
      expect(await cell(page, DAY(10))).toEqual({ border: WASH_BORDER, fill: WASH, text: TEXT });
    });

    it("keeps the grid line on the selected day and fills it Slack's blue", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      await page.mouse.move(790, 690);
      await settle(page);
      const s = await page.locator(DAY(28)).evaluate((el) => {
        const c = getComputedStyle(el);
        return [c.borderTopColor, c.backgroundColor, c.color, c.borderTopLeftRadius];
      });
      expect(s).toEqual([GRID, BLUE, "rgb(255, 255, 255)", "4px"]);
    });

    it("tints the selected day's border, not its fill, under the pointer", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      await page.hover(DAY(28));
      await settle(page);
      expect(await cell(page, DAY(28))).toEqual({
        border: WASH_BORDER,
        fill: BLUE,
        text: "rgb(255, 255, 255)",
      });
    });

    // Measured in Block Kit Builder: Slack's keyboard-focused day also carries the focus ring.
    it("rings a keyboard-focused day with Slack's focus ring", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      await page.mouse.move(790, 690);
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowLeft");
      await settle(page);
      expect((await style(page, DAY(27))).boxShadow.startsWith(`${BLUE} 0px 0px 0px 1px`)).toBe(
        true,
      );
    });

    // Slack's `c-date_picker__select_btn`: a 28px "Open calendar" button over the field's right
    // end, next in the tab order, that opens the calendar on the selected day.
    it("opens from its own 28px Open calendar button, reached with Tab", async () => {
      const page = await harness.open(datepicker);
      const toggle = page.getByRole("button", { name: "Open calendar" });
      const [field, button] = await Promise.all([
        page.locator(".sbk-datepicker__input").boundingBox(),
        toggle.boundingBox(),
      ]);
      expect([
        button?.width,
        button?.height,
        Math.round(field!.x + field!.width - (button!.x + button!.width)),
      ]).toEqual([28, 28, 0]);
      await page.click(".sbk-datepicker__input");
      await page.keyboard.press("Escape");
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe(
        "Open calendar",
      );
      await page.keyboard.press("Enter");
      expect(await focused(page)).toBe("28");
    });

    // Measured in Block Kit Builder: typed dates are taken on Enter (the calendar stays open) or as
    // focus leaves the field, and shown in the field's format afterwards.
    it("takes a typed date, then shows it in the field's format", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      await page.locator(".sbk-datepicker__input").fill("May 3, 1990");
      await page.keyboard.press("Enter");
      expect(await page.locator(".sbk-datepicker__popup").count()).toBe(1);
      await page.keyboard.press("Escape");
      expect(await page.locator(".sbk-datepicker__input").inputValue()).toBe("05/03/1990");
    });

    it("shows a keyboard-focused day like a hovered one", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      await page.mouse.move(790, 690);
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowLeft");
      await settle(page);
      expect(await cell(page, DAY(27))).toEqual({ border: WASH_BORDER, fill: WASH, text: TEXT });
    });

    it("rounds the grid's outer corners", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      const radii = await page.evaluate(() =>
        ["1990-04-01", "1990-04-07", "1990-04-29", "1990-04-28"].map((d) => {
          const c = getComputedStyle(document.querySelector(`[data-date="${d}"]`)!);
          return [
            c.borderTopLeftRadius,
            c.borderTopRightRadius,
            c.borderBottomLeftRadius,
            c.borderBottomRightRadius,
          ].join(" ");
        }),
      );
      // April 1990 starts on a Sunday and ends on Monday the 30th: the 1st is the grid's top-left,
      // the 7th its top-right, the 29th its bottom-left and the 30th the month's end.
      expect(radii[0]).toBe("4px 0px 0px 0px");
      expect(radii[1]).toBe("0px 4px 0px 0px");
      expect(radii[2]).toBe("0px 0px 4px 0px");
    });

    it("gives the header buttons Slack's hover wash and blue press, with no transition", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      const nav = page.locator(NAV).first();
      expect(await nav.evaluate((el) => getComputedStyle(el).transitionDuration)).toBe("0s");
      await nav.hover();
      await settle(page);
      expect(await nav.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
        "rgba(29, 155, 209, 0.1)",
      );
      await page.mouse.down();
      const pressed = await nav.evaluate((el) => {
        const c = getComputedStyle(el);
        return [c.backgroundColor, c.color];
      });
      await page.mouse.up();
      expect(pressed).toEqual([BLUE, "rgb(255, 255, 255)"]);
    });

    it("turns Clear selection blue under the pointer", async () => {
      const page = await harness.open(optionalInput);
      await page.click(".sbk-datepicker__input");
      await page.hover(".sbk-calendar__clear");
      await settle(page);
      expect(
        await page.locator(".sbk-calendar__clear").evaluate((el) => getComputedStyle(el).color),
      ).toBe(BLUE);
    });

    // contexts/datepicker/actions@keyboard: a press opens Slack's calendar with focus left in the
    // field. ArrowDown moves ours into the calendar.
    it("leaves focus in the field on a press; ArrowDown moves to the selected day", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      expect(await page.evaluate(() => document.activeElement?.className)).toContain(
        "sbk-datepicker__input",
      );
      await page.keyboard.press("ArrowDown");
      expect(await focused(page)).toBe("28");
      await page.keyboard.press("ArrowDown");
      expect(await focused(page)).toBe("5");
      expect(await page.locator(".sbk-calendar__label").textContent()).toBe("May 1990");
      await page.keyboard.press("ArrowLeft");
      expect(await focused(page)).toBe("4");
    });

    it("picks with Enter and Escape closes, both returning focus to the field", async () => {
      const page = await harness.open(datepicker);
      await page.click(".sbk-datepicker__input");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("Enter");
      expect(await page.locator(".sbk-datepicker__input").inputValue()).toBe("04/29/1990");
      expect(await page.locator(".sbk-datepicker__popup").count()).toBe(0);
      expect(await page.evaluate(() => document.activeElement?.className)).toContain(
        "sbk-datepicker__input",
      );

      await page.click(".sbk-datepicker__input");
      await page.keyboard.press("Escape");
      expect(await page.locator(".sbk-datepicker__popup").count()).toBe(0);
      expect(await page.evaluate(() => document.activeElement?.className)).toContain(
        "sbk-datepicker__input",
      );
    });
  });

  describe("calendar arrow drawings", () => {
    // The calendar header's arrows: our own drawings, tuned against Slack's pixels, round-capped
    // chevrons in a 20-unit box drawn at 20px (a year is two). Each lists points that must land on
    // its stroke and points that must miss it, in its own coordinates: on the stroke, 0.06 inside
    // and outside its edges, inside and past its round caps, beside a cap where a square one would
    // reach, either side of each apex's round edge, and past it where a mitred one would reach.
    const PROBES: Record<string, [hits: string, misses: string]> = {
      "Previous year": [
        "10.28,2.42 10.74,1.96 10.28,17.58 10.74,18.04 6.56,6.21 6.05,5.71 7.07,6.71 6.56,13.79 6.05,14.29 7.07,13.29 2.15,10 16.48,2.42 16.94,1.96 16.48,17.58 16.94,18.04 12.76,6.21 12.25,5.71 13.27,6.71 12.76,13.79 12.25,14.29 13.27,13.29 8.35,10",
        "10.89,1.8 11.17,2.41 10.89,18.2 10.27,18.47 5.97,5.63 7.15,6.79 5.97,14.37 7.15,13.21 1.99,10 1.87,10 17.09,1.8 17.37,2.41 17.09,18.2 16.47,18.47 12.17,5.63 13.35,6.79 12.17,14.37 13.35,13.21 8.19,10 8.07,10",
      ],
      "Previous month": [
        "13.74,2.38 14.19,1.93 13.74,17.62 14.19,18.07 9.93,6.19 9.44,5.7 10.42,6.68 9.93,13.81 9.44,14.3 10.42,13.32 5.45,10",
        "14.34,1.78 14.61,2.38 14.34,18.22 13.74,18.49 9.35,5.61 10.51,6.77 9.35,14.39 10.51,13.23 5.29,10 5.17,10",
      ],
      "Next month": [
        "6.26,2.38 5.81,1.93 6.26,17.62 5.81,18.07 10.07,6.19 9.58,6.68 10.56,5.7 10.07,13.81 9.58,13.32 10.56,14.3 14.56,10",
        "5.66,1.78 6.26,1.51 5.66,18.22 5.39,17.62 9.49,6.77 10.65,5.61 9.49,13.23 10.65,14.39 14.71,10 14.84,10",
      ],
      "Next year": [
        "9.72,2.42 9.26,1.96 9.72,17.58 9.26,18.04 13.44,6.21 12.93,6.71 13.95,5.71 13.44,13.79 12.93,13.29 13.95,14.29 17.85,10 3.52,2.42 3.06,1.96 3.52,17.58 3.06,18.04 7.24,6.21 6.73,6.71 7.75,5.71 7.24,13.79 6.73,13.29 7.75,14.29 11.65,10",
        "9.11,1.8 9.73,1.53 9.11,18.2 8.83,17.59 12.85,6.79 14.03,5.63 12.85,13.21 14.03,14.37 18.01,10 18.13,10 2.91,1.8 3.53,1.53 2.91,18.2 2.63,17.59 6.65,6.79 7.83,5.63 6.65,13.21 7.83,14.37 11.81,10 11.93,10",
      ],
    };
    const calendar = async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "actions",
            elements: [{ type: "datepicker", action_id: "d", initial_date: "1990-04-28" }],
          },
        ],
      });
      await page.click(".sbk-datepicker__input");
      await page.locator(".sbk-calendar__nav").first().waitFor();
      return page;
    };

    it("puts each arrow's strokes, caps and apex where they were tuned", async () => {
      const page = await calendar();
      const misses = await page.evaluate((probes) => {
        const wrong: string[] = [];
        for (const [name, [hits, misses]] of Object.entries(probes)) {
          const svg = document.querySelector(`.sbk-calendar__nav[aria-label="${name}"] svg`)!;
          const drawn = [...svg.querySelectorAll<SVGGeometryElement>("path, circle, rect")];
          if (drawn.length !== 1) wrong.push(`${name}: ${drawn.length} shapes`);
          const path = drawn[0]!;
          for (const [list, want] of [
            [hits, true],
            [misses, false],
          ] as const) {
            for (const point of list.split(" ")) {
              const [x, y] = point.split(",").map(Number);
              if (path.isPointInStroke(new DOMPoint(x!, y!)) !== want) {
                wrong.push(`${name} ${point} ${want ? "missed" : "hit"}`);
              }
            }
          }
        }
        return wrong;
      }, PROBES);
      expect(misses).toEqual([]);
    });

    // Geometry can't see paint. Each arrow is a 20px box at a pixel per unit, stroked in its
    // button's text color, round-capped and round-joined, unfilled, opaque and visible.
    it("paints each arrow in its button's text color, 20px square", async () => {
      const page = await calendar();
      const paint = await page.evaluate(
        (names) =>
          names.map((name) => {
            const svg = document.querySelector<SVGSVGElement>(
              `.sbk-calendar__nav[aria-label="${name}"] svg`,
            )!;
            const box = svg.getBoundingClientRect();
            const units = svg.getScreenCTM()!;
            const color = getComputedStyle(svg).color;
            const path = svg.querySelector("path")!;
            const s = getComputedStyle(path);
            let opacity = 1;
            for (let e: Element | null = path; e && e !== svg.parentElement; e = e.parentElement) {
              opacity *= Number(getComputedStyle(e).opacity);
            }
            return {
              name,
              color,
              size: [box.width, box.height],
              scale: [units.a, units.d].map((v) => Math.round(v * 1000) / 1000),
              hidden: svg.getAttribute("aria-hidden"),
              stroke: [s.stroke === color, s.strokeOpacity, s.strokeLinecap, s.strokeLinejoin],
              fill: s.fill,
              shown: [s.visibility, opacity],
            };
          }),
        Object.keys(PROBES),
      );
      expect(paint).toEqual(
        Object.keys(PROBES).map((name) => ({
          name,
          color: "rgb(29, 28, 29)",
          size: [20, 20],
          scale: [1, 1],
          hidden: "true",
          stroke: [true, "1", "round", "round"],
          fill: "none",
          shown: ["visible", 1],
        })),
      );
    });
  });

  describe("rich text input", () => {
    const composer: Mount = {
      view: {
        type: "modal",
        title: plain("New entry"),
        blocks: [
          {
            type: "input",
            block_id: "summary",
            label: plain("Summary"),
            element: {
              type: "rich_text_input",
              action_id: "a",
              placeholder: plain("Write something"),
            },
          },
        ],
      },
    };
    const TOOL = ".sbk-rich-text-input__tool";
    const AA = ".sbk-rich-text-input__action--formatting";

    // The style isolation in base.css reverts every property, and WebKit makes `contenteditable`
    // editable through `-webkit-user-modify`, which `revert` would undo.
    it("takes focus and the text typed into it", async () => {
      const page = await harness.open(composer);
      const editor = page.locator(".sbk-rich-text-input__editor");
      await editor.click();
      await page.keyboard.type("Hello");
      expect(await editor.textContent()).toBe("Hello");
    });

    it("dims the formatting buttons until the editor has focus", async () => {
      const page = await harness.open(composer);
      await settle(page);
      expect((await style(page, TOOL)).opacity).toBe("0.3");
      await page.click(".sbk-rich-text-input__editor");
      await settle(page);
      expect((await style(page, TOOL)).opacity).toBe("1");
    });

    it("hides and shows the formatting bar with Aa, underlining Aa while it shows", async () => {
      const page = await harness.open(composer);
      const underline = () =>
        page.locator(AA).evaluate((el) => {
          const after = getComputedStyle(el, "::after");
          return after.content === "none" ? "none" : `${after.width} x ${after.height}`;
        });
      expect(await page.locator(".sbk-rich-text-input__toolbar").count()).toBe(1);
      expect(await underline()).toBe("21px x 1.5px");

      await page.click(AA);
      expect(await page.locator(".sbk-rich-text-input__toolbar").count()).toBe(0);
      expect(await underline()).toBe("none");

      await page.click(AA);
      expect(await page.locator(".sbk-rich-text-input__toolbar").count()).toBe(1);
      expect(await underline()).toBe("21px x 1.5px");
    });
  });

  describe("rich text toolbar drawings", () => {
    // The formatting bar's and the composer row's glyphs: our own drawings, tuned against Slack's
    // pixels, in a 20-unit box drawn at 18px. Each shape lists points that must land on it and
    // points that must miss it, in its own coordinates: on each stroke, 0.06 inside and outside its
    // edges, inside and past its round caps, beside a cap where a square one would reach, on either
    // side of each join's round edge, and past its sharp joins where a mitred one would reach. "s"
    // shapes are stroked, "f" shapes filled.
    const PROBES: Record<string, [kind: "s" | "f", hits: string, misses: string][]> = {
      Bold: [
        [
          "s",
          "7.61,2.83 7.61,3.97 7.61,1.69 13.4,6.42 12.26,6.42 14.54,6.42 7.61,10 7.61,8.86 7.61,11.14 5.22,6.42 6.36,6.42 4.08,6.42 4.43,10.79 4.43,2.04 8.39,10 8.39,11.14 8.39,8.86 15.05,13.48 13.91,13.48 16.19,13.48 8.39,16.96 8.39,15.82 8.39,18.1 5.22,13.48 6.36,13.48 4.08,13.48 4.43,17.75 4.43,9.21",
          "7.61,4.09 7.61,1.57 12.14,6.42 14.66,6.42 7.61,8.74 7.61,11.26 6.48,6.42 3.96,6.42 4.31,1.92 4.23,1.84 8.39,11.26 8.39,8.74 13.79,13.48 16.31,13.48 8.39,15.7 8.39,18.22 6.48,13.48 3.96,13.48 4.31,17.87 4.23,17.95",
        ],
      ],
      Italic: [
        [
          "s",
          "7.88,2.77 7.05,2.77 15.06,2.77 15.89,2.77 11.47,2.77 11.47,3.66 11.47,1.88 4.9,17.2 4.07,17.2 12.07,17.2 12.9,17.2 8.48,17.2 8.48,18.09 8.48,16.31 11.47,2.77 11.63,1.96 8.55,17.2 8.39,18.01 10.01,9.98 9.14,9.81 10.88,10.16",
          "6.83,2.77 7.07,1.96 16.11,2.77 15.87,3.58 11.47,1.76 3.85,17.2 4.09,16.39 13.12,17.2 12.88,18.01 8.48,18.21 11.68,1.74 8.34,18.23 9.02,9.78 11,10.19",
        ],
      ],
      Underline: [
        [
          "s",
          "5.56,2.39 5.56,1.76 14.44,2.39 14.44,1.76 5.56,6.43 4.87,6.43 6.25,6.43 10,14.9 10,15.59 10,14.21 14.44,6.43 15.13,6.43 13.75,6.43 2.85,17.92 2.22,17.92 17.15,17.92 17.78,17.92 10,17.92 10,18.61 10,17.23",
          "5.56,1.54 6.17,1.78 14.44,1.54 15.05,1.78 4.75,6.43 6.37,6.43 10,15.71 10,14.09 15.25,6.43 13.63,6.43 2,17.92 2.24,17.31 18,17.92 17.76,18.53 10,18.73 10,17.11",
        ],
      ],
      Strikethrough: [
        [
          "s",
          "13.3,4.23 13.69,4.73 6.7,9.42 7.09,9.92 7.42,3.51 6.99,2.97 7.84,4.05 13.94,12.97 13.57,12.46 5.71,14.96 5.49,14.37 11.48,16.99 11.31,16.32 11.64,17.67 2.76,10.3 2.13,10.3 17.24,10.3 17.87,10.3 10,10.3 10,10.99 10,9.61",
          "13.82,4.9 13.19,5.09 6.92,2.87 7.92,4.14 13.44,12.28 14.08,12.12 5.41,14.17 6.06,14.17 11.29,16.21 11.67,17.78 1.91,10.3 2.15,9.69 18.09,10.3 17.85,10.91 10,11.11 10,9.49",
        ],
      ],
      Link: [
        [
          "s",
          "12.09,3.05 11.49,3.11 6.46,6.54 6.32,5.95 12.72,3.05 12.65,3.72 12.79,2.39 14.03,3.18 14.03,3.85 14.03,2.52 18.21,6.66 17.55,6.66 18.88,6.66 11.62,10.14 11.62,9.48 11.62,10.8 7.23,8.49 7.81,8.16 6.65,8.82 8.28,10.74",
          "11.27,3.13 11.45,2.52 6.27,5.74 6.89,5.84 12.63,3.83 12.8,2.27 14.03,3.96 14.03,2.4 17.42,6.66 19,6.66 11.62,9.36 11.62,10.93 7.91,8.1 6.55,8.88 8.22,10.89",
        ],
        [
          "s",
          "12.09,3.05 11.49,3.11 6.46,6.54 6.32,5.95 12.72,3.05 12.65,3.72 12.79,2.39 14.03,3.18 14.03,3.85 14.03,2.52 18.21,6.66 17.55,6.66 18.88,6.66 11.62,10.14 11.62,9.48 11.62,10.8 7.23,8.49 7.81,8.16 6.65,8.82 8.28,10.74",
          "11.27,3.13 11.45,2.52 6.27,5.74 6.89,5.84 12.63,3.83 12.8,2.27 14.03,3.96 14.03,2.4 17.42,6.66 19,6.66 11.62,9.36 11.62,10.93 7.91,8.1 6.55,8.88 8.22,10.89",
        ],
      ],
      "Ordered list": [
        [
          "s",
          "7.83,4.3 7.22,4.3 17.73,4.3 18.34,4.3 12.78,4.3 12.78,4.96 12.78,3.63 7.83,10.8 7.22,10.8 17.73,10.8 18.34,10.8 12.78,10.8 12.78,11.46 12.78,10.14 7.83,17.21 7.22,17.21 17.73,17.21 18.34,17.21 12.78,17.21 12.78,17.88 12.78,16.55",
          "7,4.3 7.25,3.71 18.55,4.3 18.32,4.88 12.78,5.08 12.78,3.51 7,10.8 7.25,10.21 18.55,10.8 18.32,11.39 12.78,11.59 12.78,10.02 7,17.21 7.25,16.62 18.55,17.21 18.32,17.8 12.78,18 12.78,16.43",
        ],
        [
          "s",
          "2.08,2.81 1.63,2.82 3.58,6.48 3.58,6.93 2.83,2.79 2.84,3.3 2.82,2.29 3.58,4.63 3.07,4.63 4.09,4.63 3.92,2.43 2.26,6.48 1.81,6.48 4.65,6.48 5.1,6.48 3.46,6.48 3.46,6.99 3.46,5.97 2.07,13.92 1.95,14.35 4.88,17.65 5.33,17.65 4.07,13.15 3.8,13.58 4.33,12.72 3.17,16.46 2.79,16.12 3.54,16.81 3.47,17.65 3.47,18.16 3.47,17.14 1.62,17.85",
          "1.41,2.82 3.58,7.15 2.84,3.42 2.82,2.17 2.95,4.63 4.21,4.63 4.04,2.32 1.59,6.48 5.32,6.48 3.46,7.11 1.89,14.56 5.55,17.65 3.73,13.69 4.4,12.62 2.7,16.04 3.63,16.89 3.47,18.28 1.47,17.91 1.36,17.96",
        ],
      ],
      "Bulleted list": [
        [
          "s",
          "7.75,3 7.12,3 17.75,3 18.38,3 12.75,3 12.75,3.69 12.75,2.31 7.75,10 7.12,10 17.75,10 18.38,10 12.75,10 12.75,10.69 12.75,9.31 7.75,17 7.12,17 17.75,17 18.38,17 12.75,17 12.75,17.69 12.75,16.31",
          "6.9,3 7.14,2.39 18.6,3 18.36,3.61 12.75,3.81 12.75,2.19 6.9,10 7.14,9.39 18.6,10 18.36,10.61 12.75,10.81 12.75,9.19 6.9,17 7.14,16.39 18.6,17 18.36,17.61 12.75,17.81 12.75,16.19",
        ],
        ["f", "3,3 3.93,3 2.07,3 3,3.93 3,2.07", "4.07,3 1.93,3 3,4.07 3,1.93"],
        ["f", "3,10 3.93,10 2.07,10 3,10.93 3,9.07", "4.07,10 1.93,10 3,11.07 3,8.93"],
        ["f", "3,17 3.93,17 2.07,17 3,17.93 3,16.07", "4.07,17 1.93,17 3,18.07 3,15.93"],
      ],
      Blockquote: [
        [
          "s",
          "2.75,2.88 2.75,2.25 2.75,17.2 2.75,17.83 2.75,10.04 2.06,10.04 3.44,10.04 6.75,3.8 6.12,3.8 15.25,3.8 15.88,3.8 11,3.8 11,4.49 11,3.11 6.75,10.3 6.12,10.3 17.24,10.3 17.87,10.3 11.99,10.3 11.99,10.99 11.99,9.61 6.75,16.25 6.12,16.25 14.2,16.25 14.83,16.25 10.47,16.25 10.47,16.94 10.47,15.56",
          "2.75,2.03 3.36,2.27 2.75,18.05 2.14,17.81 1.94,10.04 3.56,10.04 5.9,3.8 6.14,3.19 16.1,3.8 15.86,4.41 11,4.61 11,2.99 5.9,10.3 6.14,9.69 18.09,10.3 17.85,10.91 11.99,11.11 11.99,9.49 5.9,16.25 6.14,15.64 15.05,16.25 14.81,16.86 10.47,17.06 10.47,15.44",
        ],
      ],
      Code: [
        [
          "s",
          "4.89,6.84 5.31,6.42 4.89,13.16 5.31,13.58 3.29,8.42 2.83,7.95 3.76,8.89 3.29,11.58 2.83,12.05 3.76,11.11 1.06,10 15.11,6.84 14.69,6.42 15.11,13.16 14.69,13.58 16.7,8.42 16.24,8.89 17.17,7.95 16.7,11.58 16.24,11.11 17.17,12.05 18.94,10 11.78,3.83 11.95,3.26 8.21,16.17 8.04,16.74 10,10 9.37,9.82 10.62,10.18",
          "5.47,6.27 5.7,6.84 5.47,13.73 4.89,13.97 2.75,7.87 3.84,8.97 2.75,12.13 3.84,11.03 0.91,10 0.78,10 14.53,6.27 15.11,6.03 14.53,13.73 14.3,13.16 16.16,8.97 17.25,7.87 16.16,11.03 17.25,12.13 19.09,10 19.21,10 12.01,3.05 12.49,3.44 7.98,16.95 7.5,16.56 9.25,9.78 10.74,10.22",
        ],
      ],
      "Code block": [
        [
          "s",
          "3.45,4.05 3.85,3.6 3.45,8.5 3.84,8.96 2.5,5.14 2,4.71 2.99,5.57 2.5,7.37 1.99,7.79 3,6.94 0.9,6.22 11,4.05 10.59,3.61 11,8.5 10.6,8.95 12.01,5.14 11.53,5.59 12.49,4.69 12.01,7.37 11.52,6.93 12.5,7.8 13.66,6.22 8.57,2.29 8.75,1.72 6.1,10.07 5.92,10.64 7.33,6.18 6.71,5.98 7.96,6.38 15.3,3.7 14.7,3.7 3.29,12.75 3.29,12.15 16.76,3.7 16.76,4.36 16.76,3.04 18.21,10.45 17.55,10.45 18.87,10.45 10.75,17.2 10.75,16.54 10.75,17.86 3.29,14.97 3.95,14.97 2.63,14.97 18.66,3.25 18.66,17.65 2.84,17.65",
          "3.99,3.43 4.27,4 3.98,9.13 3.38,9.32 1.91,4.63 3.08,5.65 1.9,7.87 3.09,6.86 0.74,6.22 10.44,3.45 11.03,3.23 10.45,9.11 10.18,8.55 11.44,5.67 12.58,4.61 11.43,6.85 12.59,7.88 13.82,6.22 13.94,6.22 8.82,1.51 9.3,1.91 5.85,10.85 5.37,10.45 6.59,5.94 8.08,6.42 14.48,3.7 14.72,3.12 3.29,11.93 3.87,12.17 16.76,4.48 16.76,2.92 17.43,10.45 18.99,10.45 10.75,16.42 10.75,17.98 4.07,14.97 2.51,14.97 18.78,3.13 18.86,3.05 18.78,17.77 18.86,17.85 2.72,17.77 2.64,17.85",
        ],
      ],
      "Show formatting": [
        [
          "s",
          "0.71,17.06 0.51,17.67 10.54,17.06 10.75,17.67 3.1,9.55 3.78,9.76 2.43,9.34 8.02,9.55 7.35,9.77 8.69,9.33 5.49,1.36 2.54,13.05 1.9,13.05 8.84,13.05 9.48,13.05 5.69,13.05 5.69,13.76 5.69,12.35 12.65,9.64 12.52,10.27 19.33,17.06 19.33,17.7 16.57,7.22 16.46,7.91 16.68,6.52 19.33,13.86 18.62,13.86 20.03,13.86",
          "0.45,17.88 -0.08,17.47 10.82,17.88 10.15,17.85 3.89,9.8 2.32,9.3 7.24,9.81 8.8,9.29 5.49,1.2 5.49,1.08 5.69,13.88 5.69,12.23 12.48,10.49 11.92,10.13 19.33,17.92 18.7,17.68 16.45,8.03 16.7,6.4 18.5,13.86 20.15,13.86",
        ],
        [
          "s",
          "19.33,11.96 19.95,11.96 19.04,14.82 19.29,14.25 17.36,11.96 17.36,11.28 17.36,12.65 12.64,14.47 11.95,14.45 13.32,14.49 17.57,16.44 17.9,17.04 17.25,15.84",
          "20.17,11.96 19.93,12.57 19.37,14.04 19.83,14.5 17.36,11.16 17.36,12.77 11.83,14.44 13.44,14.5 17.95,17.15 17.19,15.73",
        ],
      ],
      Emoji: [
        [
          "s",
          "18.25,10 18.94,10 17.56,10 1.75,10 1.06,10 2.44,10 10,18.25 10,18.94 10,17.56 10,1.75 10,1.06 10,2.44",
          "19.06,10 17.44,10 0.94,10 2.56,10 10,19.06 10,17.44 10,0.94 10,2.56",
        ],
        [
          "s",
          "6.68,12.15 6.3,11.65 13.32,12.15 13.7,11.65 10,14.34 10,15.03 10,13.65",
          "6.17,11.47 6.8,11.3 13.83,11.47 14.17,12.03 10,15.15 10,13.53",
        ],
        [
          "f",
          "7.57,7.96 8.86,7.96 6.28,7.96 7.57,9.25 7.57,6.67",
          "9,7.96 6.14,7.96 7.57,9.39 7.57,6.53",
        ],
        [
          "f",
          "12.43,7.96 13.72,7.96 11.14,7.96 12.43,9.25 12.43,6.67",
          "13.86,7.96 11,7.96 12.43,9.39 12.43,6.53",
        ],
      ],
    };
    const composer: Mount = {
      view: {
        type: "modal",
        title: plain("New entry"),
        blocks: [
          {
            type: "input",
            block_id: "summary",
            label: plain("Summary"),
            element: { type: "rich_text_input", action_id: "a" },
          },
        ],
      },
    };
    const NAMES: Record<string, string> = {
      Bold: "Bold",
      Italic: "Italic",
      Underline: "Underline",
      Strikethrough: "Strikethrough",
      Link: "Link",
      "Ordered list": "Ordered list",
      "Bulleted list": "Bulleted list",
      Blockquote: "Blockquote",
      Code: "Code",
      "Code block": "Code block",
      "Show formatting": "Aa",
      Emoji: "Emoji",
    };
    const glyphs = async () => {
      const page = await harness.open(composer);
      await settle(page);
      return page;
    };

    it("puts each shape's strokes, caps, joins and fills where they were tuned", async () => {
      const page = await glyphs();
      const misses = await page.evaluate((probes) => {
        const wrong: string[] = [];
        for (const [name, shapes] of Object.entries(probes)) {
          const svg = document.querySelector(`button[aria-label="${name}"] svg`)!;
          const drawn = [...svg.querySelectorAll<SVGGeometryElement>("path, circle")];
          if (drawn.length !== shapes.length) wrong.push(`${name}: ${drawn.length} shapes`);
          shapes.forEach(([kind, hits, misses], i) => {
            const shape = drawn[i];
            if (!shape) return;
            const at = (x: number, y: number) =>
              kind === "f"
                ? shape.isPointInFill(new DOMPoint(x, y))
                : shape.isPointInStroke(new DOMPoint(x, y));
            for (const [list, want] of [
              [hits, true],
              [misses, false],
            ] as const) {
              for (const point of list.split(" ").filter(Boolean)) {
                const [x, y] = point.split(",").map(Number);
                if (at(x!, y!) !== want)
                  wrong.push(`${name} #${i} ${point} ${want ? "missed" : "hit"}`);
              }
            }
          });
        }
        return wrong;
      }, PROBES);
      expect(misses).toEqual([]);
    });

    // The link's two hooks are one path turned about a point and then half a turn about the box's
    // center; the probes above are in the path's own coordinates, so they can't see the turn.
    it("turns the link's hooks where they were tuned", async () => {
      const page = await glyphs();
      const turns = await page.evaluate(() => {
        const svg = document.querySelector<SVGSVGElement>('button[aria-label="Link"] svg')!;
        return [...svg.querySelectorAll<SVGPathElement>("path")].map((path) => {
          const m = svg.getScreenCTM()!.inverse().multiply(path.getScreenCTM()!);
          return [m.a, m.b, m.c, m.d, m.e, m.f];
        });
      });
      // rotate(-44.97 13.36 6.66), then the same after rotate(180 10 10).
      const want = [
        [0.7075, -0.7067, 0.7067, 0.7075, -0.7988, 11.3902],
        [-0.7075, 0.7067, -0.7067, -0.7075, 20.7988, 8.6098],
      ];
      expect(turns.length).toBe(2);
      turns.forEach((m, i) =>
        m.forEach((v, k) => expect(Math.abs(v - want[i]![k]!)).toBeLessThan(0.001)),
      );
    });

    // Geometry can't see paint. Every glyph is an 18px box in its button's text color: strokes
    // round-capped and round-joined in that color with nothing filled, dots and eyes filled in it
    // with no stroke, all opaque and visible inside the svg (the bar dims whole buttons instead).
    it("paints each glyph in its button's text color, 18px square", async () => {
      const page = await glyphs();
      const paint = await page.evaluate(
        (names) =>
          Object.keys(names).map((name) => {
            const svg = document.querySelector<SVGSVGElement>(`button[aria-label="${name}"] svg`)!;
            const box = svg.getBoundingClientRect();
            const color = getComputedStyle(svg).color;
            const units = svg.getScreenCTM()!;
            return {
              name,
              color,
              size: [box.width, box.height],
              // CSS pixels per unit: the 20-unit box drawn 18px wide.
              scale: [units.a, units.d].map((v) => Math.round(v * 1000) / 1000),
              hidden: svg.getAttribute("aria-hidden"),
              shapes: [...svg.querySelectorAll("path, circle")].map((shape) => {
                const s = getComputedStyle(shape);
                let opacity = 1;
                for (
                  let e: Element | null = shape;
                  e && e !== svg.parentElement;
                  e = e.parentElement
                ) {
                  opacity *= Number(getComputedStyle(e).opacity);
                }
                const filled = s.fill !== "none";
                return filled
                  ? `fill ${s.fill === color} ${s.fillOpacity} stroke ${s.stroke} ${s.visibility} ${opacity}`
                  : `stroke ${s.stroke === color} ${s.strokeOpacity} ${s.strokeLinecap} ${s.strokeLinejoin} ${s.visibility} ${opacity}`;
              }),
            };
          }),
        NAMES,
      );
      const stroke = "stroke true 1 round round visible 1";
      const dot = "fill true 1 stroke none visible 1";
      const shapes: Record<string, string[]> = {
        "Ordered list": [stroke, stroke],
        "Bulleted list": [stroke, dot, dot, dot],
        Link: [stroke, stroke],
        "Show formatting": [stroke, stroke],
        Emoji: [stroke, stroke, dot, dot],
      };
      expect(paint).toEqual(
        Object.keys(NAMES).map((name) => ({
          name,
          color: "rgb(69, 68, 71)",
          size: [18, 18],
          scale: [0.9, 0.9],
          hidden: "true",
          shapes: shapes[name] ?? [stroke],
        })),
      );
    });
  });

  describe("modal overlay", () => {
    // A button whose action opens a modal through `views.open`, as an app would.
    const opener = (): Mount => ({
      blocks: [
        {
          type: "actions",
          elements: [{ type: "button", action_id: "open", text: plain("Open") }],
        },
      ],
      opens: { type: "modal", title: plain("New entry"), blocks: [] },
    });
    const open = async (options?: { reducedMotion?: boolean }) => {
      const page = await harness.open(opener(), options);
      await page.click(".sbk-button");
      await page.waitForSelector(".sbk-modal-layer .sbk-modal");
      return page;
    };
    const dim = (page: Page) =>
      page.locator(".sbk-modal-layer").evaluate((el) => {
        const before = getComputedStyle(el, "::before");
        return {
          layer: getComputedStyle(el).backgroundColor,
          dim: before.backgroundColor,
          animation: `${before.animationName} ${before.animationDuration} ${before.animationTimingFunction}`,
        };
      });

    // Slack's `.c-sk-overlay::before`: the dim fades from transparent at 80ms, linearly.
    it("fades the dim in over 80ms", async () => {
      const page = await open();
      expect(await dim(page)).toEqual({
        layer: "rgba(0, 0, 0, 0)",
        dim: "rgba(0, 0, 0, 0.6)",
        animation: "sbk-overlay-fade-in 0.08s linear",
      });
    });

    it("shows the dim at once with reduced motion", async () => {
      const page = await open({ reducedMotion: true });
      expect((await dim(page)).animation.split(" ")[0]).toBe("none");
    });

    // Slack's `.c-sk-modal` shadow.
    it("gives the modal Slack's shadow", async () => {
      const page = await open();
      expect((await style(page, ".sbk-modal-layer .sbk-modal")).boxShadow).toBe(
        "rgba(29, 28, 29, 0.13) 0px 0px 0px 1px, rgba(0, 0, 0, 0.35) 0px 18px 48px 0px",
      );
    });
  });

  describe("confirm dialog", () => {
    const withConfirm: Mount = {
      blocks: [
        {
          type: "actions",
          elements: [
            {
              type: "button",
              action_id: "delete",
              text: plain("Delete"),
              style: "danger",
              confirm: {
                title: plain("Are you sure?"),
                text: plain("This can't be undone."),
                confirm: plain("Delete"),
                deny: plain("Cancel"),
                style: "danger",
              },
            },
          ],
        },
      ],
    };
    const open = async (options?: { reducedMotion?: boolean }) => {
      const page = await harness.open(withConfirm, options);
      await page.click(".sbk-button");
      await page.waitForSelector(".sbk-confirm");
      return page;
    };
    // Captured in Block Kit Builder (`extra/actions/more-elements@confirm`): a 520 x 166.5 dialog
    // with a 68px header whose 36px close button reaches 8px into the padding, one 22.5px body line
    // and a 76px footer.
    it("lays the confirm dialog out at Slack's 520 x 166.5, with a 36px close button", async () => {
      const page = await open();
      await settle(page);
      const geometry = await page.evaluate(() => {
        const dialog = document.querySelector(".sbk-confirm")!.getBoundingClientRect();
        const rel = (selector: string) => {
          const r = document.querySelector(selector)!.getBoundingClientRect();
          return [r.x - dialog.x, r.y - dialog.y, r.width, r.height].map(Math.round);
        };
        return {
          dialog: [dialog.width, dialog.height],
          header: rel(".sbk-confirm__header"),
          close: rel(".sbk-confirm__close"),
        };
      });
      expect(geometry).toEqual({
        dialog: [520, 166.5],
        header: [0, 0, 520, 68],
        close: [468, 16, 36, 36],
      });
    });

    const css = (page: Page, selector: string, pseudo?: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((el, p) => {
          const s = getComputedStyle(el, p);
          const r = el.getBoundingClientRect();
          return {
            size: `${r.width} x ${r.height}`,
            radius: s.borderTopLeftRadius,
            shadow: s.boxShadow,
            padding: s.padding,
            font: `${s.fontWeight} ${s.fontSize}/${s.lineHeight}`,
            background: s.backgroundColor,
            animation: `${s.animationName} ${s.animationDuration} ${s.animationTimingFunction}`,
          };
        }, pseudo);

    // Slack's `c-dialog`, measured in Block Kit Builder.
    it("draws Slack's 520px dialog with its header, body and footer spacing", async () => {
      const page = await open();
      await settle(page);
      const box = await css(page, ".sbk-confirm");
      expect({ width: box.size.split(" x ")[0], radius: box.radius, shadow: box.shadow }).toEqual({
        width: "520",
        radius: "8px",
        shadow: "rgba(29, 28, 29, 0.13) 0px 0px 0px 1px, rgba(0, 0, 0, 0.35) 0px 18px 48px 0px",
      });
      expect((await css(page, ".sbk-confirm__header")).padding).toBe("16px 24px");
      expect((await css(page, ".sbk-confirm__title")).font).toBe("900 22px/30px");
      // Measured in Block Kit Builder (`extra/actions/more-elements@confirm`).
      expect((await css(page, ".sbk-confirm__close")).size).toBe("36 x 36");
      const body = await css(page, ".sbk-confirm__text");
      // On Slack's 22.5px line since December 2026 (22px before): `@confirm` references captured on
      // 13 December measure 22.5px.
      expect({ padding: body.padding, font: body.font }).toEqual({
        padding: "0px 24px",
        font: "400 15px/22.5px",
      });
      expect((await css(page, ".sbk-confirm__actions")).padding).toBe("20px 24px");
    });

    // `extra/fidelity/confirm/long-content@confirm`: a mrkdwn body's wrapped lines sit 22.5px apart
    // in Slack, as message text does.
    it("sets a mrkdwn body's wrapped lines on Slack's 22.5px line", async () => {
      const long = "This sentence is long enough to wrap onto several lines of the dialog. ".repeat(
        4,
      );
      const mrkdwn = structuredClone(withConfirm);
      const button = (mrkdwn.blocks![0] as { elements: { confirm: { text: unknown } }[] })
        .elements[0]!;
      button.confirm.text = { type: "mrkdwn", text: long };
      const page = await harness.open(mrkdwn);
      await page.click(".sbk-button");
      await page.waitForSelector(".sbk-confirm");
      await settle(page);
      const { lines, height } = await page.evaluate(() => {
        const text = document.querySelector(".sbk-confirm__text")!;
        const range = document.createRange();
        range.selectNodeContents(text);
        const tops = [...new Set([...range.getClientRects()].map((r) => Math.round(r.top)))];
        return { lines: tops.length, height: text.getBoundingClientRect().height };
      });
      expect(lines).toBeGreaterThan(2);
      expect(height).toBe(lines * 22.5);
    });

    it("draws Slack's 36px dialog buttons", async () => {
      const page = await open();
      await settle(page);
      for (const selector of [".sbk-confirm__button--deny", ".sbk-confirm__button--danger"]) {
        const b = await css(page, selector);
        const [width, height] = b.size.split(" x ").map(Number);
        expect({
          wide: width! >= 80,
          height,
          radius: b.radius,
          padding: b.padding,
          weight: b.font.split(" ")[0],
          size: b.font.split(" ")[1]!.split("/")[0],
        }).toEqual({
          wide: true,
          height: 36,
          radius: "8px",
          padding: "0px 12px 1px",
          weight: "700",
          size: "15px",
        });
      }
    });

    // The dim fades in like a modal's; the box fades in while growing from 95%.
    it("fades the dim in and the dialog in from 95%, over 80ms", async () => {
      const page = await open();
      const dim = await css(page, ".sbk-confirm__overlay", "::before");
      expect({ background: dim.background, animation: dim.animation }).toEqual({
        background: "rgba(0, 0, 0, 0.6)",
        animation: "sbk-confirm-dim-in 0.08s linear",
      });
      expect((await css(page, ".sbk-confirm")).animation).toBe(
        `sbk-confirm-enter 0.08s ${SLACK_CURVE}`,
      );
    });

    it("shows the dialog at once with reduced motion", async () => {
      const page = await open({ reducedMotion: true });
      expect((await css(page, ".sbk-confirm__overlay", "::before")).animation.split(" ")[0]).toBe(
        "none",
      );
      expect((await css(page, ".sbk-confirm")).animation.split(" ")[0]).toBe("none");
    });

    // From the keyboard: Safari (and WebKit) don't focus a clicked button, so there would be
    // nothing to give focus back to after a click.
    // extra/actions/more-elements@confirm-focus-tab-1: Slack focuses the dialog itself, and the
    // first Tab reaches the close button, which takes the shared ring.
    it("moves focus in on open, denies on Escape and gives focus back", async () => {
      const page = await harness.open(withConfirm);
      await tabTo(page, ".sbk-button");
      await page.keyboard.press("Enter");
      await page.waitForSelector(".sbk-confirm");
      expect(await page.evaluate(() => document.activeElement?.className)).toBe("sbk-confirm");
      await tabTo(page, ".sbk-confirm__close", 1);
      const close = await style(page, ".sbk-confirm__close");
      expect(close.outlineStyle).toBe("none");
      expect(close.boxShadow).toStartWith(`${BLUE} 0px 0px 0px 1px`);
      await page.keyboard.press("Escape");
      expect(await page.locator(".sbk-confirm").count()).toBe(0);
      expect(await page.evaluate(() => document.activeElement?.className)).toContain("sbk-button");
    });
  });

  // iOS Safari zooms the page on a quick second tap unless the control opts out with
  // `touch-action: manipulation`, which keeps pinch zoom. Every control a second tap can mean
  // something on (a stepper, an option, a toggle) opts out, in the blocks and in the layers
  // portalled to <body>; text fields keep double-tap to select a word.
  describe("double-tap zoom", () => {
    const controls: Mount = {
      blocks: [
        {
          type: "actions",
          elements: [
            { type: "button", action_id: "b", text: plain("Go") },
            { type: "overflow", action_id: "o", options: [option("Edit"), option("Share")] },
            { type: "datepicker", action_id: "d", initial_date: "1990-04-28" },
            { type: "checkboxes", action_id: "c", options: [option("Alpha")] },
            { type: "radio_buttons", action_id: "r", options: [option("Bravo")] },
          ],
        },
        {
          type: "input",
          label: plain("Note"),
          element: { type: "plain_text_input", action_id: "t" },
        },
      ],
    };
    const touchAction = (page: Page, selectors: string[]) =>
      page.evaluate(
        (list) =>
          Object.fromEntries(
            list.map((s) => [s, getComputedStyle(document.querySelector(s)!).touchAction]),
          ),
        selectors,
      );
    const manipulation = (selectors: string[]) =>
      Object.fromEntries(selectors.map((s) => [s, "manipulation"]));

    it("opts buttons, toggles and their labels out", async () => {
      const page = await harness.open(controls);
      const selectors = [
        ".sbk-button",
        ".sbk-overflow__button",
        ".sbk-checkboxes__option",
        ".sbk-checkboxes__input",
        ".sbk-radio-buttons__option",
        ".sbk-radio-buttons__input",
      ];
      expect(await touchAction(page, selectors)).toEqual(manipulation(selectors));
    });

    it("opts a popover's options and the calendar's steppers and days out", async () => {
      const page = await harness.open(controls);
      await page.click(".sbk-overflow__button");
      expect(await touchAction(page, [".sbk-overflow__option"])).toEqual(
        manipulation([".sbk-overflow__option"]),
      );
      await page.keyboard.press("Escape");
      await page.click(".sbk-datepicker__input");
      const calendar = [
        ".sbk-calendar__nav",
        ".sbk-calendar__cell:not(.sbk-calendar__cell--empty)",
      ];
      expect(await touchAction(page, calendar)).toEqual(manipulation(calendar));
    });

    it("opts a modal's and a confirm dialog's buttons out", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "actions",
            elements: [
              {
                type: "button",
                action_id: "open",
                text: plain("Open"),
                confirm: {
                  title: plain("Sure?"),
                  text: plain("Really."),
                  confirm: plain("Yes"),
                  deny: plain("No"),
                },
              },
            ],
          },
        ],
        opens: { type: "modal", title: plain("New entry"), submit: plain("Save"), blocks: [] },
      });
      await page.click(".sbk-button");
      await page.waitForSelector(".sbk-confirm");
      expect(await touchAction(page, [".sbk-confirm__button"])).toEqual(
        manipulation([".sbk-confirm__button"]),
      );
      await page.click(".sbk-confirm__button--primary, .sbk-confirm__button:last-child");
      await page.waitForSelector(".sbk-modal-layer .sbk-modal");
      const modal = [".sbk-modal__close", ".sbk-modal__button"];
      expect(await touchAction(page, modal)).toEqual(manipulation(modal));
    });

    it("leaves text fields alone, where a double tap selects a word", async () => {
      const page = await harness.open(controls);
      expect(await touchAction(page, [".sbk-text-input"])).toEqual({ ".sbk-text-input": "auto" });
    });
  });

  // iOS Safari zooms the page in when a field whose text is smaller than 16px takes focus. Slack's
  // fields are 13px (15px for multiline and rich text), so on a touch-only screen every text field
  // takes 16px text in the same box; a desktop keeps Slack's sizes.
  describe("field text on touch screens", () => {
    const field = (element: object) => ({ type: "input", label: plain("Field"), element });
    const fields: Mount = {
      blocks: [
        field({ type: "plain_text_input", action_id: "text" }),
        field({ type: "plain_text_input", action_id: "long", multiline: true }),
        field({ type: "number_input", action_id: "number", is_decimal_allowed: false }),
        field({ type: "email_text_input", action_id: "email" }),
        field({ type: "url_text_input", action_id: "url" }),
        field({ type: "rich_text_input", action_id: "rich" }),
        field({ type: "datepicker", action_id: "date" }),
        field({ type: "timepicker", action_id: "time" }),
        field({ type: "static_select", action_id: "one", options: [option("Alpha")] }),
        field({ type: "multi_static_select", action_id: "many", options: [option("Alpha")] }),
        field({ type: "datetimepicker", action_id: "when" }),
        field({ type: "plain_text_input", action_id: "short", max_length: 20 }),
      ],
    };
    const FIELDS =
      "input:not([type=checkbox], [type=radio], [type=file]), textarea, [contenteditable=true]";

    /** Each text field's font size and the height of the box it shows in (a select's or time
     * picker's frame, or the field itself), in document order. */
    const measure = (page: Page) =>
      page.evaluate(
        (selector) =>
          [...document.querySelectorAll<HTMLElement>(selector)].map((el) => ({
            field: `${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]}`,
            size: getComputedStyle(el).fontSize,
            height: Math.round(
              (
                el.closest(".sbk-select__control, .sbk-timepicker__control") ?? el
              ).getBoundingClientRect().height,
            ),
          })),
        FIELDS,
      );

    it("gives every text field 16px text on a touch screen, in the same box", async () => {
      const desktop = await measure(await harness.open(fields));
      const touch = await measure(await harness.open(fields, { touch: true }));
      expect(touch.map((f) => f.size)).toEqual(desktop.map(() => "16px"));
      expect(touch.map((f) => [f.field, f.height])).toEqual(
        desktop.map((f) => [f.field, f.height]),
      );
    });

    it("keeps Slack's 13px field text, and 15px for multiline and rich text, on a desktop", async () => {
      const desktop = await measure(await harness.open(fields));
      expect(new Set(desktop.map((f) => f.size))).toEqual(new Set(["13px", "15px"]));
      expect(desktop.length).toBeGreaterThanOrEqual(11);
    });

    it("gives a field in an open popover 16px text too", async () => {
      const page = await harness.open(
        {
          blocks: [
            {
              type: "section",
              text: plain("Pick"),
              accessory: {
                type: "multi_static_select",
                action_id: "m",
                options: [option("Alpha")],
              },
            },
          ],
        },
        { touch: true },
      );
      await page.tap(".sbk-section__accessory .sbk-select__control");
      await settle(page);
      const sizes = await measure(page);
      expect(sizes.length).toBeGreaterThan(0);
      expect(new Set(sizes.map((f) => f.size))).toEqual(new Set(["16px"]));
    });
  });

  // A touch screen has no pointer resting anywhere, but after a tap the engine keeps the tapped
  // element in :hover until the next tap lands elsewhere, so a hover wash would stay painted on it.
  // Colours measured in Block Kit Builder in both themes (the dark pass of the state audit). Each
  // theme gets the same probes, so a dark fix can't move a light colour.
  // Measured in Block Kit Builder's dark theme: the Enter key on the typed match, the rule between
  // option groups and the "Nothing could be found" text.
  describe("select list extras in dark mode", () => {
    const groups: Mount = {
      theme: "dark",
      blocks: [
        {
          type: "actions",
          elements: [
            {
              type: "static_select",
              action_id: "g",
              placeholder: plain("Groups"),
              option_groups: [
                { label: plain("One"), options: [option("Alpha"), option("Bravo")] },
                { label: plain("Two"), options: [option("Charlie")] },
              ],
            },
          ],
        },
      ],
    };
    const colours = (page: Page, selector: string, props: string[]) =>
      page
        .locator(selector)
        .first()
        .evaluate((el, names) => {
          const c = getComputedStyle(el);
          return Object.fromEntries(names.map((n) => [n, c.getPropertyValue(n)]));
        }, props);

    it("draws the Enter key on Slack's dark keycap", async () => {
      const page = await harness.open(groups);
      await page.click(".sbk-select__control");
      await page.keyboard.type("a");
      await settle(page);
      expect(
        await colours(page, ".sbk-select__keycap", ["background-color", "border-bottom-color"]),
      ).toEqual({
        "background-color": "rgb(33, 36, 40)",
        "border-bottom-color": "rgba(121, 124, 129, 0.3)",
      });
    });

    it("rules the option groups apart in Slack's dark grey", async () => {
      const page = await harness.open(groups);
      await page.click(".sbk-select__control");
      await settle(page);
      const rule = await page.evaluate(() =>
        [...document.querySelectorAll(".sbk-select__menu .sbk-select__divider")].map(
          (el) => getComputedStyle(el, "::before").borderTopColor,
        ),
      );
      expect(rule).toEqual(["rgb(53, 55, 59)"]);
    });

    it("writes Nothing could be found in Slack's dark secondary text", async () => {
      const page = await harness.open(groups);
      await page.click(".sbk-select__control");
      await page.keyboard.type("zzz");
      await settle(page);
      const color = await page
        .getByText("Nothing could be found.", { exact: false })
        .first()
        .evaluate((el) => getComputedStyle(el).color);
      expect(color).toBe("rgb(185, 186, 189)");
    });
  });

  // Measured in Block Kit Builder in both themes (October 2026): field borders, code, the c-menu
  // surfaces, the calendar's selected day and the feedback icons.
  describe("Builder-measured states in both themes", () => {
    const page_ = (theme: "light" | "dark"): Mount => ({
      theme,
      blocks: [
        {
          type: "rich_text",
          elements: [
            {
              type: "rich_text_section",
              elements: [
                { type: "text", text: "Run " },
                { type: "text", text: "npm test", style: { code: true } },
              ],
            },
            { type: "rich_text_preformatted", elements: [{ type: "text", text: "const a = 1;" }] },
          ],
        },
        { type: "markdown", text: "```js\nconst b = 2;\n```" },
        {
          type: "actions",
          elements: [
            { type: "datepicker", action_id: "d", initial_date: "1990-04-28" },
            { type: "timepicker", action_id: "t", initial_time: "13:37" },
            { type: "overflow", action_id: "o", options: [option("One"), option("Two")] },
          ],
        },
        {
          type: "input",
          label: plain("Text"),
          element: { type: "plain_text_input", action_id: "p" },
        },
      ],
    });
    const props = (page: Page, selector: string, names: string[]) =>
      page
        .locator(selector)
        .first()
        .evaluate((el, ps) => {
          const c = getComputedStyle(el);
          return Object.fromEntries(ps.map((p) => [p, c.getPropertyValue(p)]));
        }, names);

    const WANT = {
      light: {
        field: {
          "background-color": "rgb(255, 255, 255)",
          "border-top-color": "rgb(124, 122, 127)",
        },
        inlineCode: {
          color: "rgb(192, 19, 67)",
          "background-color": "rgba(29, 28, 29, 0.04)",
          "border-top-color": "rgba(29, 28, 29, 0.13)",
        },
        pre: {
          color: "rgb(29, 28, 29)",
          "background-color": "rgba(29, 28, 29, 0.04)",
          "border-top-color": "rgba(29, 28, 29, 0.13)",
        },
        codeBox: {
          "background-color": "rgb(248, 248, 248)",
          "border-top-color": "rgba(29, 28, 29, 0.06)",
        },
        menu: {
          "background-color": "rgb(255, 255, 255)",
          "box-shadow":
            "rgba(29, 28, 29, 0.13) 0px 0px 0px 1px, rgba(0, 0, 0, 0.12) 0px 4px 12px 0px",
        },
        selectedDay: {
          "background-color": "rgb(18, 100, 163)",
          color: "rgb(255, 255, 255)",
          "border-top-color": "rgb(221, 221, 221)",
        },
        icon: "rgb(69, 68, 71)",
      },
      dark: {
        field: { "background-color": "rgb(26, 29, 33)", "border-top-color": "rgb(121, 124, 129)" },
        inlineCode: {
          color: "rgb(232, 145, 45)",
          "background-color": "rgba(232, 232, 232, 0.04)",
          "border-top-color": "rgba(232, 232, 232, 0.13)",
        },
        pre: {
          color: "rgb(209, 210, 211)",
          "background-color": "rgba(232, 232, 232, 0.04)",
          "border-top-color": "rgba(232, 232, 232, 0.13)",
        },
        codeBox: {
          "background-color": "rgb(33, 36, 40)",
          "border-top-color": "rgba(248, 248, 248, 0.06)",
        },
        menu: {
          "background-color": "rgb(33, 36, 40)",
          "box-shadow":
            "rgba(232, 232, 232, 0.13) 0px 0px 0px 1px, rgba(0, 0, 0, 0.12) 0px 4px 12px 0px",
        },
        // Every dark `@open` reference with a selected day since November 2026 fills it #0a77a7
        // (contexts/datetimepicker/actions@open+dark, catalog/input/datepicker@open+dark).
        selectedDay: {
          "background-color": "rgb(10, 119, 167)",
          color: "rgb(255, 255, 255)",
          "border-top-color": "rgb(53, 55, 59)",
        },
        icon: "rgb(185, 186, 189)",
      },
    } as const;

    for (const theme of ["light", "dark"] as const) {
      const want = WANT[theme];
      describe(theme, () => {
        it("draws text, date and time fields on Slack's surface and border", async () => {
          const page = await harness.open(page_(theme));
          const names = ["background-color", "border-top-color"];
          expect([
            await props(page, ".sbk-text-input", names),
            await props(page, ".sbk-datepicker__input", names),
            await props(page, ".sbk-timepicker__control", names),
          ]).toEqual([want.field, want.field, want.field]);
        });

        it("colours inline code, a preformatted block and a Markdown code box as Slack does", async () => {
          const page = await harness.open(page_(theme));
          const code = await page.evaluate(() => {
            const el = [...document.querySelectorAll("code")].find(
              (c) => c.textContent === "npm test",
            );
            el?.setAttribute("data-probe", "inline");
            return Boolean(el);
          });
          expect(code).toBe(true);
          expect(
            await props(page, '[data-probe="inline"]', [
              "color",
              "background-color",
              "border-top-color",
            ]),
          ).toEqual(want.inlineCode);
          expect(
            await props(page, ".sbk-rich-text__pre", [
              "color",
              "background-color",
              "border-top-color",
            ]),
          ).toEqual(want.pre);
          expect(
            await props(page, ".sbk-code-block__box", ["background-color", "border-top-color"]),
          ).toEqual(want.codeBox);
        });

        it("opens the overflow menu on Slack's c-menu surface", async () => {
          const page = await harness.open(page_(theme));
          await page.click(".sbk-overflow__button");
          await settle(page);
          expect(
            await props(page, ".sbk-overflow__menu", ["background-color", "box-shadow"]),
          ).toEqual(want.menu);
        });

        it("opens the data table's sort menu on the same surface", async () => {
          const page = await harness.open({
            ...(await fixture("catalog/table/numeric-sort-data-table")),
            theme,
          });
          await page.getByRole("button", { name: "Amount" }).click();
          await settle(page);
          expect(
            await props(page, ".sbk-data-table__sort-menu", ["background-color", "box-shadow"]),
          ).toEqual(want.menu);
        });

        it("opens a chart's actions menu on the same surface", async () => {
          const page = await harness.open({
            ...(await fixture("catalog/data-visualization/bar-single-series")),
            theme,
          });
          await page.hover(".sbk-dataviz");
          await page.click(".sbk-hover-actions--chart .sbk-hover-actions__button");
          await settle(page);
          expect(
            await props(page, ".sbk-hover-actions__menu", ["background-color", "box-shadow"]),
          ).toEqual(want.menu);
        });

        it("fills the selected day Slack's blue and keeps its grid line", async () => {
          const page = await harness.open(page_(theme));
          await page.click(".sbk-datepicker__input");
          await page.mouse.move(5, 5);
          await settle(page);
          expect(
            await props(page, ".sbk-calendar__cell--selected", [
              "background-color",
              "color",
              "border-top-color",
            ]),
          ).toEqual(want.selectedDay);
        });

        it("draws the feedback icons in Slack's secondary grey", async () => {
          const page = await harness.open({
            ...(await fixture("extra/context-actions/feedback-row")),
            theme,
          });
          expect(
            (await props(page, ".sbk-feedback-buttons .sbk-icon-button", ["color"])).color,
          ).toBe(want.icon);
        });
      });
    }
  });

  // Measured in Block Kit Builder: a picked feedback button shows the filled thumb and keeps the
  // icon button's transparent background and grey, in both themes. (The dark grey itself is the
  // icon button's colour token.)
  describe("feedback buttons picked state", () => {
    for (const theme of ["light", "dark"] as const) {
      it(`shows the filled thumb with no fill or colour change (${theme})`, async () => {
        const page = await harness.open({
          ...(await fixture("extra/context-actions/feedback-row")),
          theme,
        });
        const good = page.getByRole("radio", { name: "Good Response" });
        const bad = page.getByRole("radio", { name: "Bad Response" });
        await good.click();
        await page.mouse.move(5, 5);
        await settle(page);
        const read = (el: typeof good) =>
          el.evaluate((node) => {
            const c = getComputedStyle(node);
            return {
              checked: node.getAttribute("aria-checked"),
              background: c.backgroundColor,
              color: c.color,
              // The filled thumb's drawing, by its first point.
              path: node.querySelector("path")?.getAttribute("d")?.split("H")[0],
            };
          });
        const [picked, other] = [await read(good), await read(bad)];
        expect(picked).toEqual({
          checked: "true",
          background: "rgba(0, 0, 0, 0)",
          color: other.color,
          path: "M4.88 7.24",
        });
        expect(other.checked).toBe("false");
      });
    }
  });

  // Measured in Block Kit Builder (extra/modal/rich-and-file and its @dark reference): the rich
  // text composer's box, formatting bar, its buttons and separators, in both themes.
  describe("rich text input surfaces", () => {
    const SURFACES = {
      light: {
        box: ["rgb(255, 255, 255)", "rgba(94, 93, 96, 0.13)"],
        toolbar: "rgb(248, 248, 248)",
        tool: CONTENT_SEC,
        separator: "rgb(234, 234, 234)",
      },
      dark: {
        box: ["rgb(33, 36, 40)", "rgb(86, 88, 86)"],
        toolbar: "rgb(33, 36, 40)",
        tool: "rgb(185, 186, 189)", // content-sec, dark
        separator: "rgb(33, 36, 40)",
      },
    } as const;

    for (const theme of ["light", "dark"] as const) {
      it(`paints the composer in Slack's ${theme} colours`, async () => {
        const page = await harness.open({
          theme,
          view: {
            type: "modal",
            title: plain("New entry"),
            blocks: [
              {
                type: "input",
                label: plain("Summary"),
                element: { type: "rich_text_input", action_id: "summary" },
              },
            ],
          },
        });
        const got = await page.evaluate(() => {
          const c = (sel: string) => getComputedStyle(document.querySelector(sel)!);
          return {
            box: [
              c(".sbk-rich-text-input").backgroundColor,
              c(".sbk-rich-text-input").borderTopColor,
            ],
            toolbar: c(".sbk-rich-text-input__toolbar").backgroundColor,
            tool: c(".sbk-rich-text-input__tool").color,
            separator: c(".sbk-rich-text-input__separator").backgroundColor,
          };
        });
        expect(got).toEqual({ ...SURFACES[theme], box: [...SURFACES[theme].box] });
      });
    }
  });

  // Measured from Block Kit Builder's dark references (the @dark captures): Slack draws message
  // text a little softer (#d1d2d3) than cards, charts, data tables, container titles and alerts
  // (#f8f8f8), and secondary text (timestamp, context, image titles, video bylines) in #ababad.
  // Light values are the ones the light references already match.
  // Block Kit Builder, 6 December 2026: a modal's title is #f8f8f8 in the dark theme, lighter than
  // its body text, like the sender name (contexts/external_select/modal-input@dark).
  for (const [theme, color] of [
    ["light", "rgb(29, 28, 29)"],
    ["dark", "rgb(248, 248, 248)"],
  ] as const) {
    it(`colours a modal's title in ${theme}`, async () => {
      const page = await harness.open({
        view: { type: "modal", title: plain("Title"), blocks: [] },
        theme,
      });
      expect(
        await page.locator(".sbk-modal__title").evaluate((el) => getComputedStyle(el).color),
      ).toBe(color);
    });
  }

  describe("text colours in both themes", () => {
    /** The computed `color` (or another property) of the first match, after transitions. */
    const prop = (page: Page, selector: string, name = "color") =>
      page
        .locator(selector)
        .first()
        .evaluate((el, n) => getComputedStyle(el).getPropertyValue(n), name);
    const open = async (name: string, theme: "light" | "dark") =>
      harness.open({ ...(await fixture(name)), theme });

    const CASES: {
      what: string;
      fixture: string;
      selector: string;
      property?: string;
      light: string;
      dark: string;
    }[] = [
      {
        what: "message body text",
        fixture: "catalog/section/plain-text",
        selector: ".sbk-section__text",
        light: "rgb(29, 28, 29)",
        dark: "rgb(209, 210, 211)",
      },
      {
        what: "the sender name",
        fixture: "catalog/section/plain-text",
        selector: ".sbk-message__sender",
        light: "rgb(29, 28, 29)",
        dark: "rgb(248, 248, 248)",
      },
      {
        what: "the timestamp",
        fixture: "catalog/section/plain-text",
        selector: ".sbk-message__time",
        light: "rgb(97, 96, 97)",
        dark: "rgb(171, 171, 173)",
      },
      {
        what: "context text",
        fixture: "catalog/structure/plain-text",
        selector: ".sbk-context",
        light: "rgb(97, 96, 97)",
        dark: "rgb(171, 171, 173)",
      },
      {
        what: "an input label",
        fixture: "catalog/input/plain-text-input",
        selector: ".sbk-input__label",
        light: "rgb(29, 28, 29)",
        dark: "rgb(209, 210, 211)",
      },
      {
        what: "a card title",
        fixture: "catalog/card-and-carousel/card",
        selector: ".sbk-card__title",
        light: "rgb(29, 28, 29)",
        dark: "rgb(248, 248, 248)",
      },
      {
        what: "a card body",
        fixture: "catalog/card-and-carousel/card",
        selector: ".sbk-card__body .sbk-mrkdwn",
        light: "rgb(29, 28, 29)",
        dark: "rgb(248, 248, 248)",
      },
      {
        what: "a card subtitle",
        fixture: "catalog/card-and-carousel/card",
        selector: ".sbk-card__subtitle",
        light: "rgb(94, 93, 96)",
        dark: "rgb(154, 155, 158)",
      },
      {
        what: "a container title",
        fixture: "catalog/container/full-width",
        selector: ".sbk-container__title",
        light: "rgb(29, 28, 29)",
        dark: "rgb(248, 248, 248)",
      },
      {
        what: "a chart title",
        fixture: "catalog/data-visualization/bar-single-series",
        selector: ".sbk-dataviz__title",
        light: "rgb(29, 28, 29)",
        dark: "rgb(248, 248, 248)",
      },
      {
        what: "a data table cell",
        fixture: "catalog/table/paginated-data-table",
        selector: ".sbk-data-table__cell",
        light: "rgb(29, 28, 29)",
        dark: "rgb(248, 248, 248)",
      },
      {
        what: "the active page button",
        fixture: "catalog/table/paginated-data-table",
        selector: ".sbk-data-table__page-btn--active",
        property: "background-color",
        light: "rgb(0, 122, 90)",
        dark: "rgb(23, 126, 86)",
      },
      {
        what: "a video's provider separator",
        fixture: "extra/media/video",
        selector: ".sbk-video__separator",
        light: "rgb(94, 93, 96)",
        dark: "rgb(154, 155, 158)",
      },
      {
        what: "a multi-select's placeholder in an input block",
        fixture: "catalog/input/multi-static-select",
        selector: ".sbk-input__element .sbk-select__placeholder",
        light: "rgb(94, 93, 96)",
        dark: "rgb(154, 155, 158)",
      },
      {
        what: "the unrenderable-block message",
        fixture: "catalog/container/with-callout",
        selector: ".sbk-block-error__message",
        light: "rgb(94, 93, 96)",
        dark: "rgb(154, 155, 158)",
      },
    ];

    for (const theme of ["light", "dark"] as const) {
      for (const c of CASES) {
        it(`colours ${c.what} in ${theme}`, async () => {
          const page = await open(c.fixture, theme);
          await settle(page);
          expect(await prop(page, c.selector, c.property)).toBe(c[theme]);
        });
      }
    }

    it("draws a private channel mention in Slack's dark grey on its dark tint", async () => {
      const page = await harness.open({
        theme: "dark",
        blocks: [{ type: "section", text: { type: "mrkdwn", text: "See <#C0PRIVATE>" } }],
      });
      await settle(page);
      expect([
        await prop(page, ".sbk-mention--private"),
        await prop(page, ".sbk-mention--private", "background-color"),
      ]).toEqual(["rgba(232, 232, 232, 0.7)", "rgba(232, 232, 232, 0.13)"]);
    });

    // extra/input/more-selects@dark: a channel the app can't resolve becomes a "Private channel"
    // pill, which Slack tints with the same light grey as the private channel mention.
    it("draws a select's private channel pill on Slack's dark tint", async () => {
      const page = await harness.open({
        theme: "dark",
        blocks: [
          {
            type: "actions",
            elements: [
              {
                type: "multi_channels_select",
                action_id: "c",
                initial_channels: ["C0PRIVATE"],
              },
            ],
          },
        ],
      });
      await settle(page);
      expect([
        await prop(page, ".sbk-select__missing-channel"),
        await prop(page, ".sbk-select__missing-channel", "background-color"),
      ]).toEqual(["rgba(232, 232, 232, 0.7)", "rgba(232, 232, 232, 0.13)"]);
    });

    // extra/input/more-selects@dark: Slack's p-block_kit_max_selected_items__info is the
    // secondary text colour of the theme.
    it("writes a multi-select's item limit hint in dark's secondary grey", async () => {
      const page = await harness.open({
        theme: "dark",
        blocks: [
          {
            type: "input",
            label: { type: "plain_text", text: "Pick" },
            element: {
              type: "multi_static_select",
              action_id: "m",
              max_selected_items: 3,
              options: [{ text: { type: "plain_text", text: "One" }, value: "1" }],
            },
          },
        ],
      });
      await settle(page);
      expect(await prop(page, ".sbk-select__max-info")).toBe("rgb(185, 186, 189)");
    });

    // An input block's radio group ends with the last option's own 8px margin, as in Slack:
    // catalog/input/radio-buttons is 158px tall in both themes, like the checkboxes beside it.
    it("adds no extra space below a radio group in an input block", async () => {
      const page = await open("catalog/input/radio-buttons", "light");
      const gap = await page.evaluate(() => {
        const group = document.querySelector(".sbk-radio-buttons")!.getBoundingClientRect();
        const block = document.querySelector(".sbk-block")!.getBoundingClientRect();
        return Math.round(block.bottom - group.bottom);
      });
      expect(gap).toBe(0);
    });
  });

  // Measured in Block Kit Builder's references (catalog/input/datepicker@open+dark,
  // catalog/section/multi-static-select@dialog+dark, message/mrkdwn@dark,
  // extra/modal/form@open+dark): dark-mode text the earlier passes left on the wrong token.
  describe("leftover text colours in both themes", () => {
    const WANT = {
      light: { clear: TEXT, title: TEXT, here: TEXT, selected: "rgb(18, 100, 163)" },
      dark: {
        clear: "rgb(209, 210, 211)",
        title: "rgb(209, 210, 211)",
        here: "rgb(222, 167, 0)",
        selected: "rgb(43, 165, 206)",
      },
    } as const;
    const colour = (page: Page, selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((el) => getComputedStyle(el).color);

    for (const theme of ["light", "dark"] as const) {
      const want = WANT[theme];
      describe(theme, () => {
        it("writes the calendar's Clear selection in Slack's body text colour", async () => {
          const page = await harness.open({
            theme,
            blocks: [
              {
                type: "input",
                label: plain("Due"),
                element: { type: "datepicker", action_id: "d", initial_date: "1990-04-28" },
              },
            ],
          });
          await page.click(".sbk-datepicker__input");
          await settle(page);
          expect(await colour(page, ".sbk-calendar__clear")).toBe(want.clear);
        });

        it("titles the selection dialog in Slack's body text colour", async () => {
          const page = await harness.open({
            theme,
            blocks: [
              {
                type: "section",
                text: plain("Pick"),
                accessory: {
                  type: "multi_static_select",
                  action_id: "m",
                  placeholder: plain("Select options"),
                  options: [option("Alpha"), option("Bravo")],
                },
              },
            ],
          });
          await page.click(".sbk-section__accessory .sbk-select__control");
          await settle(page);
          expect(await colour(page, ".sbk-select-dialog__title")).toBe(want.title);
        });

        it("writes @here in Slack's broadcast colour", async () => {
          const page = await harness.open({
            theme,
            blocks: [{ type: "section", text: { type: "mrkdwn", text: "Hi <!here>" } }],
          });
          expect(await colour(page, ".sbk-mention--broadcast")).toBe(want.here);
        });

        it("marks the chosen option of an open list in Slack's selected colour", async () => {
          const page = await harness.open({
            theme,
            blocks: [
              {
                type: "actions",
                elements: [
                  {
                    type: "static_select",
                    action_id: "s",
                    options: [option("High"), option("Medium"), option("Low")],
                    initial_option: option("Medium"),
                  },
                ],
              },
            ],
          });
          await page.click(".sbk-select__control");
          await settle(page);
          expect(await colour(page, '.sbk-select__option[aria-selected="true"]')).toBe(
            want.selected,
          );
        });
      });
    }
  });

  // Slack's c-missing_text--non-existent, as extra/fidelity/rich-text-rich-text-list/many-items
  // (and its @dark) computes it once the Builder's lookup settles: an empty 120 x 8 outline sitting
  // on the baseline, in the quote bar's grey (#ddd, #35373b in dark).
  describe("unknown mentions in both themes", () => {
    const WANT = {
      light: { border: "rgb(221, 221, 221)" },
      dark: { border: "rgb(53, 55, 59)" },
    } as const;
    const outline = (page: Page, selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((el) => {
          const c = getComputedStyle(el);
          return {
            display: c.display,
            width: c.width,
            height: c.height,
            verticalAlign: c.verticalAlign,
            border: `${c.borderTopWidth} ${c.borderTopStyle} ${c.borderTopColor}`,
            borderRadius: c.borderTopLeftRadius,
            background: c.backgroundColor,
          };
        });
    const section = (element: unknown) => ({
      type: "rich_text",
      elements: [
        { type: "rich_text_section", elements: [{ type: "text", text: "Hey " }, element] },
      ],
    });

    const drawn = (theme: "light" | "dark") => ({
      display: "inline-block",
      width: "120px",
      height: "8px",
      verticalAlign: "baseline",
      border: `1px solid ${WANT[theme].border}`,
      borderRadius: "1000px",
      background: "rgba(0, 0, 0, 0)",
    });

    for (const theme of ["light", "dark"] as const) {
      describe(theme, () => {
        it("outlines a user the resolver doesn't know", async () => {
          const page = await harness.open({
            theme,
            users: {},
            blocks: [section({ type: "user", user_id: "U0123456789" })],
          });
          expect(await outline(page, ".sbk-mention--missing")).toEqual(drawn(theme));
        });

        it("outlines a user group it can't resolve", async () => {
          const page = await harness.open({
            theme,
            blocks: [section({ type: "usergroup", usergroup_id: "S0123456789" })],
          });
          expect(await outline(page, ".sbk-mention--missing")).toEqual(drawn(theme));
        });
      });
    }
  });

  // A callout's fill and border as catalog/callout/callout (green) and catalog/container/with-callout
  // (blue) compute them, and their @dark references. The text-run check sees a wrong fill through the
  // half-opacity "This content could not be displayed." notice painted over it.
  describe("callout colours in both themes", () => {
    const WANT = {
      light: {
        green: "rgb(244, 255, 219)",
        blue: "rgb(227, 248, 255)",
        border: "rgba(94, 93, 96, 0.13)",
      },
      dark: { green: "rgb(21, 34, 3)", blue: "rgb(0, 26, 45)", border: "rgba(121, 124, 129, 0.5)" },
    } as const;

    for (const theme of ["light", "dark"] as const) {
      describe(theme, () => {
        for (const colour of ["green", "blue"] as const) {
          it(`fills a ${colour} callout and draws its border`, async () => {
            const page = await harness.open({
              theme,
              blocks: [
                {
                  type: "callout",
                  background_color: colour,
                  child_blocks: [{ type: "section", text: plain("Heads up") }],
                },
              ],
            });
            const s = await style(page, ".sbk-callout");
            expect({ fill: s.backgroundColor, border: s.borderTopColor }).toEqual({
              fill: WANT[theme][colour],
              border: WANT[theme].border,
            });
          });
        }
      });
    }
  });

  // Measured in Block Kit Builder (contexts/{datepicker,timepicker}/{actions,home,modal-input}):
  // Slack draws date and time fields in its small size (28px, 13px text) in messages, and in its
  // medium size (36px, 15px text) in modals and on App Home.
  describe("date and time fields by surface", () => {
    const date = { type: "datepicker", action_id: "d", initial_date: "1990-04-28" };
    const time = { type: "timepicker", action_id: "t", initial_time: "13:37" };
    const onHome = (element: object): Mount => ({
      view: { type: "home", blocks: [{ type: "actions", elements: [element] }] },
    });
    const inModal = (element: object): Mount => ({
      view: {
        type: "modal",
        title: plain("Picker"),
        submit: plain("Submit"),
        blocks: [{ type: "input", label: plain("Label"), element }],
      },
    });
    const inMessage = (element: object): Mount => ({
      blocks: [{ type: "actions", elements: [element] }],
    });

    /** The field's box, its text size, and where its text and right-hand control sit in it. */
    const dateField = (page: Page) =>
      page.evaluate(() => {
        const field = document.querySelector(".sbk-datepicker__input")!;
        const f = field.getBoundingClientRect();
        const toggle = document.querySelector(".sbk-datepicker__toggle")!.getBoundingClientRect();
        const c = getComputedStyle(field);
        return {
          height: f.height,
          width: f.width,
          font: c.fontSize,
          textLeft: parseFloat(c.paddingLeft),
          toggle: [toggle.width, toggle.height],
        };
      });
    const timeField = (page: Page) =>
      page.evaluate(() => {
        const field = document.querySelector(".sbk-timepicker__control")!;
        const f = field.getBoundingClientRect();
        const text = document
          .querySelector(".sbk-timepicker__content-text")!
          .getBoundingClientRect();
        const chevron = document.querySelector(".sbk-timepicker__chevron")!.getBoundingClientRect();
        return {
          height: f.height,
          width: f.width,
          font: getComputedStyle(field).fontSize,
          textX: Math.round(text.left - f.left),
          chevronRight: Math.round(f.right - chevron.right),
        };
      });

    it("keeps the small date field in a message", async () => {
      const page = await harness.open(inMessage(date));
      const f = await dateField(page);
      expect([f.height, f.font, f.toggle]).toEqual([28, "13px", [28, 28]]);
    });

    it("draws the medium date field on App Home", async () => {
      const page = await harness.open(onHome(date));
      expect(await dateField(page)).toEqual({
        height: 36,
        width: 227.5,
        font: "15px",
        textLeft: 32,
        toggle: [36, 36],
      });
    });

    it("draws the medium date field in a modal's input", async () => {
      const page = await harness.open(inModal(date));
      const f = await dateField(page);
      expect([f.height, f.font, f.toggle]).toEqual([36, "15px", [36, 36]]);
    });

    it("keeps the small time field in a message", async () => {
      const page = await harness.open(inMessage(time));
      const f = await timeField(page);
      expect([f.height, f.font]).toEqual([28, "13px"]);
    });

    it("draws the medium time field on App Home", async () => {
      const page = await harness.open(onHome(time));
      expect(await timeField(page)).toEqual({
        height: 36,
        width: 190,
        font: "15px",
        textX: 33,
        chevronRight: 12,
      });
    });

    it("draws the medium time field in a modal's input", async () => {
      const page = await harness.open(inModal(time));
      const f = await timeField(page);
      expect([f.height, f.font]).toEqual([36, "15px"]);
    });

    // The calendar icon is our own drawing, in a box the size of Slack's glyph em: 13px in a
    // message's field and 15px in a modal's. `CALENDAR` is the left, top, right and bottom of its
    // shapes relative to the field (as tuned against Slack's pixels, `contexts/datepicker/actions`
    // and `contexts/datepicker/modal-input`), so a shape that moves, shrinks or goes fails.
    const CALENDAR = {
      "a message": { mount: inMessage, ink: [9.14, 8.64, 19.86, 19.3] },
      "a modal": { mount: inModal, ink: [13.32, 11.93, 25.68, 24.23] },
    } as const;
    for (const where of ["a message", "a modal"] as const) {
      it(`draws the date field's calendar icon where Slack's sits, in ${where}`, async () => {
        const page = await harness.open(CALENDAR[where].mount(date));
        const ink = await page.evaluate(() => {
          const field = document.querySelector(".sbk-datepicker__input")!.getBoundingClientRect();
          const svg = document.querySelector(".sbk-datepicker__icon")!;
          // Each shape's outline (without its stroke, which engines measure differently) taken
          // through its transforms to the screen.
          const corners = [...svg.querySelectorAll<SVGGraphicsElement>("rect, circle")].flatMap(
            (shape) => {
              const b = shape.getBBox();
              const m = shape.getScreenCTM()!;
              return [
                [b.x, b.y],
                [b.x + b.width, b.y + b.height],
              ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
            },
          );
          const xs = corners.map((p) => p.x - field.x);
          const ys = corners.map((p) => p.y - field.y);
          return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        });
        ink.forEach((v, i) => expect(Math.abs(v - CALENDAR[where].ink[i]!)).toBeLessThan(0.01));
      });
    }

    // Each part of the 15px calendar in a modal, in pixels inside the icon's box: the frame's and
    // the header's left, top, right and bottom, the frame's corner radius and stroke width, and
    // each day dot's center and radius, top row first, so a part that moves, resizes or goes fails.
    it("draws each part of the calendar where it was tuned, in a modal", async () => {
      const page = await harness.open(inModal(date));
      const parts = await page.evaluate(() => {
        const svg = document.querySelector<SVGSVGElement>(".sbk-datepicker__icon")!;
        const box = svg.getBoundingClientRect();
        const round = (v: number) => Math.round(v * 100) / 100;
        const screen = (shape: SVGGraphicsElement) => {
          const b = shape.getBBox();
          const m = shape.getScreenCTM()!;
          const p = new DOMPoint(b.x, b.y).matrixTransform(m);
          const q = new DOMPoint(b.x + b.width, b.y + b.height).matrixTransform(m);
          return [p.x - box.x, p.y - box.y, q.x - box.x, q.y - box.y].map(round);
        };
        const [frame, header] = [...svg.querySelectorAll<SVGRectElement>("rect")];
        return {
          frame: screen(frame!),
          corner: round(frame!.rx.baseVal.value),
          stroke: getComputedStyle(frame!).strokeWidth,
          header: screen(header!),
          dots: [...svg.querySelectorAll<SVGCircleElement>("circle")].map((dot) => {
            const [left, top, right, bottom] = screen(dot);
            return [
              round((left! + right!) / 2),
              round((top! + bottom!) / 2),
              round((right! - left!) / 2),
            ];
          }),
        };
      });
      expect(parts).toEqual({
        frame: [1.32, 1.43, 13.68, 13.73],
        corner: 1.12,
        stroke: "1.11px",
        header: [1.32, 3.81, 13.68, 4.92],
        dots: [
          [7.5, 6.89, 0.72],
          [10.5, 6.89, 0.72],
          [4.5, 9.2, 0.72],
          [7.5, 9.2, 0.72],
          [10.5, 9.2, 0.72],
          [4.5, 11.35, 0.72],
          [7.5, 11.35, 0.72],
          [10.5, 11.35, 0.72],
        ],
      });
    });

    it("paints the calendar's frame, header and day dots, with gaps between, in a modal", async () => {
      const page = await harness.open(inModal(date));
      const { PNG } = await import("pngjs");
      const png = PNG.sync.read(await page.locator(".sbk-datepicker__icon").screenshot());
      const at = ([x, y]: [number, number]) => png.data[(y * png.width + x) * 4]!;
      // The frame's left side, the header bar, a dot in each row and the top row's first dot.
      const ink: [number, number][] = [
        [1, 7],
        [6, 4],
        [10, 6],
        [7, 9],
        [4, 11],
      ];
      // Between the frame's top and the header, where the top row has no first dot, between two
      // dots, and below the last row.
      const gaps: [number, number][] = [
        [6, 2],
        [4, 7],
        [5, 10],
        [6, 12],
      ];
      const painted = ink.map(at);
      const clear = gaps.map(at);
      expect(painted.every((c) => c < 150)).toBe(true);
      expect(clear.every((c) => c > 240)).toBe(true);
    });

    // contexts/timepicker/modal-input@open: Slack's medium input fills the 36px field, so Chromium
    // lays its 22.5px line out on a normal one and highlights the selected time 18px tall. Ours
    // fills the field inside its border.
    it("fills the medium time field with its input, as Slack's does", async () => {
      const page = await harness.open(inModal(time));
      await page.click(".sbk-timepicker__control");
      await settle(page);
      const input = await page.evaluate(() => {
        const control = document.querySelector(".sbk-timepicker__control")!.getBoundingClientRect();
        const el = document.querySelector(".sbk-timepicker__input")!;
        const box = el.getBoundingClientRect();
        return [box.y - control.y, box.height, getComputedStyle(el).lineHeight];
      });
      expect(input).toEqual([1, 34, "22.5px"]);
    });
  });

  // Measured in Block Kit Builder (contexts/button/{actions,home}): a message's small button is at
  // least 56px wide, App Home's medium one at least 80px, so "Click me" is 80px wide there.
  // Measured in Block Kit Builder (interactive/open-modal+dark, interactive/update-message+dark,
  // and their light references): Slack tints a hovered or pressed primary or danger button with
  // `--dt_blend-mode-interaction`, darkening it in light and lightening it in dark.
  describe("primary and danger button tints", () => {
    const tints = {
      light: {
        primary: ["multiply", "rgba(10, 64, 50, 0.13)", "rgba(10, 64, 50, 0.22)"],
        danger: ["multiply", "rgba(89, 0, 15, 0.09)", "rgba(89, 0, 15, 0.22)"],
      },
      dark: {
        primary: ["lighten", "rgba(216, 245, 233, 0.08)", "rgba(216, 245, 233, 0.18)"],
        danger: ["lighten", "rgba(247, 220, 228, 0.08)", "rgba(247, 220, 228, 0.18)"],
      },
    } as const;
    const tint = (page: Page, selector: string) =>
      page.$eval(selector, (el) => {
        const s = getComputedStyle(el);
        return [s.backgroundBlendMode, s.backgroundImage];
      });

    for (const theme of ["light", "dark"] as const) {
      for (const style of ["primary", "danger"] as const) {
        const [blend, hover, pressed] = tints[theme][style];
        const selector = `.sbk-button--${style}`;
        const mount: Mount = {
          theme,
          blocks: [
            {
              type: "actions",
              elements: [{ type: "button", action_id: "b", style, text: plain("Go") }],
            },
          ],
        };

        it(`tints a hovered ${style} button in ${theme}`, async () => {
          const page = await harness.open(mount);
          await page.hover(selector);
          await settle(page);
          expect(await tint(page, selector)).toEqual([
            blend,
            `linear-gradient(${hover}, ${hover})`,
          ]);
        });

        it(`tints a pressed ${style} button in ${theme}`, async () => {
          const page = await harness.open(mount);
          await page.hover(selector);
          await page.mouse.down();
          await settle(page);
          expect(await tint(page, selector)).toEqual([
            blend,
            `linear-gradient(${pressed}, ${pressed})`,
          ]);
          await page.mouse.up();
        });
      }
    }
  });

  describe("button widths by surface", () => {
    const button = { type: "button", action_id: "b", text: plain("Click me") };
    const width = (page: Page) =>
      page.evaluate(() => document.querySelector(".sbk-button")!.getBoundingClientRect().width);

    it("widens a short button to Slack's 80px minimum on App Home", async () => {
      const page = await harness.open({
        view: { type: "home", blocks: [{ type: "actions", elements: [button] }] },
      });
      expect(await width(page)).toBe(80);
    });

    // extra/fidelity/actions/many-items: Slack's "+ N more" button pads 12px at the sides and keeps
    // every small button's 1px at the bottom, which lifts its label half a pixel.
    it('pads the "+ N more" button like Slack\'s, 1px at the bottom', async () => {
      const page = await harness.open(await fixture("extra/fidelity/actions/many-items"));
      const padding = await page.evaluate(() =>
        [".sbk-actions__more", ".sbk-button:not(.sbk-actions__more)"].map((s) => {
          const c = getComputedStyle(document.querySelector(s)!);
          return [c.paddingTop, c.paddingRight, c.paddingBottom];
        }),
      );
      expect(padding).toEqual([
        ["0px", "12px", "1px"],
        ["0px", "8px", "1px"],
      ]);
    });

    it("keeps the 56px minimum in a message", async () => {
      const page = await harness.open({
        blocks: [{ type: "actions", elements: [{ ...button, text: plain("Go") }] }],
      });
      expect(await width(page)).toBe(56);
    });
  });

  // Slack's `c-tooltip__tip` (contexts/file_input/modal-input@hover-file-1): placed on whole
  // pixels like its popovers, even over the 121.5625px "Upload File" button, and a 9px square
  // arrow whose tip sits 6px below the bubble.
  describe("tooltip placement", () => {
    const open = async () => {
      const page = await harness.open({
        view: {
          type: "modal",
          title: plain("Files"),
          blocks: [
            {
              type: "input",
              label: plain("Upload"),
              element: { type: "file_input", action_id: "f" },
            },
          ],
        },
      });
      // Room on the left, so the bubble is centred over the button rather than held at the edge,
      // and the button's macOS width, which other platforms' fonts may round to whole pixels.
      await page.addStyleTag({
        content:
          "#sbk-render{margin-left:150px!important}.sbk-file-input__button{width:121.5625px!important}",
      });
      await page.hover(".sbk-file-input__button");
      await page.waitForSelector(".sbk-tooltip");
      return page;
    };

    it("places the bubble on whole pixels over a button of fractional width", async () => {
      const page = await open();
      const { left, top, buttonWidth } = await page.evaluate(() => {
        const tip = document.querySelector(".sbk-tooltip")!.getBoundingClientRect();
        const button = document.querySelector(".sbk-file-input__button")!.getBoundingClientRect();
        return { left: tip.left, top: tip.top, buttonWidth: button.width };
      });
      expect(Number.isInteger(buttonWidth)).toBe(false);
      expect({ left: left % 1, top: top % 1 }).toEqual({ left: 0, top: 0 });
    });

    it("points its square-cornered arrow 6px below the bubble", async () => {
      const page = await open();
      const arrow = await page.$eval(".sbk-tooltip", (tip) => {
        const el = tip.querySelector<HTMLElement>(".sbk-tooltip__arrow")!;
        return {
          tip: el.getBoundingClientRect().bottom - tip.getBoundingClientRect().bottom,
          radius: getComputedStyle(el).borderTopLeftRadius,
        };
      });
      expect(arrow.radius).toBe("0px");
      expect(arrow.tip).toBeCloseTo(6, 1);
    });
  });

  // Slack's `c-wysiwyg_container__footer` gets a hairline above it while the editor holds more
  // lines than it shows (extra/fidelity/rich-text-input/many-lines), and none otherwise.
  describe("rich text input footer divider", () => {
    const DIVIDER = "rgba(29, 28, 29, 0.13) 0px -1px 0px 0px";
    const withLines = (count: number): Mount => ({
      view: {
        type: "modal",
        title: plain("New entry"),
        submit: plain("Save"),
        blocks: [
          {
            type: "input",
            label: plain("Summary"),
            element: {
              type: "rich_text_input",
              action_id: "summary",
              initial_value: {
                type: "rich_text",
                elements: [
                  {
                    type: "rich_text_section",
                    elements: [
                      {
                        type: "text",
                        text: Array.from({ length: count }, (_, i) => `Line ${i + 1}`).join("\n"),
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
      },
    });
    const footerShadow = (page: Page) =>
      page.$eval(".sbk-rich-text-input__footer", (el) => getComputedStyle(el).boxShadow);

    it("divides the footer from text that runs past the editor", async () => {
      const page = await harness.open(withLines(12));
      expect(await footerShadow(page)).toBe(DIVIDER);
    });

    it("leaves the footer undivided while every line shows", async () => {
      const page = await harness.open(withLines(2));
      expect(await footerShadow(page)).toBe("none");
    });

    it("divides the footer once typing runs past the editor", async () => {
      const page = await harness.open(withLines(2));
      await page.click(".sbk-rich-text-input__editor");
      await page.keyboard.press("End");
      for (let i = 0; i < 10; i++) await page.keyboard.press("Shift+Enter");
      expect(await footerShadow(page)).toBe(DIVIDER);
    });
  });

  describe("field placeholders", () => {
    const inModal = (element: object): Mount => ({
      view: {
        type: "modal",
        title: plain("Fields"),
        submit: plain("Submit"),
        blocks: [{ type: "input", label: plain("Label"), element }],
      },
    });
    const inMessage = (...elements: object[]): Mount => ({
      blocks: [{ type: "actions", elements }],
    });

    // Every placeholder colour the Builder references record (`[data-ref]::placeholder`, e.g.
    // `catalog/actions/all-selects@pick`, `extra/fidelity/number-input/long-content`) is Slack's
    // `content-ter`: #5e5d60 in light and #9a9b9e in dark.
    const FIELDS: { what: string; mount: Mount; selector: string }[] = [
      {
        what: "a users select",
        mount: inMessage({ type: "users_select", action_id: "u", placeholder: plain("Pick") }),
        selector: ".sbk-select__input",
      },
      {
        what: "a static select",
        mount: inMessage({
          type: "static_select",
          action_id: "s",
          options: [option("Alpha")],
        }),
        selector: ".sbk-select__input",
      },
      {
        what: "a text input",
        mount: inModal({ type: "url_text_input", action_id: "url" }),
        selector: ".sbk-text-input",
      },
      {
        what: "a time picker",
        mount: inMessage({ type: "timepicker", action_id: "t" }),
        selector: ".sbk-timepicker__input",
      },
      {
        what: "a date picker",
        mount: inMessage({ type: "datepicker", action_id: "d" }),
        selector: ".sbk-datepicker__input",
      },
    ];
    for (const [theme, expected] of [
      ["light", CONTENT_TER],
      ["dark", "rgb(154, 155, 158)"],
    ] as const) {
      for (const f of FIELDS) {
        it(`paints ${f.what}'s placeholder in Slack's content-ter in ${theme}`, async () => {
          const page = await harness.open({ ...f.mount, theme });
          const color = await page
            .locator(f.selector)
            .first()
            .evaluate((el) => getComputedStyle(el, "::placeholder").color);
          expect(color).toBe(expected);
        });
      }
    }

    // Block Kit Builder: an email or URL input's text starts 28px in, after its icon, in a modal
    // as in a message (`contexts/url_text_input/modal-input`, `contexts/email_text_input/modal-input`).
    for (const type of ["url_text_input", "email_text_input"]) {
      it(`starts a ${type}'s text 28px in, after its icon, in a modal`, async () => {
        const page = await harness.open(inModal({ type, action_id: "f" }));
        const padding = await page
          .locator(".sbk-text-input")
          .evaluate((el) => getComputedStyle(el).paddingLeft);
        expect(padding).toBe("28px");
      });
    }

    // Slack centers its envelope and link icons in a 24px box 4px into the field: 13px in a
    // message's 28px field (`extra/input/text-inputs`), 15px in a modal's 36px one
    // (`contexts/email_text_input/modal-input`). Ours sits 1px and 0.5px lower than Slack's glyph
    // box, where a snapped SVG paints the pixel rows Slack's glyph does. `INK` is the left, top,
    // right and bottom of the drawing's shapes relative to the field, as tuned against Slack's
    // pixels, so a shape that moves, shrinks, turns or flips inside the box fails too.
    const ICONS = {
      "a message": { mount: inMessage, box: [9.5, 8.5, 13, 13] },
      "a modal": { mount: inModal, box: [8.5, 11, 15, 15] },
    } as const;
    const INK = {
      "a message": {
        email_text_input: [10.17, 9.98, 20.92, 18.32],
        url_text_input: [10.2, 8.81, 20.9, 19.5],
      },
      "a modal": {
        email_text_input: [9.28, 12.71, 21.68, 22.33],
        url_text_input: [9.31, 11.35, 21.65, 23.69],
      },
    } as const;
    for (const where of ["a message", "a modal"] as const) {
      const { mount, box } = ICONS[where];
      for (const type of ["email_text_input", "url_text_input"] as const) {
        it(`places a ${type}'s icon where Slack puts it, in ${where}`, async () => {
          const page = await harness.open(mount({ type, action_id: "f" }));
          const icon = await page.evaluate(() => {
            const field = document.querySelector(".sbk-text-input")!.getBoundingClientRect();
            const svg = document.querySelector<SVGSVGElement>(".sbk-text-input__icon")!;
            const r = svg.getBoundingClientRect();
            // Each shape's outline (without its stroke, which engines measure differently) taken
            // through its transforms to the screen.
            const corners = [...svg.querySelectorAll<SVGGraphicsElement>("rect, path")].flatMap(
              (shape) => {
                const b = shape.getBBox();
                const m = shape.getScreenCTM()!;
                return [
                  [b.x, b.y],
                  [b.x + b.width, b.y],
                  [b.x, b.y + b.height],
                  [b.x + b.width, b.y + b.height],
                ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
              },
            );
            const xs = corners.map((p) => p.x - field.x);
            const ys = corners.map((p) => p.y - field.y);
            return {
              box: [r.x - field.x, r.y - field.y, r.width, r.height],
              ink: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
            };
          });
          expect(icon.box).toEqual([...box]);
          icon.ink.forEach((v, i) => expect(Math.abs(v - INK[where][type][i]!)).toBeLessThan(0.01));
        });
      }
    }

    // The parts' strokes, corners and color, which the extents above don't see: the envelope's
    // frame and flap, and the link's two loops, in Slack's secondary content color.
    it("strokes and rounds the email and URL icons' parts as tuned, in Slack's icon color", async () => {
      const parts = async (type: string) => {
        const page = await harness.open(inModal({ type, action_id: "f" }));
        return page.evaluate(() => {
          const svg = document.querySelector<SVGSVGElement>(".sbk-text-input__icon")!;
          return {
            color: getComputedStyle(svg).color,
            shapes: [...svg.querySelectorAll<SVGGraphicsElement>("rect, path")].map((shape) => [
              shape.tagName,
              getComputedStyle(shape).strokeWidth,
              shape instanceof SVGRectElement
                ? Math.round(shape.rx.baseVal.value * 1000) / 1000
                : null,
            ]),
          };
        });
      };
      expect(await parts("email_text_input")).toEqual({
        color: "rgb(69, 68, 71)",
        shapes: [
          ["rect", "1.1px", 1.95],
          ["path", "1.065px", null],
        ],
      });
      expect(await parts("url_text_input")).toEqual({
        color: "rgb(69, 68, 71)",
        shapes: [
          ["rect", "1px", 2],
          ["rect", "1px", 2],
        ],
      });
    });

    /** The red channel of each screenshot pixel `[x, y]` of the field's icon. */
    const iconPixels = async (page: Page, points: [number, number][]) => {
      const { PNG } = await import("pngjs");
      const png = PNG.sync.read(await page.locator(".sbk-text-input__icon").screenshot());
      return points.map(([x, y]) => png.data[(y * png.width + x) * 4]!);
    };

    // The icons are outlines: their strokes paint and the space they enclose shows the field. At
    // 15px on a modal the icon's screenshot is 16px square and starts a pixel above and left of
    // its drawing.
    it("paints the envelope's frame and flap and leaves the rest of it clear, in a modal", async () => {
      const page = await harness.open(inModal({ type: "email_text_input", action_id: "f" }));
      // The frame's left side and the flap's point, then inside the frame above and below the flap.
      const [frame, flap, above, below] = await iconPixels(page, [
        [1, 6],
        [7, 8],
        [3, 9],
        [7, 10],
      ]);
      expect([frame, flap].every((c) => c! < 130)).toBe(true);
      expect([above, below].every((c) => c! > 250)).toBe(true);
    });

    it("paints the link's two loops and leaves their middles clear, in a modal", async () => {
      const page = await harness.open(inModal({ type: "url_text_input", action_id: "f" }));
      // Each loop's outer edge and where they cross, then the middle of each loop.
      const [upper, lower, crossing, upperHole, lowerHole] = await iconPixels(page, [
        [13, 4],
        [2, 10],
        [7, 8],
        [10, 4],
        [4, 10],
      ]);
      expect([upper, lower, crossing].every((c) => c! < 130)).toBe(true);
      expect([upperHole, lowerHole].every((c) => c! > 250)).toBe(true);
    });

    /** How far in from the control's outer right edge the select's text has to stop. */
    const textInset = (page: Page) =>
      page.evaluate(() => {
        const control = document.querySelector(".sbk-select__control")!.getBoundingClientRect();
        const input = document.querySelector<HTMLInputElement>(".sbk-select__input")!;
        const contentRight =
          input.getBoundingClientRect().right - parseFloat(getComputedStyle(input).paddingRight);
        return Math.round(control.right - contentRight);
      });
    const conversations = inMessage({
      type: "conversations_select",
      action_id: "c",
      placeholder: plain("Select private conversation"),
    });

    // Slack's select field is the whole box, with the chevron laid over its right edge, so a long
    // placeholder runs under the chevron to the field's 8px padding (`catalog/actions/
    // filtered-conversations-select`: "Select private conversation" fits on one 154px line).
    it("lets a select's placeholder run under the chevron, as Slack's field does", async () => {
      const page = await harness.open(conversations);
      // The text ends at the field's 8px padding, past its 1px border.
      expect(await textInset(page)).toBe(9);
    });

    // extra/fidelity/static-select/long-content@open: focused, Slack's small field pads its input
    // 28px on the right instead of 8px, so the placeholder or query ends before the chevron.
    it("stops a focused select's text before the chevron, as Slack's field does", async () => {
      const page = await harness.open(conversations);
      await page.focus(".sbk-select__input");
      expect(await textInset(page)).toBe(29);
    });

    // contexts/static_select/modal-input@open: Slack's medium field pads its input 32px in every
    // state, so its text stops 33px in (past the 1px border), focused or not, before the chevron.
    it("stops a medium select's text 33px in, focused or not, as Slack's does", async () => {
      const page = await harness.open(
        inModal({ type: "static_select", action_id: "s", options: [option("Alpha")] }),
      );
      const rest = await textInset(page);
      await page.focus(".sbk-select__input");
      expect([rest, await textInset(page)]).toEqual([33, 33]);
    });
  });

  describe("theme colours", () => {
    const controls = (theme: "light" | "dark"): Mount => ({
      theme,
      blocks: [
        {
          type: "actions",
          elements: [
            {
              type: "static_select",
              action_id: "s",
              placeholder: plain("Pick one"),
              options: [option("Alpha"), option("Bravo")],
            },
            { type: "timepicker", action_id: "t", initial_time: "13:00" },
            { type: "datepicker", action_id: "d" },
            { type: "button", action_id: "b", text: plain("Go") },
          ],
        },
      ],
    });

    /** The computed properties of the first match, as `name: value` for a readable diff. */
    const read = (page: Page, selector: string, props: string[], pseudo?: string) =>
      page
        .locator(selector)
        .first()
        .evaluate(
          (el, [names, pseudoEl]) => {
            const c = getComputedStyle(el, (pseudoEl as string | undefined) ?? null);
            return Object.fromEntries((names as string[]).map((n) => [n, c.getPropertyValue(n)]));
          },
          [props, pseudo] as const,
        );

    const EXPECTED = {
      light: {
        selectBorder: "rgb(124, 122, 127)",
        listBg: "rgb(248, 248, 248)",
        listShadow: "rgba(29, 28, 29, 0.13) 0px 0px 0px 1px, rgba(0, 0, 0, 0.12) 0px 5px 10px 0px",
        highlight: { "background-color": "rgb(18, 100, 163)", color: "rgb(255, 255, 255)" },
        buttonHover: "rgb(248, 248, 248)",
        iconButtonHover: "rgb(234, 234, 234)",
        calendarBg: "rgb(255, 255, 255)",
        calendarShadow:
          "rgba(29, 28, 29, 0.13) 0px 0px 0px 1px, rgba(0, 0, 0, 0.08) 0px 4px 12px 0px",
        day: "rgb(29, 28, 29)",
        grid: "rgb(221, 221, 221)",
        today: "rgb(18, 100, 163)",
      },
      dark: {
        selectBorder: "rgb(121, 124, 129)",
        listBg: "rgb(26, 29, 33)",
        listShadow:
          "rgba(232, 232, 232, 0.13) 0px 0px 0px 1px, rgba(0, 0, 0, 0.12) 0px 5px 10px 0px",
        highlight: { "background-color": "rgb(18, 100, 163)", color: "rgb(255, 255, 255)" },
        buttonHover: "rgb(26, 29, 33)",
        iconButtonHover: "rgb(33, 36, 40)",
        calendarBg: "rgb(26, 29, 33)",
        calendarShadow:
          "rgba(232, 232, 232, 0.13) 0px 0px 0px 1px, rgba(0, 0, 0, 0.08) 0px 4px 12px 0px",
        day: "rgb(209, 210, 211)",
        grid: "rgb(53, 55, 59)",
        today: "rgb(43, 165, 206)",
      },
    } as const;

    for (const theme of ["light", "dark"] as const) {
      const want = EXPECTED[theme];

      describe(theme, () => {
        it("draws the select field's border", async () => {
          const page = await harness.open(controls(theme));
          expect(await read(page, ".sbk-select__control", ["border-top-color"])).toEqual({
            "border-top-color": want.selectBorder,
          });
        });

        it("opens the select list on Slack's surface, ring and highlight", async () => {
          const page = await harness.open(controls(theme));
          await page.click(".sbk-select__control");
          await settle(page);
          expect(await read(page, ".sbk-select__menu", ["background-color", "box-shadow"])).toEqual(
            { "background-color": want.listBg, "box-shadow": want.listShadow },
          );
          // The blue highlight is the keyboard's; the list opens on Slack's grey typed highlight.
          await page.keyboard.press("ArrowDown");
          await settle(page);
          expect(
            await read(page, ".sbk-select__option[data-active]", ["background-color", "color"]),
          ).toEqual(want.highlight);
        });

        it("opens the time list on the same surface and ring", async () => {
          const page = await harness.open(controls(theme));
          await page.click(".sbk-timepicker__control");
          await settle(page);
          expect(
            await read(page, ".sbk-timepicker__menu", ["background-color", "box-shadow"]),
          ).toEqual({ "background-color": want.listBg, "box-shadow": want.listShadow });
        });

        it("fills a hovered default button", async () => {
          const page = await harness.open(controls(theme));
          await page.hover(".sbk-button");
          await settle(page);
          expect(await read(page, ".sbk-button", ["background-color"])).toEqual({
            "background-color": want.buttonHover,
          });
        });

        it("fills a hovered icon button", async () => {
          const page = await harness.open({
            ...(await fixture("catalog/agents/message-feedback")),
            theme,
          });
          await page.hover(".sbk-icon-button");
          await settle(page);
          expect(await read(page, ".sbk-icon-button", ["background-color"])).toEqual({
            "background-color": want.iconButtonHover,
          });
        });

        it("draws the calendar's surface, days, grid and today", async () => {
          const page = await harness.open(controls(theme));
          await page.click(".sbk-datepicker__input");
          await page.mouse.move(790, 690);
          await settle(page);
          expect(
            await read(page, ".sbk-datepicker__popup", ["background-color", "box-shadow"]),
          ).toEqual({ "background-color": want.calendarBg, "box-shadow": want.calendarShadow });
          // With no initial date the calendar opens on this month, so today is in view.
          const day =
            ".sbk-calendar__cell:not(.sbk-calendar__cell--empty, .sbk-calendar__cell--today)";
          expect(await read(page, day, ["color", "border-top-color"])).toEqual({
            color: want.day,
            "border-top-color": want.grid,
          });
          expect({
            text: (await read(page, ".sbk-calendar__cell--today", ["color"])).color,
            ring: (await read(page, ".sbk-calendar__cell--today", ["border-top-color"], "::after"))[
              "border-top-color"
            ],
          }).toEqual({ text: want.today, ring: want.today });
        });
      });
    }
  });

  describe("hover on touch screens", () => {
    const controls: Mount = {
      blocks: [
        {
          type: "actions",
          elements: [
            { type: "button", action_id: "b", text: plain("Go") },
            { type: "overflow", action_id: "o", options: [option("Edit"), option("Share")] },
            { type: "datepicker", action_id: "d", initial_date: "1990-04-28" },
          ],
        },
      ],
    };
    const fill = (page: Page, selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((el) => getComputedStyle(el).backgroundColor);
    const NEXT_MONTH = '.sbk-calendar__nav[aria-label="Next month"]';

    it("leaves no hover wash on the calendar's month button after a tap", async () => {
      const page = await harness.open(controls, { touch: true });
      await page.tap(".sbk-datepicker__input");
      await page.tap(NEXT_MONTH);
      await settle(page);
      expect(await fill(page, NEXT_MONTH)).toBe("rgba(0, 0, 0, 0)");
    });

    it("leaves the overflow button as it was before the tap", async () => {
      const page = await harness.open(controls, { touch: true });
      const before = await fill(page, ".sbk-overflow__button");
      await page.tap(".sbk-overflow__button");
      await page.keyboard.press("Escape");
      await settle(page);
      expect(await fill(page, ".sbk-overflow__button")).toBe(before);
    });

    // Chromium's emulated tap leaves the button in :active as well as :hover afterwards, which
    // paints Slack's pressed grey (rightly, for a pressed button); a real touch ends :active when
    // the finger lifts. Firefox and WebKit end it, so they show whether the hover fill stays.
    it.if(engine !== "chromium")("leaves a button as it was before the tap", async () => {
      const page = await harness.open(controls, { touch: true });
      const before = await fill(page, ".sbk-button");
      await page.tap(".sbk-button");
      await settle(page);
      expect(await fill(page, ".sbk-button")).toBe(before);
    });

    it("still washes the month button under a mouse pointer", async () => {
      const page = await harness.open(controls);
      await page.click(".sbk-datepicker__input");
      await page.hover(NEXT_MONTH);
      await settle(page);
      expect(await fill(page, NEXT_MONTH)).toBe("rgba(29, 155, 209, 0.1)");
    });
  });

  // Slack sets the y-axis title on a horizontal 18px line and turns it -90 degrees around the middle
  // of the plot (catalog/data-visualization/bar-multi-series). Vertical text would put the same
  // words in the same place, but rasterize the letters differently.
  describe("chart y-axis title", () => {
    for (const [what, title] of [
      ["a short title", "Messages"],
      ["a title longer than the plot", "Messages sent by everyone in the workspace each day"],
    ] as const) {
      it(`turns ${what} on one horizontal line, centered on the plot`, async () => {
        const chart = await fixture("catalog/data-visualization/bar-multi-series");
        const block = chart.blocks![0] as { chart: { axis_config: { y_label?: string } } };
        block.chart.axis_config.y_label = title;
        const page = await harness.open(chart);
        const drawn = await page.getByText(title, { exact: true }).evaluate((el) => {
          const text = el.getBoundingClientRect();
          const plot = document.querySelector(".sbk-dataviz__body")!.getBoundingClientRect();
          return {
            writingMode: getComputedStyle(el).writingMode,
            thickness: Math.round(text.width),
            // 8px below the chart's top and 26px above its bottom, Slack's plot area.
            offCenter: Math.round(
              Math.abs(text.top + text.height / 2 - (plot.top + 8 + plot.bottom - 26) / 2),
            ),
          };
        });
        expect(drawn).toEqual({ writingMode: "horizontal-tb", thickness: 18, offCenter: 0 });
      });
    }
  });

  // Measured in Block Kit Builder (catalog/data-visualization/area-multi-series and its @dark
  // reference): each area's fill, at 0.7 opacity, in both themes.
  describe("chart fills", () => {
    const AREA_FILLS = {
      light: ["rgb(255, 237, 229)", "rgb(227, 255, 243)"],
      dark: ["rgb(56, 16, 0)", "rgb(5, 36, 27)"],
    } as const;

    for (const theme of ["light", "dark"] as const) {
      it(`fills each area with Slack's ${theme} tint`, async () => {
        const page = await harness.open({
          ...(await fixture("catalog/data-visualization/area-multi-series")),
          theme,
        });
        const fills = await page.evaluate(() =>
          [...document.querySelectorAll("path[fill-opacity]")].map((p) => {
            const c = getComputedStyle(p);
            return [c.fill, c.fillOpacity];
          }),
        );
        expect(fills).toEqual(AREA_FILLS[theme].map((fill) => [fill, "0.7"]));
      });

      // Slack strokes a chart's gridlines and axis in its chart border, #5e5d6021 in light and
      // #797c814d in dark (extra/charts/area-twelve-series@dark).
      it(`strokes the gridlines and axis with Slack's ${theme} chart border`, async () => {
        const page = await harness.open({
          ...(await fixture("catalog/data-visualization/line-single-series")),
          theme,
        });
        const strokes = await page.evaluate(() => [
          ...new Set(
            [...document.querySelectorAll(".sbk-chart__svg line:not(.sbk-chart__pointer)")].map(
              (l) => getComputedStyle(l).stroke,
            ),
          ),
        ]);
        expect(strokes).toEqual([
          theme === "dark" ? "rgba(121, 124, 129, 0.3)" : "rgba(94, 93, 96, 0.13)",
        ]);
      });

      // Slack's chart card is the page's color, #fff or #1a1d21 in dark
      // (catalog/data-visualization/line-single-series@dark).
      it(`fills the chart card with the ${theme} page color`, async () => {
        const page = await harness.open({
          ...(await fixture("catalog/data-visualization/line-single-series")),
          theme,
        });
        const background = await page
          .locator(".sbk-dataviz")
          .evaluate((el) => getComputedStyle(el).backgroundColor);
        expect(background).toBe(theme === "dark" ? "rgb(26, 29, 33)" : "rgb(255, 255, 255)");
        // It is the page's color, so a themed --sbk-bg reaches it too.
        const themed = await page.locator(".sbk-dataviz").evaluate((el) => {
          const root = el.closest<HTMLElement>("[data-theme]") ?? document.documentElement;
          root.style.setProperty("--sbk-bg", "rgb(1, 2, 3)");
          return getComputedStyle(el).backgroundColor;
        });
        expect(themed).toBe("rgb(1, 2, 3)");
      });

      // Slack separates pie slices with a 2px line in the page colour: #fff, or #1a1d21 in dark.
      it(`separates pie slices with the ${theme} page colour`, async () => {
        const page = await harness.open({
          ...(await fixture("catalog/data-visualization/pie-multi-segment")),
          theme,
        });
        const strokes = await page.evaluate(() => [
          ...new Set(
            [...document.querySelectorAll('svg[aria-label="Pie chart"] path')].map((p) => {
              const c = getComputedStyle(p);
              return `${c.stroke} ${c.strokeWidth}`;
            }),
          ),
        ]);
        expect(strokes).toEqual([
          `${theme === "dark" ? "rgb(26, 29, 33)" : "rgb(255, 255, 255)"} 2px`,
        ]);
      });
    }
  });

  // Measured from Block Kit Builder's slack_file references: Slack draws a workspace file from its
  // 800px thumbnail at 2x, so a 1254px square logo shows at 400 x 400 in a 432px-wide message and
  // fills the width (320 x 320) on mobile, while an image_url of the same size fills the message.
  describe("image block sizes", () => {
    const FILE = "https://files.slack.com/files-pri/T0000001-F0000001/file";
    const image = (source: object) => [{ type: "image", ...source, alt_text: "logo" }];
    for (const theme of ["light", "dark"] as const) {
      it(`${theme}: caps a resolved slack_file at 400 x 400`, async () => {
        const page = await harness.open({
          blocks: image({ slack_file: { url: FILE } }),
          slackFiles: { [FILE]: { url: GREEN_SQUARE, size: 400_401 } },
          theme,
        });
        expect(await greenExtent(page, ".sbk-image__frame")).toEqual({ width: 400, height: 400 });
      });

      it(`${theme}: keeps a slack_file square within a narrow message`, async () => {
        const page = await harness.open(
          {
            blocks: image({ slack_file: { url: FILE } }),
            slackFiles: { [FILE]: { url: GREEN_SQUARE } },
            theme,
          },
          { viewport: { width: 300, height: 700 } },
        );
        const { width, height } = await greenExtent(page, ".sbk-image__frame");
        expect(width).toBeLessThan(300);
        expect(Math.abs(width - height)).toBeLessThanOrEqual(1);
      });

      it(`${theme}: lets an image_url fill the message`, async () => {
        const page = await harness.open({ blocks: image({ image_url: GREEN_SQUARE }), theme });
        expect((await greenExtent(page, ".sbk-image__frame")).width).toBeGreaterThan(400);
      });
    }
  });

  // Measured in Block Kit Builder's Mobile preview (400px; blocks 320px wide) against its Desktop
  // one (512px; blocks 432px): what changes when a message is narrow.
  describe("narrow messages", () => {
    const DESKTOP = { width: 800, height: 900 };
    const PHONE = { width: 390, height: 844 };

    // The video box is min(360px, block - 24px) wide at Slack's 360:283 shape: 360 x 283 on
    // desktop, 296 x 233 in a 320px block.
    for (const [label, viewport] of [
      ["desktop", DESKTOP],
      ["a phone", PHONE],
    ] as const) {
      it(`sizes a video's box like Slack on ${label}`, async () => {
        const page = await harness.open(await fixture("extra/media/video"), { viewport });
        const [block, frame] = await Promise.all(
          [".sbk-block", ".sbk-video__frame"].map((s) => page.locator(s).first().boundingBox()),
        );
        const width = Math.min(360, block!.width - 24);
        expect([Math.round(frame!.width * 10) / 10, Math.round(frame!.height * 10) / 10]).toEqual([
          Math.round(width * 10) / 10,
          Math.round(((width * 283) / 360) * 10) / 10,
        ]);
      });

      // extra/fidelity/video/long-content: Slack's title link and description sit straight in
      // p-video_block__body, so they wrap at the block's width (432px, or 320px on a phone), not
      // at the video box's.
      it(`wraps a video's title and description at the block's width on ${label}`, async () => {
        const page = await harness.open(await fixture("extra/fidelity/video/long-content"), {
          viewport,
        });
        const [block, title, description] = await Promise.all(
          [".sbk-block", ".sbk-video__title", ".sbk-video__description"].map((s) =>
            page.locator(s).first().boundingBox(),
          ),
        );
        expect([title!.width, description!.width]).toEqual([block!.width, block!.width]);
      });

      // extra/fidelity/video/long-content: Slack's caret sits in a nowrap c-message_attachment__
      // media_trigger after a space, so it takes the title's last word with it onto a new line
      // ("all") rather than wrapping on its own. Narrowed a pixel at a time, the caret never
      // starts a line.
      it(`keeps a video's caret on the line of the title's last word on ${label}`, async () => {
        const page = await harness.open(await fixture("extra/fidelity/video/long-content"), {
          viewport,
        });
        const alone = await page.evaluate(() => {
          const video = document.querySelector<HTMLElement>(".sbk-video")!;
          const widths: number[] = [];
          for (let width = video.clientWidth; width >= 200; width--) {
            video.style.width = `${width}px`;
            const rects = document.querySelector(".sbk-video__title a")!.getClientRects();
            const caret = document.querySelector(".sbk-video__expand")!.getBoundingClientRect();
            if (caret.top >= rects[rects.length - 1]!.bottom) widths.push(width);
          }
          return widths;
        });
        expect(alone).toEqual([]);
      });
    }

    // catalog/data-visualization/*@mobile: Slack keeps a chart card 400px wide in a 320px block,
    // inside a scroller as wide as the block (its scrollContainer: overflow auto, max-width 100%).
    // The last category ("Fri") starts out of view and scrolls into it; the plot inside is laid
    // out as at 400px (bar-single-series@mobile: "Mon" centred 104px into the 374px plot, 117px
    // from the card's edge). The menu button rides on the card, so it starts out of view too
    // (area-multi-series@hover-menu-1+mobile: Slack's chartActionsGroup sits inside the scroller).
    it("keeps a chart card 400px wide in a narrow message and scrolls it sideways", async () => {
      const page = await harness.open(
        await fixture("catalog/data-visualization/bar-single-series"),
        {
          viewport: PHONE,
        },
      );
      await settle(page);
      const geometry = await page.evaluate(() => {
        const card = document.querySelector(".sbk-dataviz")!.getBoundingClientRect();
        const ticks = [...document.querySelectorAll(".sbk-chart__tick")].filter((t) =>
          ["Mon", "Fri"].includes(t.textContent ?? ""),
        );
        const centre = (t: Element) => {
          const r = t.getBoundingClientRect();
          return r.x + r.width / 2 - card.x;
        };
        const message = document.querySelector(".sbk-message, .sbk-root")!.getBoundingClientRect();
        const fri = ticks.find((t) => t.textContent === "Fri")!.getBoundingClientRect();
        const menu = document
          .querySelector(".sbk-hover-actions--chart .sbk-hover-actions__button")!
          .getBoundingClientRect();
        return {
          width: Math.round(card.width),
          mon: Math.round(centre(ticks.find((t) => t.textContent === "Mon")!)),
          friVisible: fri.x + fri.width / 2 < message.right,
          menuVisible: menu.right <= message.right,
          pageScrolls: document.documentElement.scrollWidth > window.innerWidth,
        };
      });
      expect(geometry).toEqual({
        width: 400,
        mon: 117,
        friVisible: false,
        menuVisible: false,
        pageScrolls: false,
      });
      const scrolled = await page.evaluate(() => {
        const block = document.querySelector(".sbk-block")!.getBoundingClientRect();
        const scroller = document.querySelector<HTMLElement>(".sbk-dataviz-scroll")!;
        scroller.scrollLeft = scroller.scrollWidth;
        const fri = [...document.querySelectorAll(".sbk-chart__tick")]
          .find((t) => t.textContent === "Fri")!
          .getBoundingClientRect();
        const menu = document
          .querySelector(".sbk-hover-actions--chart .sbk-hover-actions__button")!
          .getBoundingClientRect();
        return {
          scroller: [Math.round(scroller.clientWidth), scroller.scrollWidth],
          blockWidth: Math.round(block.width),
          friVisible: fri.x + fri.width / 2 < block.right,
          menuVisible: menu.right <= block.right,
        };
      });
      expect(scrolled).toEqual({
        scroller: [scrolled.blockWidth, 400],
        blockWidth: scrolled.blockWidth,
        friVisible: true,
        menuVisible: true,
      });
    });

    // catalog/data-visualization/pie-*@mobile: the plot narrows to 374px but stays 360px tall,
    // and the pie keeps its 144px radius, centred in the narrower plot (at 187, not 203).
    it("keeps a pie at Slack's size in a narrow message", async () => {
      const page = await harness.open(
        await fixture("catalog/data-visualization/pie-multi-segment"),
        { viewport: PHONE },
      );
      await settle(page);
      const pie = await page.evaluate(() => {
        const svg = document.querySelector(".sbk-chart__svg--pie")!;
        const box = svg.getBoundingClientRect();
        // The slices' geometry in the SVG's own units, without their 2px separating stroke.
        const slices = [...document.querySelectorAll<SVGGraphicsElement>(".sbk-chart__slice")].map(
          (s) => s.getBBox(),
        );
        const left = Math.min(...slices.map((b) => b.x));
        const right = Math.max(...slices.map((b) => b.x + b.width));
        const top = Math.min(...slices.map((b) => b.y));
        return {
          size: [Math.round(box.width), Math.round(box.height)],
          viewBox: svg.getAttribute("viewBox"),
          centre: Math.round((left + right) / 2),
          top: Math.round(top),
        };
      });
      expect(pie).toEqual({ size: [374, 360], viewBox: "0 0 374 360", centre: 187, top: 36 });
    });

    // extra/context/mixed@mobile: a context block that wraps in a 320px block stacks its rows with
    // no gap, a 26px row holding images on a 22.5px text row (Slack's p-context_block is 48px).
    it("stacks a wrapped context block's rows without a gap on a phone", async () => {
      const page = await harness.open(await fixture("extra/context/mixed"), { viewport: PHONE });
      const context = await page.locator(".sbk-context").first().boundingBox();
      expect(Math.round(context!.height)).toBe(48);
    });
  });

  // Every container captured since 2026-10-07 (catalog/container/media-preview, with-image,
  // data-entry-form, extra/fidelity/container/*): Slack's containerBlock keeps 16px above and 8px
  // below the card, inside its block (the block wrapper is 16 + card + 8 tall).
  describe("container spacing", () => {
    it("keeps 16px above a container's card and 8px below it", async () => {
      const page = await harness.open(await fixture("catalog/container/media-preview"));
      const [block, card] = await Promise.all(
        [".sbk-block--container", ".sbk-container"].map((s) =>
          page.locator(s).first().boundingBox(),
        ),
      );
      expect([card!.y - block!.y, block!.y + block!.height - (card!.y + card!.height)]).toEqual([
        16, 8,
      ]);
    });
  });

  // Measured in Block Kit Builder's Mobile preview (400px; blocks 320px wide) against its Desktop
  // one (512px; blocks 432px).
  describe("narrow datetime picker", () => {
    const DESKTOP = { width: 800, height: 900 };
    const PHONE = { width: 390, height: 844 };

    // Slack's c-date_time_picker wraps: each field is 208px at most two to a row, 8px apart, and
    // grows to fill a row on its own when two don't fit (312px each in a phone's 320px block).
    for (const [label, viewport, stacked] of [
      ["side by side on desktop", DESKTOP, false],
      ["stacked on a phone", PHONE, true],
    ] as const) {
      it(`lays out a datetime picker's fields ${label}`, async () => {
        const page = await harness.open(await fixture("contexts/datetimepicker/actions"), {
          viewport,
        });
        const [picker, date, time] = await Promise.all(
          [
            ".sbk-datetimepicker",
            ".sbk-datetimepicker .sbk-datepicker__input",
            ".sbk-datetimepicker__column + .sbk-datetimepicker__column .sbk-datetimepicker__control",
          ].map((s) => page.locator(s).first().boundingBox()),
        );
        const round = (n: number) => Math.round(n);
        expect(
          stacked
            ? [
                round(time!.x - date!.x),
                round(time!.y - (date!.y + date!.height)),
                round(date!.width),
                round(time!.width),
              ]
            : [
                round(time!.x - (date!.x + date!.width)),
                round(time!.y - date!.y),
                round(date!.width),
                round(time!.width),
              ],
        ).toEqual(
          stacked
            ? [0, 8, round(picker!.width), round(picker!.width)]
            : [8, 0, round((picker!.width - 8) / 2), round((picker!.width - 8) / 2)],
        );
      });
    }
  });
});

/** A solid green 72 x 36 image, served inline: the harness answers every network request 404. */
const WIDE_GREEN_ICON = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="72" height="36"><rect width="72" height="36" fill="#00c800"/></svg>',
)}`;

/** A solid green 1254 x 1254 image, the size of the logo the slack_file references use. */
const GREEN_SQUARE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1254" height="1254"><rect width="1254" height="1254" fill="#00c800"/></svg>',
)}`;

/** How far the green image paints along the element's middle row and middle column, at 1x. */
async function greenExtent(page: Page, selector: string) {
  const { PNG } = await import("pngjs");
  const png = PNG.sync.read(
    await page.locator(selector).first().screenshot({ animations: "disabled" }),
  );
  const green = (x: number, y: number) => {
    const i = (y * png.width + x) * 4;
    return png.data[i]! < 60 && png.data[i + 1]! > 160 && png.data[i + 2]! < 60;
  };
  const midX = Math.floor(png.width / 2);
  const midY = Math.floor(png.height / 2);
  let width = 0;
  let height = 0;
  for (let x = 0; x < png.width; x++) if (green(x, midY)) width++;
  for (let y = 0; y < png.height; y++) if (green(midX, y)) height++;
  return { width, height };
}

/**
 * Where the checkmark paints in a checked box at rest at 2x: [left, top, right, bottom] in device
 * pixels, inclusive. Measured with the 1px border (Slack's checkmark sits 5px from the box's left
 * edge and 2px from its top), the same in Chromium, Firefox and WebKit.
 */
const CHECKMARK_2X: [number, number, number, number] = [6, 7, 21, 19];

async function checkmarkBounds(page: Page, selector: string): Promise<number[]> {
  const { PNG } = await import("pngjs");
  const png = PNG.sync.read(
    await page.locator(selector).first().screenshot({ animations: "disabled" }),
  );
  // The page shows white through the box's rounded corners; they lie within 5 device pixels of
  // the edge, which the check never reaches.
  const inset = 5;
  let [left, top, right, bottom] = [png.width, png.height, -1, -1];
  for (let y = inset; y < png.height - inset; y++) {
    for (let x = inset; x < png.width - inset; x++) {
      const i = (y * png.width + x) * 4;
      // The check is white on blue: count only near-white pixels as the mark.
      if (png.data[i]! > 200 && png.data[i + 1]! > 200 && png.data[i + 2]! > 200) {
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x);
        bottom = Math.max(bottom, y);
      }
    }
  }
  return [left, top, right, bottom];
}
