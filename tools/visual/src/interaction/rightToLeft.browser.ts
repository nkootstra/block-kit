// Interaction tests, run in every engine: see helpers.ts.
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Page } from "playwright";
import { type Mount, settle } from "./harness";
import { inEachEngine, option, plain } from "./helpers";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

const PICTURE = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="teal"/></svg>',
)}`;
const text = (value: string) => ({ type: "mrkdwn", text: value });
const image = { type: "image", image_url: PICTURE, alt_text: "Teal" };
const rich = (value: string) => ({
  type: "rich_text",
  elements: [{ type: "rich_text_section", elements: [{ type: "text", text: value }] }],
});
const message = (...blocks: object[]): Mount => ({ blocks }) as Mount;
const modal = (element: object): Mount =>
  ({
    view: {
      type: "modal",
      title: plain("Form"),
      blocks: [{ type: "input", label: plain("Pick"), element: { action_id: "a", ...element } }],
    },
  }) as Mount;
const options = [option("Alpha"), option("Bravo")];
const task = {
  type: "task_card",
  task_id: "t",
  title: "Build",
  status: "complete",
  details: rich("Details"),
};
const chart = {
  type: "data_visualization",
  title: "Share",
  chart: { type: "pie", segments: [{ label: "Alpha", value: 40 }] },
};
const click = (selector: string) => (page: Page) => page.locator(selector).first().click();

interface Spot {
  mount: Mount;
  /** What is measured, and the box it is measured in. */
  part: string;
  within: string;
  open?: (page: Page) => Promise<unknown>;
}

const SPOTS: Record<string, Spot> = {
  "a message's avatar": {
    mount: message({ type: "section", text: text("Hi") }),
    part: ".sbk-message__avatar",
    within: ".sbk-message",
  },
  "a section's image": {
    mount: message({ type: "section", text: text("Hi"), accessory: image }),
    part: ".sbk-section__accessory img",
    within: ".sbk-section",
  },
  "the spinner past a section's button": {
    mount: {
      ...message({
        type: "section",
        text: text("Hi"),
        accessory: { type: "button", action_id: "b", text: plain("Go") },
      }),
      unanswered: true,
    } as Mount,
    part: ".sbk-section__spinner",
    within: ".sbk-section__accessory",
    open: click(".sbk-button"),
  },
  "a video's play label": {
    mount: message({
      type: "video",
      title: plain("Video"),
      alt_text: "Video",
      video_url: "https://example.com/video",
      thumbnail_url: PICTURE,
    }),
    part: ".sbk-video__play",
    within: ".sbk-video",
  },
  "the second column of a section's fields": {
    mount: message({ type: "section", fields: [text("One"), text("Two")] }),
    part: ".sbk-section__field:nth-child(2)",
    within: ".sbk-section",
  },
  "a context block's image, before its text": {
    mount: message({ type: "context", elements: [image, text("Hi")] }),
    part: ".sbk-context img",
    within: ".sbk-context",
  },
  "a radio button, before its label": {
    mount: modal({ type: "radio_buttons", options }),
    part: ".sbk-radio-buttons__input",
    within: ".sbk-radio-buttons",
  },
  "an email field's icon": {
    mount: modal({ type: "email_text_input" }),
    part: ".sbk-text-input__icon",
    within: ".sbk-text-input__wrap",
  },
  "the characters left in a field": {
    mount: modal({ type: "plain_text_input", max_length: 9, initial_value: "abc" }),
    part: ".sbk-text-input__count",
    within: ".sbk-text-input__wrap",
    open: async (page) => {
      await page.locator(".sbk-text-input").click();
      await page.keyboard.type("d");
    },
  },
  "a date picker's calendar icon": {
    mount: modal({ type: "datepicker" }),
    part: ".sbk-datepicker__icon",
    within: ".sbk-datepicker",
  },
  "a date picker's button": {
    mount: modal({ type: "datepicker" }),
    part: ".sbk-datepicker__toggle",
    within: ".sbk-datepicker",
  },
  "the check of a chosen option": {
    mount: modal({ type: "static_select", options, initial_option: options[1] }),
    part: ".sbk-select__check",
    within: ".sbk-select__menu",
    open: click(".sbk-select__control"),
  },
  "a picture before its name in a list of people": {
    mount: {
      ...message({
        type: "actions",
        elements: [{ type: "users_select", action_id: "a", placeholder: plain("Who") }],
      }),
      directory: [{ type: "user", id: "U0123456789", name: "Ada Lovelace" }],
    } as Mount,
    part: ".sbk-select__avatar",
    within: ".sbk-select__menu",
    open: click(".sbk-select__control"),
  },
  "the line beside a task's details": {
    mount: message(task),
    part: ".sbk-task-card__details",
    within: ".sbk-task-card",
    open: click(".sbk-task-card__pill"),
  },
  "a modal's close button": {
    mount: modal({ type: "plain_text_input" }),
    part: ".sbk-modal__close",
    within: ".sbk-modal",
  },
  "the close button of a chart's table": {
    mount: message(chart),
    part: ".sbk-chart-table__close",
    within: ".sbk-chart-table",
    open: async (page) => {
      await page.locator(".sbk-dataviz").hover();
      await page.getByRole("button", { name: "More actions" }).click();
      await page.getByRole("menuitem", { name: "View as table" }).click();
    },
  },
  "the name after its dot in a chart's tooltip": {
    mount: message(chart),
    part: ".sbk-chart-tooltip__name",
    within: ".sbk-chart-tooltip",
    open: async (page) => {
      const { x, y, width, height } = (await page.locator(".sbk-chart__svg").boundingBox())!;
      await page.mouse.move(x + width / 2 + 30, y + height / 2);
      await page.locator(".sbk-chart-tooltip--open").waitFor();
    },
  },
};

inEachEngine((_engine, harness) => {
  // Left to right, these places are Slack's; no reference shows a right-to-left page.
  describe("on a right-to-left page", () => {
    /** `dir` is the page's; `inside`, a nearer one on an element around the blocks. */
    const open = async (mount: Mount, dir: string, act?: Spot["open"], inside?: string) => {
      const page = await harness.open(mount, { viewport: { width: 700, height: 700 } });
      await page.evaluate(
        ([dir, inside]) => {
          document.documentElement.setAttribute("dir", dir!);
          if (inside) document.body.setAttribute("dir", inside);
        },
        [dir, inside],
      );
      await settle(page);
      await act?.(page);
      await settle(page);
      return page;
    };

    /**
     * How far the part is from the start and end of its box. For an element that draws its line in
     * `::before`, that line's distances.
     */
    const distances = async (spot: Spot, dir: "ltr" | "rtl") => {
      const page = await open(spot.mount, dir, spot.open);
      const line = spot.part === ".sbk-task-card__details";
      const [left, right] = await page
        .locator(spot.part)
        .first()
        .evaluate(
          (el, { within, line }) => {
            const outer = el.closest(within)!.getBoundingClientRect();
            const inner = el.getBoundingClientRect();
            const gaps = [inner.left - outer.left, outer.right - inner.right];
            if (!line) return gaps;
            // The line is 1px wide with a margin that takes the rest of the room.
            const { marginLeft, marginRight } = getComputedStyle(el, "::before");
            return [gaps[0]! + parseFloat(marginLeft), gaps[1]! + parseFloat(marginRight)];
          },
          { within: spot.within, line },
        );
      return dir === "ltr" ? [left!, right!] : [right!, left!];
    };

    for (const [name, spot] of Object.entries(SPOTS)) {
      it(`mirrors ${name}`, async () => {
        const [ltr, rtl] = [await distances(spot, "ltr"), await distances(spot, "rtl")];
        // Not in the middle, or a mirrored page would look the same.
        expect(Math.abs(ltr[0]! - ltr[1]!)).toBeGreaterThan(2);
        expect(Math.abs(rtl[0]! - ltr[0]!)).toBeLessThan(1);
        expect(Math.abs(rtl[1]! - ltr[1]!)).toBeLessThan(1);
      });
    }

    it("starts the placeholder of a multi-select's dialog at the right", async () => {
      const select = { type: "multi_static_select", action_id: "a", options };
      const page = await open(
        message({
          type: "section",
          text: text("Hi"),
          accessory: { ...select, placeholder: plain("Pick some") },
        }),
        "rtl",
        click(".sbk-section__accessory button"),
      );
      const gap = await page.locator(".sbk-select-dialog__placeholder").evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return (
          el.parentElement!.getBoundingClientRect().right - range.getBoundingClientRect().right
        );
      });
      // Slack's 12px, inside a border of 1px.
      expect(gap).toBeCloseTo(13, 0);
    });

    const card = (title: string) => ({ type: "card", title: text(title), body: text("Body") });
    const rows = Array.from({ length: 12 }, (_, i) => [{ type: "raw_text", text: `${i}` }]);
    for (const [name, mount, arrows, act] of [
      ["a calendar", modal({ type: "datepicker" }), ".sbk-calendar__nav svg", click("input")],
      [
        "a carousel",
        message({ type: "carousel", elements: [card("One"), card("Two")] }),
        ".sbk-carousel__arrow svg",
      ],
      [
        "a data table's pages",
        message({ type: "data_table", caption: "Rows", rows }),
        ".sbk-data-table__page-nav svg",
      ],
      ["a collapsed task", message(task), ".sbk-task-card__pill-chevron svg"],
      [
        "a collapsed container",
        message({
          type: "container",
          title: plain("Box"),
          is_collapsible: true,
          default_collapsed: true,
          child_blocks: [{ type: "section", text: text("Hi") }],
        }),
        ".sbk-container__chevron svg",
      ],
    ] as [string, Mount, string, Spot["open"]?][]) {
      it(`turns the arrows of ${name} around`, async () => {
        /** Which way each arrow points, -1 for left and 1 for right, as drawn on the page. */
        const directions = async (dir: string, inside?: string) =>
          (await open(mount, dir, act, inside)).locator(arrows).evaluateAll((svgs) =>
            svgs.map((svg) => {
              const shape = svg.querySelector<SVGPathElement>("path")!;
              const box = svg.getBoundingClientRect();
              // A year arrow is two in one path: take the first.
              const corners = 2 * shape.getAttribute("d")!.match(/M/gi)!.length;
              // Where its line starts, and its point.
              const [start, middle] = [0, shape.getTotalLength() / corners].map((at) => {
                const { x, y } = shape.getPointAtLength(at);
                const dot = document.createElementNS(svg.namespaceURI!, "rect");
                for (const [k, v] of Object.entries({ x, y, width: 0.01, height: 0.01 })) {
                  dot.setAttribute(k, String(v));
                }
                svg.append(dot);
                const drawn = dot.getBoundingClientRect().x;
                dot.remove();
                return drawn - box.left;
              });
              return Math.sign(Math.round(middle! - start!));
            }),
          );
        const [ltr, rtl] = [await directions("ltr"), await directions("rtl")];
        expect(ltr.length).toBeGreaterThan(0);
        expect(ltr).not.toContain(0);
        expect(rtl).toEqual(ltr.map((side) => -side));
        // The nearest direction counts.
        expect(await directions("rtl", "ltr")).toEqual(ltr);
      });
    }

    it("brings a carousel's next card in from the left, but not in a left-to-right part", async () => {
      const mount = message({ type: "carousel", elements: [card("One"), card("Two")] });
      const side = async (inside?: string) => {
        const [first, next] = await (
          await open(mount, "rtl", undefined, inside)
        )
          .locator(".sbk-carousel__item")
          .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().x));
        return Math.sign(next! - first!);
      };
      expect([await side(), await side("ltr")]).toEqual([-1, 1]);
    });

    it("rounds the corners of a table at its outside, also in a left-to-right part", async () => {
      const cell = { type: "raw_text", text: "Cell" };
      const table = message({
        type: "table",
        rows: [
          [cell, cell],
          [cell, cell],
        ],
      });
      const corners = async (inside?: string) =>
        (await open(table, "rtl", undefined, inside))
          .locator(".sbk-table__thead th")
          .evaluateAll((cells) =>
            cells.map((el) => {
              const { borderTopLeftRadius: left, borderTopRightRadius: right } =
                getComputedStyle(el);
              return [left !== "0px", right !== "0px"];
            }),
          );
      expect(await corners()).toEqual([
        [false, true],
        [true, false],
      ]);
      expect(await corners("ltr")).toEqual([
        [true, false],
        [false, true],
      ]);
    });

    it("leaves the caret of an open task as it is", async () => {
      const page = await open(message(task), "rtl", click(".sbk-task-card__pill"));
      const caret = page.locator(".sbk-task-card__pill-chevron");
      expect(await caret.evaluate((el) => getComputedStyle(el).scale)).toBe("none");
    });

    /** The label of the button or day that has the focus after each key. */
    const focused = async (page: Page, keys: string[]) => {
      const names: (string | null)[] = [];
      for (const key of keys) {
        await page.keyboard.press(key);
        await settle(page);
        names.push(
          await page.evaluate(
            () =>
              document.activeElement!.getAttribute("data-date") ??
              document.activeElement!.getAttribute("aria-label"),
          ),
        );
      }
      return names;
    };

    it("moves to the day at the side the arrow key points to", async () => {
      const mount = modal({ type: "datepicker", initial_date: "2026-12-16" });
      const act = async (page: Page) => {
        await click(".sbk-datepicker__toggle")(page);
        await page.locator('[data-date="2026-12-16"]').focus();
      };
      const keys = ["ArrowLeft", "ArrowRight", "ArrowDown"];
      expect(await focused(await open(mount, "rtl", act), keys)).toEqual([
        "2026-12-17",
        "2026-12-16",
        "2026-12-23",
      ]);
      expect(await focused(await open(mount, "rtl", act, "ltr"), keys)).toEqual([
        "2026-12-15",
        "2026-12-16",
        "2026-12-23",
      ]);
    });

    it("moves to the calendar's button at the side the arrow key points to", async () => {
      const page = await open(modal({ type: "datepicker" }), "rtl", async (page) => {
        await click(".sbk-datepicker__toggle")(page);
        await page.getByRole("button", { name: "Previous year" }).focus();
      });
      expect(await focused(page, ["ArrowLeft", "ArrowRight", "End"])).toEqual([
        "Previous month",
        "Previous year",
        "Next year",
      ]);
    });

    it("moves to the page button at the side the arrow key points to", async () => {
      const page = await open(
        message({ type: "data_table", caption: "Rows", rows }),
        "rtl",
        (page) => page.getByRole("button", { name: "Next page" }).focus(),
      );
      // Eleven rows are three pages.
      expect(await focused(page, ["ArrowRight", "ArrowLeft"])).toEqual(["3", "Next page"]);
    });
  });
});
