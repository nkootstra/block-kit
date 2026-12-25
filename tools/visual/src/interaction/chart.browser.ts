// Interaction tests, run in every engine: see helpers.ts.
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Page } from "playwright";
import { type Mount, settle } from "./harness";
import { fixture, inEachEngine } from "./helpers";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

inEachEngine((_engine, harness) => {
  // extra/charts/area-twelve-series and pie-twelve-segments: Slack gives each of twelve series a
  // colour of its own, and each area its own tint, in either theme.
  // A chart measures its room before it is first drawn: whatever stands below it would otherwise
  // jump, and its labels would change size. The server's drawing is in serverStyles.browser.ts.
  describe("chart first paint", () => {
    const TYPES = ["bar", "line", "area", "pie"] as const;
    const blocks = TYPES.map((type) => ({
      type: "data_visualization",
      title: "Sales",
      chart:
        type === "pie"
          ? {
              type,
              segments: [
                { label: "Free", value: 1 },
                { label: "Paid", value: 2 },
              ],
            }
          : {
              type,
              series: [
                {
                  name: "2026",
                  data: ["Mon", "Tue", "Wed"].map((label, i) => ({ label, value: i + 1 })),
                },
              ],
            },
    }));
    // Neither is the 406px of a desktop message, which a chart assumes until it has measured.
    const HOSTS = [
      ["a phone's message", { width: 390, height: 844 }, { blocks }, 374],
      ["App Home", undefined, { view: { type: "home", blocks } }, 524],
    ] as const;

    it.each(HOSTS.map((host) => [host[0], host] as const))(
      "shows each chart of %s as it stays",
      async (_name, [, viewport, mount, width]) => {
        const page = await harness.open({ blocks: [] }, { viewport });
        const { first, last } = await page.evaluate(
          async (mount) => {
            const drawings = () =>
              [...document.querySelectorAll(".sbk-chart__svg")].map((svg) => ({
                html: svg.outerHTML,
                width: svg.getBoundingClientRect().width,
                height: svg.getBoundingClientRect().height,
              }));
            // A frame callback runs right before the paint, so the first to find a chart is its first.
            const painted = new Promise<ReturnType<typeof drawings>>((done) => {
              const frame = () => {
                const now = drawings();
                if (now.length > 0) done(now);
                else requestAnimationFrame(frame);
              };
              requestAnimationFrame(frame);
            });
            await window.mountBlockKit(mount);
            return { first: await painted, last: drawings() };
          },
          mount as unknown as Mount,
        );
        await page.close();
        expect(first.map((svg) => [Math.round(svg.width), svg.height])).toEqual(
          TYPES.map(() => [width, 360]),
        );
        expect(first).toEqual(last);
      },
    );

    /**
     * The width each chart is drawn for next to the width it has, in every frame that `act` changes
     * one: an observer added after the chart's own runs after it, right before the paint.
     */
    const drawnFor = (page: Page, act: () => Promise<void>) =>
      page
        .evaluate(() => {
          const seen: [number, number][] = [];
          Object.assign(window, { seen });
          const observer = new ResizeObserver((entries) => {
            for (const { target, contentRect } of entries) {
              const drawing = target.querySelector("svg[viewBox]")!;
              if (contentRect.width > 0)
                seen.push([Number(drawing.getAttribute("width")), contentRect.width]);
            }
          });
          for (const svg of document.querySelectorAll(".sbk-chart > svg[viewBox]")) {
            observer.observe(svg.parentElement!);
          }
          return new Promise(requestAnimationFrame);
        })
        .then(async () => {
          await page.evaluate(
            () => void ((window as unknown as { seen: unknown[] }).seen.length = 0),
          );
          await act();
          await settle(page);
          return page.evaluate(() => (window as unknown as { seen: [number, number][] }).seen);
        });

    it("draws a chart for its new width in the frame that has it", async () => {
      const page = await harness.open({ view: { type: "home", blocks } });
      const seen = await drawnFor(page, () =>
        page.evaluate(async () => {
          for (const width of [440, 520, 600]) {
            document.getElementById("sbk-render")!.style.width = `${width}px`;
            await new Promise(requestAnimationFrame);
          }
        }),
      );
      await page.close();
      expect(seen.length).toBeGreaterThanOrEqual(3);
      expect(seen.filter(([drawn, width]) => drawn !== width)).toEqual([]);
    });

    it("draws a chart for its width in the frame its container opens in", async () => {
      const container = {
        type: "container",
        title: { type: "plain_text", text: "Numbers" },
        is_collapsible: true,
        default_collapsed: true,
        child_blocks: [blocks[0]],
      };
      const page = await harness.open({
        view: { type: "home", blocks: [container] },
      } as unknown as Mount);
      const seen = await drawnFor(page, () =>
        page.locator(".sbk-container button").first().click(),
      );
      await page.close();
      expect(seen.length).toBeGreaterThanOrEqual(1);
      expect(seen.filter(([drawn, width]) => drawn !== width)).toEqual([]);
    });

    it("keeps a chart's height in every frame while its room changes", async () => {
      const page = await harness.open({ view: { type: "home", blocks } });
      const heights = await page.evaluate(async () => {
        const root = document.getElementById("sbk-render")!;
        const seen = new Set<number>();
        for (const width of [440, 520, 400, 600]) {
          root.style.width = `${width}px`;
          for (let frame = 0; frame < 5; frame++) {
            for (const svg of document.querySelectorAll(".sbk-chart__svg")) {
              seen.add(svg.getBoundingClientRect().height);
            }
            await new Promise(requestAnimationFrame);
          }
        }
        return [...seen];
      });
      await page.close();
      expect(heights).toEqual([360]);
    });
  });

  // What a screen reader is offered, and what a snapshot of the accessibility tree holds.
  describe("chart in the accessibility tree", () => {
    it("has one image for a pie", async () => {
      const page = await harness.open(
        await fixture("catalog/data-visualization/pie-multi-segment"),
      );
      const tree = await page.locator(".sbk-chart").ariaSnapshot();
      expect(tree.match(/\bimg\b.*/g)).toEqual(['img "Pie chart"']);
    });
  });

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

    /** Moves the pointer to a place in the chart and waits until React has drawn what is there. */
    const point = async (page: Page, x: number, y: number) => {
      await page.mouse.move(x, y);
      await page.locator(".sbk-chart-tooltip--open").waitFor();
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
          await point(page, at.x, at.y);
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
          await point(page, box.x + box.width * 0.6, box.y + box.height * 0.9);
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
          await point(page, box.x + box.width * 0.6, box.y + box.height * 0.9);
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
          await point(page, at.x, at.y);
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
          await point(page, at.x, at.y);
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
          await point(page, at.x, at.y);
          const box = (await page.locator(".sbk-chart-tooltip").boundingBox())!;
          expect(Math.round(at.x - (box.x + box.width))).toBe(20);
        });

        it("clears the hover when the pointer leaves the chart", async () => {
          const page = await harness.open(await chart("bar-multi-series", theme));
          const at = await center(page, ".sbk-chart__bar", 2);
          await point(page, at.x, at.y);
          await page.mouse.move(5, 5);
          // The tooltip fades out (0.2s) rather than vanish.
          await page.locator(".sbk-chart-tooltip").waitFor({ state: "hidden" });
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

  // ECharts hides its tooltip when the pointer leaves the chart, also in one jump: a fast pointer, or
  // one that moves on to something over the chart, makes no move in between.
  describe("chart hover after one jump out", () => {
    // Each slice of the pie is entered with one move, since a second one would hide the fault.
    it.each([
      ["bar", "bar-multi-series", ".sbk-chart__bar"],
      ["line", "line-multi-series", ".sbk-chart__line"],
      ["area", "area-multi-series", ".sbk-chart__line"],
      ["pie", "pie-multi-segment", ".sbk-chart__slice"],
    ])("clears on a %s chart, whatever was hovered", async (_type, name, mark) => {
      const page = await harness.open(await fixture(`catalog/data-visualization/${name}`));
      const open = page.locator(".sbk-chart-tooltip--open");
      const drawing = () =>
        page.locator(".sbk-chart__svg :is(path, line, circle)").evaluateAll((shapes) =>
          shapes.map((shape) => {
            const { fill, stroke } = getComputedStyle(shape);
            return [shape.getAttribute("class"), shape.getAttribute("d"), fill, stroke];
          }),
        );
      const rest = await drawing();
      const spots = await page.locator(mark).evaluateAll((marks) =>
        marks.map((el) => {
          const shape = el as SVGGeometryElement;
          const at = shape.getScreenCTM()!;
          // Halfway a slice's outer edge, moved a third toward the pie's middle; or the middle of a
          // bar's or line's box.
          const box = el.getBoundingClientRect();
          if (!el.matches(".sbk-chart__slice"))
            return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
          const arc = shape.getTotalLength() - 2 * 144;
          const edge = shape.getPointAtLength(144 + arc / 2);
          return {
            x: (edge.x * 2) / 3 + at.e,
            y: 180 + ((edge.y - 180) * 2) / 3 + at.f,
          };
        }),
      );
      expect(spots.length).toBeGreaterThan(0);
      for (const { x, y } of spots) {
        await page.mouse.move(x, y);
        await open.waitFor({ state: "attached" });
        await page.mouse.move(5, 5);
        await open.waitFor({ state: "detached", timeout: 5000 });
        expect(await drawing()).toEqual(rest);
      }
    });

    // A slice takes the pointer on its edge, 1px over its neighbor. If it gave that up once hovered,
    // the two would take turns with every move of a hand that rests on the line.
    it("stays on one slice while the pointer rests on the line between two", async () => {
      const page = await harness.open(
        await fixture("catalog/data-visualization/pie-multi-segment"),
      );
      const open = page.locator(".sbk-chart-tooltip--open");
      const name = open.locator(".sbk-chart-tooltip__name");
      // Whole pixels on both sides of each line, near the pie's middle, halfway and near its rim.
      const spots = await page.locator(".sbk-chart__slice").evaluateAll((slices) =>
        slices.flatMap((el) => {
          const slice = el as SVGGeometryElement;
          const at = slice.getScreenCTM()!;
          return [48, 96, 132].flatMap((radius) => {
            // The outline starts in the middle and runs along one of the slice's lines.
            const { x, y } = slice.getPointAtLength(radius);
            const steep = Math.abs(y - 180) > Math.abs(x);
            return [-1, 0, 1].map((aside) => ({
              x: Math.round(x + at.e) + (steep ? aside : 0),
              y: Math.round(y + at.f) + (steep ? 0 : aside),
            }));
          });
        }),
      );
      expect(spots.length).toBe(4 * 3 * 3);
      const switched: unknown[] = [];
      for (const { x, y } of spots) {
        await page.mouse.move(5, 5);
        await open.waitFor({ state: "detached" });
        await page.mouse.move(x, y);
        const names = [await name.textContent()];
        for (let move = 0; move < 3; move++) {
          await page.mouse.move(x, y);
          // Time for React to draw what the move changed.
          await page.evaluate(
            () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
          );
          names.push(await name.textContent());
        }
        if (new Set(names).size > 1) switched.push({ x, y, names });
      }
      expect(switched).toEqual([]);
    });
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
});
