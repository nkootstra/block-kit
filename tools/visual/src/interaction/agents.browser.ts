// Interaction tests, run in every engine: see helpers.ts.
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Page } from "playwright";
import { settle, tabTo } from "./harness";
import { BLUE, fixture, inEachEngine, restAndQuarter, style } from "./helpers";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

inEachEngine((engine, harness) => {
  describe("plan and task_card toggle pill", () => {
    // Slack's `toggleBarButtonSlim` cancels the toggle bar's hover tint.
    for (const [name, selector] of [
      ["agents/plan", ".sbk-plan__pill"],
      ["agents/task-card", "button.sbk-task-card__pill"],
    ] as const) {
      it(`${name}: slides open in 240ms`, async () => {
        const page = await harness.open(await fixture(`catalog/${name}`));
        await page.click(selector);
        const slide = await style(page, ".sbk-collapse");
        expect([slide.transitionProperty, slide.transitionDuration]).toEqual(["height", "0.24s"]);
      });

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

    // catalog/agents/plan: every reference holds Slack's sparkle a quarter through its pulse, halfway
    // between its two colors.
    for (const [theme, gray] of [
      ["light", "rgb(138, 137, 141)"],
      ["dark", "rgb(110, 112, 116)"],
    ] as const) {
      it(`rests the sparkle on the middle of its pulse in ${theme}`, async () => {
        const page = await harness.open({ ...(await fixture("catalog/agents/plan")), theme });
        const [sparkle] = await restAndQuarter(page, ".sbk-status-icon--sparkle", "color");
        expect(sparkle!.rest).toBe(gray);
        // Engines round the halfway color by one.
        const channels = (color: string) =>
          color
            .match(/[\d.]+/g)!
            .slice(0, 3)
            .map(Number);
        const quarter = channels(sparkle!.quarter);
        for (const [i, value] of channels(gray).entries())
          expect(Math.abs(quarter[i]! - value)).toBeLessThanOrEqual(1);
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

    // The timeline's warning keeps its 13px in a 12px slot, half a pixel over each side of it.
    it("draws the plan timeline's dots and warning at their tuned size", async () => {
      const page = await expanded();
      const dots = await extents(page, ".sbk-status-icon--dot");
      const [warning] = await extents(page, ".sbk-plan__task-icon .sbk-status-icon--error");
      const near = (box: number[], expected: number[]) =>
        box.forEach((v, i) => expect(Math.abs(v - expected[i]!)).toBeLessThan(0.01));
      expect(dots.length).toBe(2);
      for (const dot of dots) near(dot, [0.25, 0.25, 4.75, 4.75]);
      near(warning!, [0.7, 1.37, 12.3, 11.6]);
      const [left, width] = await page
        .locator(".sbk-plan__task-icon .sbk-status-icon--error")
        .evaluate((svg) => {
          const [icon, slot] = [svg, svg.parentElement!].map((el) => el.getBoundingClientRect());
          return [icon!.x - slot!.x, icon!.width];
        });
      near([left!, width!], [-0.5, 13]);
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
      // The big star's bottom point and its upper-right flank, then each small star's flank, on the
      // diagonal from its middle.
      expect(
        await inside(page, ".sbk-status-icon--sparkle svg path", "fill", [
          [7.5, 16.8],
          [7.5, 17.2],
          [9.5, 7.9],
          [10.1, 7.3],
          [16.7, 3.4],
          [17.1, 3],
          [16.7, 15.3],
          [17.1, 14.9],
        ]),
      ).toEqual([true, false, true, false, true, false, true, false]);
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

  // catalog/agents/task-card@expanded, extra/fidelity/task-card/rich-details@details
  it("sets the dot of a task card 8px below its details, as Slack does", async () => {
    const page = await harness.open(await fixture("catalog/agents/task-card"));
    await page.click(".sbk-task-card__pill");
    await settle(page);
    const top = await page.locator(".sbk-task-card__dot svg").evaluate((dot) => {
      const step = dot.closest(".sbk-task-card__step")!;
      return dot.getBoundingClientRect().top - step.getBoundingClientRect().top;
    });
    expect(top).toBe(8);
  });

  describe("plan tasks", () => {
    // extra/fidelity/plan/mixed@tasks: how far each icon starts below the top of its 8px box. The dot
    // stands on a line of text, whose baseline each engine rounds its own way; Slack is recorded in
    // Chromium.
    it.skipIf(engine !== "chromium")(
      "sets the dot of a finished and a waiting task as high as Slack does",
      async () => {
        const page = await harness.open(await fixture("extra/fidelity/plan/mixed"));
        await page.locator(".sbk-plan__pill").click();
        await settle(page);
        const tops = await page.locator(".sbk-plan__task-icon").evaluateAll((boxes) =>
          boxes.map((box) => {
            const icon = box.querySelector("svg")!.getBoundingClientRect();
            return icon.top - box.getBoundingClientRect().top;
          }),
        );
        // Complete, in progress, pending and failed.
        const slack = [0.875, -2, 0.875, -2.5];
        expect(tops).toHaveLength(slack.length);
        tops.forEach((top, i) => expect(Math.abs(top - slack[i]!)).toBeLessThan(0.02));
      },
    );

    // The comparison with Slack leaves out a line this thin. catalog/agents/plan@expanded has it,
    // plan@tasks-collapsed and extra/fidelity/plan/mixed@tasks don't.
    it("draws the line beside the last task only while its details show", async () => {
      const page = await harness.open(await fixture("catalog/agents/plan"));
      await page.click(".sbk-plan__pill");
      await settle(page);
      const line = () =>
        page
          .locator(".sbk-plan__line--bottom")
          .last()
          .evaluate((el) => {
            const { width, bottom } = el.getBoundingClientRect();
            const below = el.closest("li")!.getBoundingClientRect().bottom - bottom;
            return { width, below, color: getComputedStyle(el).backgroundColor };
          });
      expect(await line()).toEqual({ width: 1, below: 0, color: "rgb(234, 234, 234)" });
      const last = page.locator(".sbk-plan__task-header").last();
      await last.click();
      expect(await line()).toEqual({ width: 1, below: 0, color: "rgba(0, 0, 0, 0)" });
      await last.click();
      expect((await line()).color).toBe("rgb(234, 234, 234)");
    });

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

    // catalog/agents/plan@expanded: how far each task's title, caret and status icon start below the
    // task's top in the reference. The first task has 4px more above it.
    it("places each task's title, caret and status icon where Slack's sit", async () => {
      const page = await harness.open(await fixture("catalog/agents/plan"));
      await page.click(".sbk-plan__pill");
      await settle(page);
      const tasks = await page.locator(".sbk-plan__task").evaluateAll((els) =>
        els.map((el) => {
          const top = el.getBoundingClientRect().top;
          const from = (selector: string) =>
            el.querySelector(selector)!.getBoundingClientRect().top - top;
          return [
            from(".sbk-plan__task-title"),
            from(".sbk-plan__task-caret svg"),
            from(".sbk-plan__task-icon"),
          ];
        }),
      );
      expect(tasks).toEqual([
        [10, 13.5, 16],
        [6, 9.5, 12],
        [6, 9.5, 12],
      ]);
    });

    // Every reference of an expanded plan has the caret in a 20px box aligned to the title's top.
    it("keeps a task's caret on the first line of a title that wraps", async () => {
      const page = await harness.open(await fixture("catalog/agents/plan"));
      await page.click(".sbk-plan__pill");
      await settle(page);
      const [lines, caret] = await page.evaluate(() => {
        const task = document.querySelectorAll(".sbk-plan__task")[1]!;
        const title = task.querySelector<HTMLElement>(".sbk-plan__task-title")!;
        const oneLine = title.getBoundingClientRect().height;
        title.textContent = "A task with a long title ".repeat(12);
        return [
          Math.round(title.getBoundingClientRect().height / oneLine),
          task.querySelector(".sbk-plan__task-caret svg")!.getBoundingClientRect().top -
            task.getBoundingClientRect().top,
        ];
      });
      expect(lines).toBeGreaterThan(2);
      expect(caret).toBe(9.5);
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
});
