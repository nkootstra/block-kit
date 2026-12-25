// Interaction tests, run in every engine: see helpers.ts.
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Page } from "playwright";
import { type Mount, settle } from "./harness";
import { fixture, inEachEngine, option, plain, style, WIDE_GREEN_ICON } from "./helpers";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

inEachEngine((_engine, harness) => {
  // `text-indent` is inherited, and a field or button is itself a piece of text on its parent's line,
  // so an app that indents its paragraphs would move every one of them with the messages' text.
  describe("in an app that indents its text", () => {
    /** Where every element and every piece of text in the page is. */
    const places = (page: Page) =>
      page.evaluate(() =>
        [...document.querySelectorAll("body :not(style, script)")].flatMap((el) => {
          const text = [...el.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE);
          const boxes = [el, ...text].map((node) => {
            const range = document.createRange();
            range.selectNodeContents(node);
            const { x, y, width } = (node === el ? el : range).getBoundingClientRect();
            return [x, y, width].map((v) => Math.round(v * 10) / 10).join(" ");
          });
          return boxes.map((box) => `${el.getAttribute("class") ?? el.tagName}: ${box}`);
        }),
      );
    const button = {
      type: "button",
      text: plain("Delete"),
      action_id: "b",
      confirm: {
        title: plain("Sure?"),
        text: plain("It goes."),
        confirm: plain("Yes"),
        deny: plain("No"),
      },
    };
    const message: Mount = {
      blocks: [
        {
          type: "section",
          text: plain("Some text"),
          accessory: { type: "datepicker", action_id: "d" },
        },
        {
          type: "actions",
          elements: [
            button,
            { type: "static_select", action_id: "s", options: [option("Alpha")] },
            { type: "timepicker", action_id: "t" },
            { type: "overflow", action_id: "o", options: [option("Beta")] },
          ],
        },
        {
          type: "context_actions",
          elements: [{ type: "icon_button", icon: "trash", text: plain("Remove"), action_id: "i" }],
        },
      ],
    };
    const modal: Mount = {
      view: {
        type: "modal",
        title: plain("A form"),
        submit: plain("Send"),
        blocks: ["plain_text_input", "number_input", "file_input", "rich_text_input"].map(
          (type) => ({
            type: "input",
            label: plain(type),
            element: {
              type,
              action_id: type,
              ...(type === "number_input" && { is_decimal_allowed: false }),
            },
          }),
        ),
      },
    };
    for (const [what, mount, open] of [
      ["a message with its fields and buttons", message, async () => {}],
      ["a modal with its fields", modal, async () => {}],
      ["a confirm dialog", message, (page: Page) => page.click(".sbk-button")],
      ["a tooltip", message, (page: Page) => page.hover(".sbk-icon-button")],
      ["an open list", message, (page: Page) => page.click(".sbk-select__control")],
    ] as const) {
      it(`keeps ${what} in place`, async () => {
        const page = await harness.open(mount);
        await open(page);
        if (what === "a tooltip") await page.waitForSelector(".sbk-tooltip");
        await settle(page);
        const before = await places(page);
        await page.addStyleTag({ content: "body { text-indent: 16px; }" });
        expect(await places(page)).toEqual(before);
      });
    }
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

    // extra/fidelity/markdown/list-items: Slack leaves no gap between them. A container has no gap
    // between its blocks either way.
    it("stacks markdown blocks without a gap or an overlap, in a message and a container", async () => {
      const two = [
        { type: "markdown", text: "- One" },
        { type: "markdown", text: "- Two" },
      ];
      const page = await harness.open({
        blocks: [...two, { type: "container", title: plain("Title"), child_blocks: two }],
      });
      const gaps = await page.evaluate(() => {
        const boxes = [...document.querySelectorAll(".sbk-markdown")].map((el) =>
          el.getBoundingClientRect(),
        );
        return [boxes[1]!.top - boxes[0]!.bottom, boxes[3]!.top - boxes[2]!.bottom];
      });
      expect(gaps).toEqual([0, 0]);
    });

    // The gap in the bar is too light for the visual comparison to count.
    it("draws one bar beside quotes in a row", async () => {
      const page = await harness.open({
        blocks: [{ type: "markdown", text: "> First\n>\n> Second\n>\n> Third" }],
      });
      const gaps = await page.evaluate(() => {
        const bars = [...document.querySelectorAll("blockquote")].map((quote) => {
          const { top, bottom } = quote.getBoundingClientRect();
          return { top: top + Number.parseFloat(getComputedStyle(quote, "::before").top), bottom };
        });
        return bars.slice(1).map((bar, i) => Math.max(0, bar.top - bars[i]!.bottom));
      });
      expect(gaps).toEqual([0, 0]);
    });

    // extra/section/unbroken-text: Slack breaks a header inside a word wider than the block, into
    // three lines in messages of both widths.
    for (const width of [512, 400]) {
      it(`breaks a header inside a word that doesn't fit in a message ${width}px wide`, async () => {
        const page = await harness.open(await fixture("extra/section/unbroken-text"), {
          viewport: { width, height: 900 },
        });
        const { lines, overflow } = await page.locator(".sbk-header").evaluate((el) => ({
          lines:
            el.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(el).lineHeight),
          overflow: el.scrollWidth - el.clientWidth,
        }));
        expect({ lines, overflow }).toEqual({ lines: 3, overflow: 0 });
      });
    }

    // A piece of text that runs past the block is cut off or sticks out of the message.
    it("breaks a word wider than the block in texts, labels and titles", async () => {
      const word = "Donaudampfschifffahrtsgesellschaft".repeat(4);
      const text = plain(word);
      const options = [{ text, description: text, value: "a" }];
      const page = await harness.open(
        {
          blocks: [
            { type: "header", text },
            { type: "section", text, fields: [text, text] },
            { type: "input", label: text, hint: text, element: { type: "plain_text_input" } },
            { type: "actions", elements: [{ type: "checkboxes", options }] },
            { type: "actions", elements: [{ type: "radio_buttons", options }] },
            { type: "video", title: text, description: text, alt_text: "A video" },
            { type: "plan", title: word, tasks: [] },
            { type: "task_card", task_id: "t", title: word, status: "complete" },
          ],
        },
        { viewport: { width: 512, height: 2400 } },
      );
      await settle(page);
      const past = await page.evaluate((long) => {
        const edge = document.querySelector(".sbk-blocks")!.getBoundingClientRect().right;
        const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        const found = { words: 0, past: [] as string[] };
        for (let node = texts.nextNode(); node; node = texts.nextNode()) {
          // A hint ends in a period of its own.
          if (node.textContent?.replace(/\.$/, "") !== long) continue;
          found.words++;
          const range = document.createRange();
          range.selectNodeContents(node);
          if (range.getBoundingClientRect().right > edge)
            found.past.push(node.parentElement!.parentElement!.className);
        }
        return found;
      }, word);
      expect(past).toEqual({ words: 14, past: [] });
    });

    // extra/fidelity/text-object/long-words@expanded+dark, extra/fidelity/plan/long-words@expanded
    it("breaks a word wider than the block in the title of a task card or a plan, and cuts it off in the task", async () => {
      const word = "unbreakable".repeat(9);
      const said = {
        type: "rich_text",
        elements: [{ type: "rich_text_section", elements: [{ type: "text", text: word }] }],
      };
      const task = {
        task_id: "t",
        title: word,
        status: "complete",
        details: said,
        output: said,
        sources: [{ type: "url", url: "https://example.com", text: word }],
      };
      const page = await harness.open(
        {
          blocks: [
            { type: "task_card", ...task },
            { type: "plan", title: word, tasks: [task] },
          ],
        },
        { viewport: { width: 512, height: 600 } },
      );
      // The block cuts it off 8px past its edge, as Slack's does, and a message has more space than that.
      await page.addStyleTag({ content: "body { padding: 0 20px; }" });
      await page.click(".sbk-task-card__pill");
      await page.click(".sbk-plan__pill");
      await settle(page);
      const drawn = await page.evaluate(() => {
        const lines = (selector: string) => {
          const range = document.createRange();
          range.selectNodeContents(document.querySelector(selector)!);
          return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
        };
        return {
          card: {
            title: lines(".sbk-task-card__pill-title"),
            details: lines(".sbk-task-card__details .sbk-rich-text__section"),
            output: lines(".sbk-task-card__output .sbk-rich-text__section"),
            source: lines(".sbk-task-card__source-link"),
          },
          plan: {
            title: lines(".sbk-plan__pill-title"),
            task: lines(".sbk-plan__task-title"),
            details: lines(".sbk-plan__task-details .sbk-rich-text__section"),
            output: lines(".sbk-plan__task-output .sbk-rich-text__section"),
            source: lines(".sbk-plan__task-source-link"),
          },
          // Nothing scrolls sideways for it.
          scrolls: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        };
      });
      expect(drawn).toEqual({
        card: { title: 2, details: 1, output: 1, source: 1 },
        plan: { title: 2, task: 1, details: 1, output: 1, source: 1 },
        scrolls: false,
      });
    });

    // extra/fidelity/static-select/long-content@open and extra/modal/typed-emoji@open: Slack keeps a
    // label and its description on one 28px line, and hides what doesn't fit.
    it("keeps an option and its description on one line, however long", async () => {
      const word = "Donaudampfschifffahrtsgesellschaft".repeat(2);
      const sentence = "A sentence that is a good deal wider than the list it is an option in";
      const options = ["Short", word, sentence].flatMap((label, i) => [
        { text: plain(label), value: `${i}` },
        { text: plain(label), description: plain(label), value: `${i}-described` },
      ]);
      const element = { type: "static_select", placeholder: plain("Choose"), options };
      const page = await harness.open({ blocks: [{ type: "actions", elements: [element] }] });
      await page.click(".sbk-select");
      const rows = await page.$$eval(".sbk-select__option", (all) =>
        all.map((row) => {
          const label = row.querySelector(".sbk-select__option-label")!;
          const cut = [label, ...label.children].some(
            (box) =>
              getComputedStyle(box).overflowX === "hidden" && box.scrollWidth > box.clientWidth,
          );
          return { height: row.getBoundingClientRect().height, cut };
        }),
      );
      const short = { height: 28, cut: false };
      const long = { height: 28, cut: true };
      expect(rows).toEqual([short, short, long, long, long, long]);
    });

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
        // The slices' geometry within the SVG, without their 2px separating stroke.
        const slices = [...document.querySelectorAll<SVGGraphicsElement>(".sbk-chart__slice")].map(
          (s) => ({ box: s.getBBox(), at: s.getScreenCTM()! }),
        );
        const left = Math.min(...slices.map(({ box: b, at }) => b.x * at.a + at.e));
        const right = Math.max(...slices.map(({ box: b, at }) => (b.x + b.width) * at.a + at.e));
        const top = Math.min(...slices.map(({ box: b, at }) => b.y * at.d + at.f));
        return {
          size: [Math.round(box.width), Math.round(box.height)],
          radius: Math.round((right - left) / 2),
          centre: Math.round((left + right) / 2 - box.x),
          top: Math.round(top - box.y),
        };
      });
      expect(pie).toEqual({ size: [374, 360], radius: 144, centre: 187, top: 36 });
    });

    // extra/context/mixed@mobile: a context block that wraps in a 320px block stacks its rows with
    // no gap, a 26px row holding images on a 22.5px text row (Slack's p-context_block is 48px).
    it("stacks a wrapped context block's rows without a gap on a phone", async () => {
      const page = await harness.open(await fixture("extra/context/mixed"), { viewport: PHONE });
      const context = await page.locator(".sbk-context").first().boundingBox();
      expect(Math.round(context!.height)).toBe(48);
    });
  });

  // extra/modal/actions-blocks: Slack gives each element of a modal's actions block half the row,
  // also one on its own, and its small field.
  // extra/fidelity/layout/item-alignment: once a row's items take more than one line, Slack aligns
  // none of them.
  describe("a layout's rows", () => {
    const button = (label: string) => ({
      type: "actions",
      elements: [{ type: "button", action_id: label, text: { type: "plain_text", text: label } }],
    });
    const aligned = {
      type: "layout",
      label: "Buttons",
      rows: [
        {
          items: ["One", "Two"].map((label) => ({
            horizontal_alignment: "end",
            block: button(label),
          })),
        },
      ],
    };
    /** Each item's room before and after its button, in whole pixels, and its line. */
    const items = (page: Page) =>
      page.locator(".sbk-layout__item").evaluateAll((cells) =>
        cells.map((cell) => {
          const box = cell.getBoundingClientRect();
          const inner = cell.querySelector("button")!.getBoundingClientRect();
          return { atEnd: inner.left - box.left > box.right - inner.right, top: box.top };
        }),
      );

    it("drops the alignment of a row while it takes more than one line", async () => {
      const page = await harness.open({ blocks: [aligned] });
      const wide = await items(page);
      expect(wide.map((item) => item.atEnd)).toEqual([true, true]);
      expect(wide[0]!.top).toBe(wide[1]!.top);

      await page.setViewportSize({ width: 300, height: 700 });
      await page.waitForFunction(() => !document.querySelector(".sbk-layout__item--align-end"));
      const narrow = await items(page);
      expect(narrow.map((item) => item.atEnd)).toEqual([false, false]);
      expect(narrow[0]!.top).toBeLessThan(narrow[1]!.top);

      await page.setViewportSize({ width: 800, height: 700 });
      await page.waitForFunction(() => document.querySelector(".sbk-layout__item--align-end"));
      expect((await items(page)).map((item) => item.atEnd)).toEqual([true, true]);
    });

    // extra/fidelity/layout/aligned-lines
    it.each(["start", "center", "end"])(
      "gives a section and a divider aligned to the %s the whole width of their item",
      async (horizontal_alignment) => {
        const text = { type: "mrkdwn", text: "Short" };
        const blocks = [
          { type: "section", fields: [text, text] },
          { type: "divider" },
          { type: "context", elements: [text] },
        ];
        const page = await harness.open({
          blocks: [
            {
              type: "layout",
              label: "Widths",
              rows: [{ items: blocks.map((block) => ({ horizontal_alignment, block })) }],
            },
          ],
        });
        const free = await page.locator(".sbk-layout__item").evaluateAll((items) =>
          items.map((item) => {
            const block = item.firstElementChild!.getBoundingClientRect();
            return Math.round(item.getBoundingClientRect().width - block.width);
          }),
        );
        // What's left is the item's padding, 8px on both sides. A context block is as wide as its text.
        expect(free.slice(0, 2)).toEqual([16, 16]);
        expect(free[2]).toBeGreaterThan(50);
      },
    );

    // extra/fidelity/layout/aligned-blocks, aligned-data
    it.each(["start", "center", "end"])(
      "gives blocks with a frame or lines of their own, aligned to the %s, the whole width of their item",
      async (horizontal_alignment) => {
        const plain = (text: string) => ({ type: "plain_text", text });
        const rows = [
          [
            { type: "raw_text", text: "Service" },
            { type: "raw_text", text: "Status" },
          ],
          [
            { type: "raw_text", text: "Search" },
            { type: "raw_text", text: "Healthy" },
          ],
        ];
        const richText = {
          type: "rich_text",
          elements: [{ type: "rich_text_section", elements: [{ type: "text", text: "Short" }] }],
        };
        const section = { type: "section", text: plain("Short") };
        const fill = [
          { type: "input", label: plain("Name"), element: { type: "plain_text_input" } },
          { type: "table", rows },
          { type: "data_table", caption: "Services", rows },
          { type: "container", title: plain("Notes"), child_blocks: [section] },
          { type: "header", text: plain("Title") },
          richText,
          { type: "video", title: plain("Demo"), alt_text: "Demo" },
          { type: "carousel", elements: [{ type: "card", body: plain("Short") }] },
        ];
        const content = [
          { type: "alert", text: plain("Saved") },
          { type: "card", body: plain("Short") },
        ];
        const page = await harness.open({
          blocks: [fill.slice(0, 5), [...fill.slice(5), ...content]].map((blocks) => ({
            type: "layout",
            label: "Widths",
            rows: blocks.map((block) => ({ items: [{ horizontal_alignment, block }] })),
          })),
        });
        const free = await page.locator(".sbk-layout__item").evaluateAll((items) =>
          items.map((item) => {
            const block = item.firstElementChild!.getBoundingClientRect();
            return Math.round(item.getBoundingClientRect().width - block.width);
          }),
        );
        // What's left is the item's padding, 8px on both sides.
        expect(free.slice(0, 8)).toEqual([16, 16, 16, 16, 16, 16, 16, 16]);
        expect(free).toHaveLength(10);
        expect(Math.min(...free.slice(8))).toBeGreaterThan(50);
      },
    );

    // extra/fidelity/layout/aligned-blocks@mobile: at most 340px, and never wider than the item.
    it.each([
      [800, 340],
      // The item is 276px there, with 8px of padding on both sides.
      [320, 260],
    ])("draws a centered card in a page of %ipx %ipx wide", async (width, expected) => {
      const card = { type: "card", body: { type: "plain_text", text: "Short" } };
      const page = await harness.open({
        blocks: [
          {
            type: "layout",
            label: "Card",
            rows: [{ items: [{ horizontal_alignment: "center", block: card }] }],
          },
        ],
      });
      await page.setViewportSize({ width, height: 700 });
      const box = (await page.locator(".sbk-card__box").boundingBox())!;
      expect(Math.round(box.width)).toBe(expected);
    });

    // Slack's card is 180 to 340px wide (extra/fidelity/layout/aligned-blocks), so three of them share
    // a line only where each keeps 180px.
    it.each([
      [800, [262, 262, 340]],
      [420, [340, 340, 340]],
    ])("wraps three cards in a page of %ipx, none narrower than 180px", async (width, expected) => {
      const card = { type: "card", body: { type: "plain_text", text: "Short" } };
      const page = await harness.open(
        {
          blocks: [
            {
              type: "layout",
              label: "Cards",
              rows: [{ items: [1, 2, 3].map(() => ({ width: "narrow", block: card })) }],
            },
          ],
        },
        { viewport: { width, height: 700 } },
      );
      const widths = await page
        .locator(".sbk-card__box")
        .evaluateAll((cards) => cards.map((el) => Math.round(el.getBoundingClientRect().width)));
      expect(widths).toEqual(expected);
    });

    // extra/fidelity/layout/aligned-blocks, aligned-data
    describe("the text in a centered item", () => {
      const plain = (text: string) => ({ type: "plain_text", text });
      const section = { type: "section", text: plain("Text") };
      const richText = {
        type: "rich_text",
        elements: [{ type: "rich_text_section", elements: [{ type: "text", text: "Short" }] }],
      };
      const input = {
        type: "input",
        label: plain("Name"),
        element: { type: "plain_text_input" },
        hint: plain("As on your badge"),
      };
      const dataTable = {
        type: "data_table",
        caption: "Services",
        rows: [[{ type: "raw_text", text: "Service" }], [{ type: "raw_text", text: "Search" }]],
      };
      const inside = (...child_blocks: object[]) => ({
        type: "container",
        title: plain("Notes"),
        child_blocks,
      });

      /** The free space before and after `text` in the only item, in whole pixels. */
      const around = async (block: object, text: string) => {
        const page = await harness.open({
          blocks: [
            {
              type: "layout",
              label: "Text",
              rows: [{ items: [{ horizontal_alignment: "center", block }] }],
            },
          ],
        });
        const item = (await page.locator(".sbk-layout__item").boundingBox())!;
        const box = await page.getByText(text, { exact: true }).evaluate((element) => {
          const range = document.createRange();
          range.selectNodeContents(element);
          const { left, right } = range.getBoundingClientRect();
          return { left, right };
        });
        return {
          before: Math.round(box.left - item.x),
          after: Math.round(item.x + item.width - box.right),
        };
      };

      it.each([
        ["a rich text", richText, "Short", 8],
        ["an input's label", input, "Name", 8],
        ["a data table's caption", dataTable, "Services", 12],
        // extra/fidelity/layout/item-parts: 13px further, for the container's line and padding.
        ["a rich text in a container", { ...inside(richText), width: "full" }, "Short", 21],
        ["an input's label in a container", { ...inside(input), width: "full" }, "Name", 21],
      ])("leaves %s at the start", async (_name, block, text, start) => {
        expect((await around(block, text)).before).toBe(start);
      });

      it.each([
        ["a container's title", inside(section), "Notes"],
        ["the hint of an input in a container", inside(input), "As on your badge."],
      ])("centers %s", async (_name, block, text) => {
        const { before, after } = await around(block, text);
        expect(before).toBeGreaterThan(100);
        expect(Math.abs(before - after)).toBeLessThanOrEqual(1);
      });

      // extra/fidelity/layout/item-parts
      const options = [{ text: plain("One"), value: "one" }];
      it.each([
        ["button", ".sbk-button", { type: "button", text: plain("Open"), action_id: "a" }],
        ["overflow", ".sbk-overflow__button", { type: "overflow", options, action_id: "a" }],
        ["datepicker", ".sbk-datepicker", { type: "datepicker", action_id: "a" }],
        [
          "image",
          "img",
          { type: "image", image_url: "https://cdn.block-kit.dev/x.png", alt_text: "Bot" },
        ],
      ])("leaves 4px behind the %s beside a section's text", async (_type, control, accessory) => {
        const page = await harness.open({
          blocks: [
            {
              type: "layout",
              label: "Accessory",
              rows: [{ items: [{ block: { ...section, accessory } }] }],
            },
          ],
        });
        const item = (await page.locator(".sbk-layout__item").boundingBox())!;
        const box = (await page.locator(`.sbk-section__accessory ${control}`).boundingBox())!;
        // The item's 8px of padding and Slack's 4px.
        expect(Math.round(item.x + item.width - box.x - box.width)).toBe(12);
      });
    });

    it("stays without alignment when a wrapped row's blocks get new IDs", async () => {
      const row = (ids: string[]) => ({
        blocks: [
          {
            type: "layout",
            label: "Buttons",
            rows: [
              {
                items: ids.map((block_id) => ({
                  width: "wide",
                  horizontal_alignment: "end",
                  block: { ...button("Open"), block_id },
                })),
              },
            ],
          },
        ],
      });
      const page = await harness.open(row(["a1", "b1"]), {
        viewport: { width: 400, height: 700 },
      });
      expect((await items(page)).map((item) => item.atEnd)).toEqual([false, false]);
      await page.evaluate((mount) => window.mountBlockKit(mount), row(["a2", "b2"]));
      await page.waitForSelector('[data-block-id="a2"]');
      await settle(page);
      expect((await items(page)).map((item) => item.atEnd)).toEqual([false, false]);
      // It still follows its width.
      await page.setViewportSize({ width: 800, height: 700 });
      await page.waitForFunction(() => document.querySelector(".sbk-layout__item--align-end"));
    });

    it("aligns each line of a text, not only the text as a whole", async () => {
      const item = (horizontal_alignment: string) => ({
        horizontal_alignment,
        block: { type: "section", text: { type: "mrkdwn", text: "A long first line here\nshort" } },
      });
      const page = await harness.open({
        blocks: [
          {
            type: "layout",
            label: "Text",
            rows: ["start", "center", "end"].map((alignment) => ({ items: [item(alignment)] })),
          },
        ],
      });
      const sides = await page.locator(".sbk-layout__item").evaluateAll((cells) =>
        cells.map((cell) => {
          const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
          const lines: DOMRect[] = [];
          while (walker.nextNode()) {
            const range = document.createRange();
            range.selectNodeContents(walker.currentNode);
            lines.push(range.getBoundingClientRect());
          }
          const [long, short] = lines as [DOMRect, DOMRect];
          const before = short.left - long.left;
          const after = long.right - short.right;
          return before < 1 ? "start" : after < 1 ? "end" : "center";
        }),
      );
      expect(sides).toEqual(["start", "center", "end"]);
    });
  });

  it("wraps a long author name above a video, as Slack does in its 432px block", async () => {
    const page = await harness.open(await fixture("extra/fidelity/video/longest"));
    await page.addStyleTag({ content: ".sbk-block { width: 432px }" });
    const byline = await page.locator(".sbk-video__byline").evaluate((el) => ({
      height: el.getBoundingClientRect().height,
      fits: el.scrollWidth <= el.clientWidth,
    }));
    expect(byline).toEqual({ height: 44, fits: true });
  });

  // Slack's row has `overflow-wrap: break-word` (extra/fidelity/video/longest).
  it("breaks an author name of one long word above a video", async () => {
    const video = {
      type: "video",
      title: plain("A video"),
      alt_text: "A video",
      author_name: "a".repeat(140),
      thumbnail_url: "https://cdn.block-kit.dev/samples/warning-icon.491cc33b.png",
    };
    const page = await harness.open({ blocks: [video] }, { viewport: { width: 320, height: 700 } });
    const fits = await page
      .locator(".sbk-video__byline")
      .evaluate((el) => el.scrollWidth <= el.clientWidth);
    expect(fits).toBe(true);
  });

  describe("a modal's actions blocks", () => {
    it("are two columns of 224px, 16px apart", async () => {
      const view = (await fixture("extra/modal/actions-blocks")) as Mount["view"];
      const page = await harness.open({ view });
      // As wide as the blocks in Block Kit Builder's 520px modal, whatever the engine's scrollbar takes.
      await page.addStyleTag({ content: ".sbk-modal .sbk-blocks { width: 464px }" });
      const blocks = await page.evaluate(() => {
        const body = document.querySelector(".sbk-modal__body")!.getBoundingClientRect();
        const elements =
          ".sbk-button, .sbk-select__control, .sbk-datepicker__input, .sbk-overflow__button";
        return [...document.querySelectorAll(".sbk-actions")].map((block) =>
          [...block.querySelectorAll(elements)].map((el) => {
            const { x, y, width, height } = el.getBoundingClientRect();
            return [x - body.x, y - body.y, width, height].map(Math.round).join(" ");
          }),
        );
      });
      expect(blocks).toEqual([
        ["24 16 224 28"],
        ["24 68 224 28", "256 68 224 28"],
        ["24 120 224 28", "256 120 224 28", "24 156 224 28"],
        ["24 208 224 28", "256 208 224 28", "24 244 224 28", "256 244 224 28", "24 280 224 28"],
        ["24 332 224 28", "256 332 224 28", "24 368 224 28", "256 368 224 28"],
        ["24 420 224 28"],
        ["24 472 224 28", "256 472 224 28"],
      ]);
    });

    // extra/modal/actions-pickers and actions-rich-text: a date-time picker and a rich text input
    // take half a row too, and a shorter button beside one stands at the bottom of the row.
    it.each([
      ["actions-pickers", 1, ".sbk-datetimepicker"],
      ["actions-rich-text", 0, ".sbk-rich-text-input"],
    ])(
      "line up a button with the bottom of the field beside it (%s)",
      async (name, index, field) => {
        const view = (await fixture(`extra/modal/${name}`)) as Mount["view"];
        const page = await harness.open({ view });
        await page.addStyleTag({ content: ".sbk-modal .sbk-blocks { width: 464px }" });
        const row = page.locator(".sbk-actions").nth(index);
        const tall = (await row.locator(field).boundingBox())!;
        const button = (await row.locator(".sbk-actions__action .sbk-button").boundingBox())!;
        expect([tall.width, button.width, button.height].map(Math.round)).toEqual([224, 224, 28]);
        expect(Math.round(button.x - tall.x)).toBe(232);
        expect(Math.round(tall.y + tall.height - (button.y + button.height))).toBe(0);
      },
    );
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

  // extra/fidelity/task-card/icon-hide-title@details: the card after an open one starts 4px lower.
  it("keeps 4px, crossed by its line, under the details an open task card ends with", async () => {
    const details = {
      type: "rich_text",
      elements: [{ type: "rich_text_section", elements: [{ type: "text", text: "Found it" }] }],
    };
    const page = await harness.open({
      blocks: [{ type: "task_card", task_id: "t", title: "Search", status: "complete", details }],
    });
    await page.click(".sbk-task-card__pill");
    await settle(page);
    const { card, text, line } = await page.evaluate(() => {
      const box = document.querySelector(".sbk-task-card__details")!;
      return {
        card: document.querySelector(".sbk-task-card")!.getBoundingClientRect().bottom,
        text: box.firstElementChild!.getBoundingClientRect().bottom,
        line:
          box.getBoundingClientRect().top + parseFloat(getComputedStyle(box, "::before").height),
      };
    });
    expect(card - text).toBeCloseTo(4, 1);
    expect(card - line).toBeCloseTo(0, 1);
  });

  // No reference shows a right-to-left page: the distances are Slack's left-to-right ones, mirrored.
  // Only `dir` is set, as a page can be right-to-left without its language saying so.
  describe("on a right-to-left page", () => {
    const rtl = async (mount: Mount) => {
      const page = await harness.open(mount);
      await page.evaluate(() => document.documentElement.setAttribute("dir", "rtl"));
      await settle(page);
      return page;
    };
    /**
     * What is painted on the first line of each `line`, from the right edge of its `block`: the
     * start and end of every piece, where a gap of 5px or more ends one. Marks, bars and text alike.
     */
    const painted = async (page: Page, block: string, line: string) => {
      const rows = await page.locator(line).evaluateAll(
        (els, block) =>
          els.map((el) => {
            const { left, right } = el.closest(block)!.getBoundingClientRect();
            return { left, right, y: el.getBoundingClientRect().y };
          }),
        block,
      );
      const { PNG } = await import("pngjs");
      const png = PNG.sync.read(await page.screenshot());
      return rows.map(({ left, right, y }) => {
        const edge = Math.round(right);
        // The lightest mark is a bar, at 234.
        const inked = (x: number) =>
          Array.from({ length: 18 }, (_, i) => Math.round(y) + 2 + i).some(
            (row) => png.data[(row * png.width + x) * 4]! < 240,
          );
        const pieces: [number, number][] = [];
        for (let x = edge - 1; x >= Math.round(left); x--) {
          if (!inked(x)) continue;
          const [from, to] = [edge - 1 - x, edge - x];
          const last = pieces.at(-1);
          if (last && from - last[1] < 5) last[1] = to;
          else pieces.push([from, to]);
        }
        return pieces;
      });
    };
    /** Holds a line to a mark in the 28px before its text, clear of the text. */
    const expectMark = ([mark, text]: [number, number][], start: number) => {
      expect(mark![0]).toBeGreaterThanOrEqual(start - 28);
      expect(mark![1]).toBeLessThanOrEqual(start - 6);
      expect(text![0]).toBeGreaterThanOrEqual(start - 1);
      expect(text![0]).toBeLessThanOrEqual(start + 3);
    };
    const list = (style: string, indent: number, border?: number, text = "Item") => ({
      type: "rich_text_list",
      style,
      indent,
      border,
      elements: [{ type: "rich_text_section", elements: [{ type: "text", text }] }],
    });
    const ITEM = ".sbk-rich-list__item";

    for (const style of ["bullet", "ordered"]) {
      it(`keeps the marks of ${style} rich text lists right of their text, nested too`, async () => {
        const elements = [0, 1, 2].map((indent) => list(style, indent));
        const page = await rtl({ blocks: [{ type: "rich_text", elements }] });
        const lines = await painted(page, ".sbk-rich-text", ITEM);
        expect(lines.length).toBe(3);
        for (const [i, line] of lines.entries()) expectMark(line, [28, 56, 84][i]!);
      });

      it(`puts the bar of a bordered ${style} list right of its marks`, async () => {
        const elements = [list(style, 0, 1), list(style, 1, 1)];
        const page = await rtl({ blocks: [{ type: "rich_text", elements }] });
        const lines = await painted(page, ".sbk-rich-text", ITEM);
        expect(lines.length).toBe(2);
        for (const [i, [bar, ...line]] of lines.entries()) {
          expect(bar).toEqual([0, 4]);
          expect(line.length).toBe(2);
          expectMark(line, [39, 67][i]!);
        }
      });

      it(`keeps the marks of ${style} lists right of their text in a rich text input`, async () => {
        // The editor takes the direction of its text, and its lists with it.
        const elements = [list(style, 0, undefined, "פריט")];
        const page = await rtl({
          view: {
            type: "modal",
            title: plain("Notes"),
            blocks: [
              {
                type: "input",
                label: plain("Note"),
                element: {
                  type: "rich_text_input",
                  action_id: "note",
                  initial_value: { type: "rich_text", elements },
                },
              },
            ],
          },
        });
        const [line] = await painted(page, ".sbk-rich-text-input__editor", "li");
        // The editor pads 12px, and its lists 26px.
        expectMark(line!, 38);
      });
    }

    it("keeps the marks of Markdown lists right of their text, nested too", async () => {
      const page = await rtl({
        blocks: [{ type: "markdown", text: "- Item\n  - Item\n\nText\n\n1. Item\n   1. Item" }],
      });
      const lines = await painted(page, ".sbk-block", ITEM);
      expect(lines.length).toBe(4);
      for (const [i, line] of lines.entries()) expectMark(line, [28, 56, 28, 56][i]!);
    });

    it("puts a quote's bar right of its text, 16px in", async () => {
      const quote = {
        type: "rich_text_quote",
        elements: [{ type: "text", text: "Item" }],
      };
      const page = await rtl({
        blocks: [
          { type: "rich_text", elements: [quote] },
          // A mrkdwn text takes its own direction, so its quote is one in Hebrew.
          { type: "section", text: { type: "mrkdwn", text: "&gt; פריט" } },
          { type: "markdown", text: "> Item" },
        ],
      });
      const quotes = ".sbk-rich-text__quote, .sbk-mrkdwn__quote";
      const lines = await painted(page, quotes, quotes);
      expect(lines.length).toBe(3);
      for (const [bar, text, ...rest] of lines) {
        expect(bar).toEqual([0, 4]);
        expect(text![0]).toBeGreaterThanOrEqual(15);
        expect(text![0]).toBeLessThanOrEqual(19);
        expect(rest).toEqual([]);
      }
    });

    it("keeps a single select's placeholder and value inside its field, clear of the chevron", async () => {
      const select = { type: "static_select", options: [option("Alpha")] };
      const page = await rtl({
        blocks: [
          {
            type: "actions",
            elements: [
              { ...select, action_id: "a", placeholder: plain("Pick") },
              { ...select, action_id: "b", initial_option: option("Alpha") },
            ],
          },
        ],
      });
      const field = ".sbk-select__control";
      const lines = await painted(page, field, `${field} > .sbk-select__chevron`);
      expect(lines.length).toBe(2);
      for (const pieces of lines) {
        // The field's borders at both ends, and between them the text and the chevron.
        expect(pieces.length).toBe(4);
        const [text, chevron] = [pieces[1]!, pieces[2]!];
        expect(text[0]).toBeGreaterThanOrEqual(8);
        expect(text[0]).toBeLessThanOrEqual(11);
        expect(chevron[0]).toBeGreaterThan(160);
      }
    });

    it("starts a multi-select's placeholder and its first chip at the field's right", async () => {
      const field = (action_id: string, more: object) => ({
        type: "input",
        label: plain("Pick"),
        element: { type: "multi_static_select", action_id, options: [option("Alpha")], ...more },
      });
      const page = await rtl({
        view: {
          type: "modal",
          title: plain("Form"),
          blocks: [
            field("a", { placeholder: plain("A placeholder that is long ".repeat(8)) }),
            field("b", { initial_options: [option("Alpha")] }),
          ],
        },
      });
      const gaps = await page.$$eval(".sbk-select__control", (fields) =>
        fields.map((el) => {
          const start = el.querySelector(".sbk-select__placeholder, .sbk-select__chip")!;
          const [box, inside] = [el.getBoundingClientRect(), start.getBoundingClientRect()];
          return [box.right - inside.right, inside.left >= box.left].map(String);
        }),
      );
      // As from left to right: Slack's 12px, and 4px with a chip's own 4px, inside a border of 1px.
      expect(gaps).toEqual([
        ["13", "true"],
        ["9", "true"],
      ]);
    });

    it("keeps the status icon of a task card and a plan inside the block, 8px from its title", async () => {
      const task = { type: "task_card", task_id: "t1", title: "Build", status: "complete" };
      const page = await rtl({
        blocks: [task, { type: "plan", title: "Release", tasks: [task] }],
      });
      for (const name of ["task-card", "plan"]) {
        const [block, icon, title] = await Promise.all(
          [`.sbk-${name}`, `.sbk-${name}__pill-icon`, `.sbk-${name}__pill-title`].map(async (s) => {
            const { x, width } = (await page.locator(s).first().boundingBox())!;
            return { left: x, right: x + width };
          }),
        );
        expect(block!.right - icon!.right).toBeCloseTo(0, 0);
        expect(icon!.left - title!.right).toBeCloseTo(8, 0);
      }
    });
  });

  // Slack's `dir="auto"` on its editor and on a task's details and output, whose text stays at the
  // left (packages/block-kit/src/richTextDirection.test.tsx holds ours to the places).
  describe("rich text with a direction of its own", () => {
    const HEBREW = "שלום Ada, מה שלומך?";
    const ENGLISH = "Hi Ada!";
    const rich = (text: string) => ({
      type: "rich_text",
      elements: [{ type: "rich_text_section", elements: [{ type: "text", text }] }],
    });
    const editor = (initial_value?: object): Mount => ({
      view: {
        type: "modal",
        title: plain("Note"),
        blocks: [
          {
            type: "input",
            label: plain("Note"),
            element: { type: "rich_text_input", action_id: "a", initial_value },
          },
        ],
      },
    });
    const task = (text: string) => ({ task_id: "t", title: "Task", details: rich(text) });
    const places: Record<string, (text: string) => Mount> = {
      "the editor": (text) => editor(rich(text)),
      "a task card": (text) => ({ blocks: [{ type: "task_card", ...task(text) }] }),
      "a plan": (text) => ({ blocks: [{ type: "plan", title: "Plan", tasks: [task(text)] }] }),
    };
    const TEXT = ".sbk-rich-text-input__editor, .sbk-task-rich-text";
    /** How far the text's first and last character are from the left and right of its room. */
    const drawn = (page: Page) =>
      page.locator(TEXT).evaluate((el) => {
        const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!;
        const { left, right } = el.getBoundingClientRect();
        const { paddingLeft, paddingRight } = getComputedStyle(el);
        const at = (i: number) => {
          const range = document.createRange();
          range.setStart(text, i);
          range.setEnd(text, i + 1);
          const box = range.getBoundingClientRect();
          return {
            left: Math.round(box.left - left - parseFloat(paddingLeft)),
            right: Math.round(right - parseFloat(paddingRight) - box.right),
          };
        };
        return { first: at(0), last: at(text.textContent!.length - 1) };
      });
    const open = async (mount: Mount, dir: string) => {
      const page = await harness.open(mount);
      await page.evaluate((dir) => document.documentElement.setAttribute("dir", dir), dir);
      for (const toggle of ["pill", "task-header"]) {
        const button = page.locator(`button[class*="__${toggle}"][aria-expanded="false"]`);
        if (await button.count()) await button.click();
      }
      await settle(page);
      return page;
    };

    for (const [place, mount] of Object.entries(places)) {
      it(`ends a Hebrew sentence in ${place} at the left of a left-to-right page`, async () => {
        const { first, last } = await drawn(await open(mount(HEBREW), "ltr"));
        expect(last.left).toBeCloseTo(0, 0);
        expect(first.left).toBeGreaterThan(50);
      });

      it(`ends an English sentence in ${place} at the right of a right-to-left page`, async () => {
        const { first, last } = await drawn(await open(mount(ENGLISH), "rtl"));
        expect(last.right).toBeCloseTo(0, 0);
        expect(first.right).toBeGreaterThan(20);
      });
    }

    it("turns what is typed, and leaves the editor's text without marks", async () => {
      const page = await open(editor(), "ltr");
      await page.locator(TEXT).click();
      await page.keyboard.type(HEBREW);
      const { first, last } = await drawn(page);
      expect(last.left).toBeCloseTo(0, 0);
      expect(first.left).toBeGreaterThan(50);
      expect((await page.locator(TEXT).textContent())!.trim()).toBe(HEBREW);
    });
  });
});
