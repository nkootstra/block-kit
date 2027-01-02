// Interaction tests, run in every engine: see helpers.ts.
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Page } from "playwright";
import { type Mount, paintedAt, settle, tabTo } from "./harness";
import {
  becomes,
  CONTENT_SEC,
  fixture,
  focused,
  inEachEngine,
  list,
  option,
  plain,
  restAndQuarter,
  SLACK_CURVE,
  style,
  TEXT,
} from "./helpers";
import { runSteps } from "../probes";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

/** The timing functions of a `transition-timing-function` list, split where commas separate them. */
const timings = (value: string): string[] =>
  value.match(/cubic-bezier\([^)]*\)|steps\([^)]*\)|[a-z-]+/g) ?? [];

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

inEachEngine((engine, harness) => {
  // Measured in Block Kit Builder on 2 January 2027. The pointer only rests on the button: nothing
  // here presses it.
  describe("a link button's address", () => {
    const long = `https://example.com/${"a".repeat(480)}`;
    const link = (text: string, url: string) => ({
      type: "button",
      action_id: text,
      text: plain(text),
      url,
    });
    const hoverAt = async (
      url: string,
      at: { x: number; y: number },
      options: { theme?: "dark"; viewport?: { width: number; height: number } } = {},
    ) => {
      const page = await harness.open(
        {
          blocks: [{ type: "actions", elements: [link("Go", url)] }],
          ...(options.theme && { theme: options.theme }),
        },
        options.viewport && { viewport: options.viewport },
      );
      await page.locator(".sbk-button").evaluate((button: HTMLElement, { x, y }) => {
        Object.assign(button.style, { position: "fixed", left: `${x}px`, top: `${y}px` });
      }, at);
      await page.hover(".sbk-button");
      await page.waitForSelector(".sbk-tooltip--link");
      return page.evaluate(() => {
        const tip = document.querySelector(".sbk-tooltip")!;
        const button = document.querySelector(".sbk-button")!.getBoundingClientRect();
        const arrow = tip.querySelector<HTMLElement>(".sbk-tooltip__arrow")!;
        const box = tip.getBoundingClientRect();
        const s = getComputedStyle(tip);
        return {
          left: box.left,
          right: innerWidth - box.right,
          width: box.width,
          gap: button.top - box.bottom,
          under: box.top - button.bottom,
          // From the middle of the button to the tip of the arrow, the corner it turns about.
          off: Math.round(box.left + arrow.offsetLeft - (button.left + button.width / 2)),
          arrow: arrow.offsetLeft,
          align: s.textAlign,
          colors: [s.color, s.backgroundColor],
        };
      });
    };

    it("stands 8px above the button, at most 400px wide, its lines from the left", async () => {
      const tip = await hoverAt(long, { x: 350, y: 300 });
      expect([tip.width, tip.off, tip.align]).toEqual([400, 0, "left"]);
      // The tooltip stands on a whole pixel, and its text makes it 162.25px high.
      expect(Math.abs(tip.gap - 8)).toBeLessThanOrEqual(0.5);
      expect(tip.colors).toEqual(["rgb(255, 255, 255)", TEXT]);
    });

    it("has Slack's dark colors in the dark theme", async () => {
      const tip = await hoverAt("https://example.com", { x: 350, y: 300 }, { theme: "dark" });
      expect(tip.colors).toEqual(["rgb(248, 248, 248)", "rgb(33, 36, 40)"]);
    });

    it("stays 3px from the window's edges and still points at the button", async () => {
      const left = await hoverAt(long, { x: 40, y: 300 });
      expect([left.left, left.off]).toEqual([3, 0]);
      const right = await hoverAt(long, { x: 720, y: 300 });
      expect([right.right, right.off]).toEqual([3, 0]);
      // Half out of an 800px window, the button is under the bubble's rounded corner: the arrow's tip
      // stops 15px from the side.
      const out = await hoverAt(long, { x: 772, y: 300 });
      expect([out.right, out.arrow]).toEqual([3, 385]);
    });

    it("goes below the button without room above", async () => {
      expect((await hoverAt(long, { x: 350, y: 20 })).under).toBe(8);
    });

    it("describes the button to the keyboard until Escape, which keeps the focus", async () => {
      const page = await harness.open({
        blocks: [{ type: "actions", elements: [link("Go", "https://example.com/Docs")] }],
      });
      await tabTo(page, ".sbk-button");
      const described = () =>
        page.evaluate(() => {
          const id = document.activeElement!.getAttribute("aria-describedby");
          return id && document.getElementById(id)?.textContent;
        });
      expect(await described()).toBe("https://example.com/docs");
      await page.keyboard.press("Escape");
      await becomes(() => page.getByRole("tooltip").count(), 0);
      expect(await described()).toBeNull();
      expect(await focused(page)).toBe("Go");
    });

    it("fits a narrow screen", async () => {
      const tip = await hoverAt(long, { x: 40, y: 400 }, { viewport: { width: 320, height: 700 } });
      expect(tip.width).toBe(304);
      expect(Math.min(tip.left, tip.right)).toBeGreaterThanOrEqual(3);
    });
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

  // Forced colors repaint a filled button like the page around it. An outline button has a border to
  // show where it is; a filled one has none, so there it draws an outline inside its own edge.
  describe("the edge of a message's filled buttons in forced colors", () => {
    for (const kind of ["primary", "danger"] as const) {
      it(`outlines a ${kind} button without changing its size, and keeps the focus outline`, async () => {
        const selector = `.sbk-button--${kind}`;
        const page = await harness.open({
          blocks: [
            {
              type: "actions",
              elements: [{ type: "button", text: plain("Approve"), action_id: "b", style: kind }],
            },
          ],
        });
        const outline = async () => {
          const s = await style(page, selector);
          return [s.outlineStyle, s.outlineWidth, s.outlineOffset];
        };
        const size = () =>
          page.locator(selector).evaluate((el) => [el.clientWidth, el.clientHeight]);
        const before = await size();
        expect((await outline())[0]).toBe("none");

        await page.emulateMedia({ forcedColors: "active" });
        // Not every engine can emulate forced colors; where it can't, the media query never applies.
        if (!(await page.evaluate(() => matchMedia("(forced-colors: active)").matches))) return;
        await settle(page);
        expect(await outline()).toEqual(["solid", "1px", "-1px"]);
        expect(await size()).toEqual(before);
        // Down the middle of the button: its edge, a row lower where it starts on half a pixel, then
        // its fill.
        const middle = before[0]! / 2;
        const [top, next, fill] = [
          await paintedAt(page, selector, middle, 0),
          await paintedAt(page, selector, middle, 1),
          await paintedAt(page, selector, middle, 4),
        ].map(String);
        expect([top, next].some((edge) => edge !== fill)).toBe(true);

        await tabTo(page, selector);
        expect(await outline()).toEqual(["solid", "2px", "0px"]);
      });
    }
  });

  // Slack's `c-icon_button--outline` (catalog/card-and-carousel/carousel, its @dark and its
  // @focus-arrow-2 references). The first arrow is grayed at the first card, so the second is read.
  // interactive/update-message@click-button-1 and @enter-button-2: Slack's button keeps the focus.
  // The reference of the click shows no focus ring.
  describe("a pressed button", () => {
    const unringed = { boxShadow: "none", outlineStyle: "none" };
    const ring = async (page: Page) => {
      await page.mouse.move(790, 690);
      await settle(page);
      const { boxShadow, outlineStyle } = await style(page, ".sbk-button");
      return { boxShadow, outlineStyle };
    };

    it("shows no focus ring after a mouse click, and Tab moves on from it", async () => {
      const page = await harness.open(await fixture("interactive/update-message"));
      await page.locator(".sbk-button").first().click();
      expect(await ring(page)).toEqual(unringed);
      // WebKit, like Safari, doesn't focus a clicked button; Tab still starts from it.
      if (engine !== "webkit") expect(await focused(page)).toBe("Approve");
      await page.keyboard.press("Tab");
      expect(await focused(page)).toBe("Deny");
    });

    it("keeps the focus and its ring after Enter", async () => {
      const page = await harness.open(await fixture("interactive/update-message"));
      await tabTo(page, ".sbk-button");
      const before = await ring(page);
      await page.keyboard.press("Enter");
      expect(await focused(page)).toBe("Approve");
      expect(before).not.toEqual(unringed);
      expect(await ring(page)).toEqual(before);
    });

    // contexts/button/accessory@press-twice.
    const actionCount = (page: Page) => page.evaluate(() => Number(document.body.dataset.actions));
    const SECTION = [
      {
        type: "section",
        text: { type: "mrkdwn", text: "Deploy" },
        accessory: { type: "button", action_id: "go", text: { type: "plain_text", text: "Go" } },
      },
    ];

    it("sends one action for a double click", async () => {
      const page = await harness.open({ blocks: SECTION });
      await page.locator(".sbk-button").dblclick();
      expect(await actionCount(page)).toBe(1);
    });

    // Playwright's own click would wait for the button to take presses again, and then count.
    it("gets a probe's second click while it is still disabled", async () => {
      const page = await harness.open({ blocks: SECTION });
      await runSteps(page, [{ click: "button-1" }, { click: "button-1" }]);
      expect(await actionCount(page)).toBe(1);
    });

    it("sends one action for Enter twice, and keeps the focus", async () => {
      const page = await harness.open({ blocks: SECTION });
      await tabTo(page, ".sbk-button");
      await page.keyboard.press("Enter");
      await page.keyboard.press("Enter");
      expect(await actionCount(page)).toBe(1);
      expect(await focused(page)).toBe("Go");
    });
  });

  describe("carousel arrows", () => {
    for (const [theme, icon, border] of [
      ["light", "rgb(69, 68, 71)", "rgba(94, 93, 96, 0.45)"],
      ["dark", "rgb(185, 186, 189)", "rgba(121, 124, 129, 0.5)"],
    ] as const) {
      it(`draws the arrows in Slack's ${theme} colors, and the focus ring in place of the border`, async () => {
        const page = await harness.open({
          ...(await fixture("catalog/card-and-carousel/carousel")),
          theme,
        });
        const next = '.sbk-carousel__arrow:not([aria-disabled="true"])';
        const rest = await style(page, next);
        expect([rest.color, rest.borderTopColor]).toEqual([icon, border]);
        await tabTo(page, next);
        await settle(page);
        const focused = await style(page, next);
        expect(focused.borderTopColor).toBe("rgba(0, 0, 0, 0)");
        expect(focused.boxShadow).not.toBe("none");
      });
    }
  });

  const openConfirm = async (style: "primary" | "danger", label = "Yes") => {
    const page = await harness.open({
      blocks: [
        {
          type: "actions",
          elements: [
            {
              type: "button",
              text: plain("Go"),
              action_id: "b",
              confirm: {
                title: plain("Are you sure?"),
                text: plain("Everyone gets it."),
                confirm: plain(label),
                deny: plain(label),
                style,
              },
            },
          ],
        },
      ],
    });
    await page.click(".sbk-button");
    await page.waitForSelector(".sbk-confirm");
    await settle(page);
    return page;
  };

  // Slack's filled `c-button--medium` has no border, only 12px on either side of its text; the
  // outline button beside it adds a 1px border (extra/actions/more-elements@confirm,
  // extra/modal/form). Up to 80px the least width hides the difference, so these labels are long.
  describe("a long label on a dialog's buttons", () => {
    const long = "Send the weekly report";
    /** What a button adds to the width of its text. */
    const around = (page: Page, selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((button) => {
          const text = document.createRange();
          text.selectNodeContents(button);
          const width = button.getBoundingClientRect().width;
          return Math.round((width - text.getBoundingClientRect().width) * 10) / 10;
        });

    for (const kind of ["primary", "danger"] as const) {
      it(`leaves 24px around a confirm dialog's ${kind} label, and 26px around Cancel's`, async () => {
        const page = await openConfirm(kind, long);
        expect({
          confirm: await around(page, `.sbk-confirm__button--${kind}`),
          cancel: await around(page, ".sbk-confirm__button--deny"),
        }).toEqual({ confirm: 24, cancel: 26 });
      });
    }

    it("leaves 24px around a modal's Submit label, and 26px around Cancel's", async () => {
      const page = await harness.open({
        view: {
          type: "modal",
          title: plain("Title"),
          submit: plain(long),
          close: plain(long),
          blocks: [{ type: "section", text: plain("Body") }],
        },
      });
      expect({
        submit: await around(page, ".sbk-modal__button--primary"),
        cancel: await around(page, ".sbk-modal__button--secondary"),
      }).toEqual({ submit: 24, cancel: 26 });
    });
  });

  // Slack's fill stops at the border of an outline button, so on hover the shadow shows through that
  // border (section/overflow@hover-overflow-1+mobile, contexts/file_input/modal-input@hover-file-1).
  // Under the focus ring the border is transparent, and the fill lies under it.
  describe("the fill of an outline button", () => {
    const section = (accessory: object): Mount => ({
      blocks: [{ type: "section", text: plain("Body"), accessory }],
    });
    const view = {
      type: "modal",
      title: plain("Title"),
      submit: plain("Submit"),
      close: plain("Cancel"),
      blocks: [{ type: "input", label: plain("File"), element: { type: "file_input" } }],
    };
    const multi = { type: "multi_static_select", action_id: "m", options: [option("Alpha")] };
    for (const [name, selector, open, focused] of [
      [
        "an overflow menu",
        ".sbk-overflow__button",
        () => harness.open(section({ type: "overflow", action_id: "o", options: [option("A")] })),
        "border-box",
      ],
      ["a file input", ".sbk-file-input__button", () => harness.open({ view }), "border-box"],
      [
        "a confirm dialog's Cancel",
        ".sbk-confirm__button--deny",
        () => openConfirm("primary"),
        "border-box",
      ],
      // A modal's own Cancel keeps its border when focused.
      [
        "a modal's Cancel",
        ".sbk-modal__button--secondary",
        () => harness.open({ view }),
        "padding-box",
      ],
      [
        "a select dialog's Cancel",
        ".sbk-select-dialog__footer button:first-child",
        async () => {
          const page = await harness.open(section(multi));
          await page.click(".sbk-section__accessory .sbk-select__control");
          return page;
        },
        "border-box",
      ],
    ] as const) {
      it(`stops at the border of ${name}, hovered too`, async () => {
        const page = await open();
        const clip = () =>
          page
            .locator(selector)
            .first()
            .evaluate((el) => getComputedStyle(el).backgroundClip);
        expect(await clip()).toBe("padding-box");
        await page.hover(selector);
        await settle(page);
        expect((await style(page, selector)).boxShadow).not.toBe("none");
        expect(await clip()).toBe("padding-box");
        await page.mouse.move(0, 0);
        await tabTo(page, selector);
        expect(await clip()).toBe(focused);
      });
    }
  });

  // The hover shadow and the focus ring are both a `box-shadow`. As on a message's button, the ring
  // is the one that shows.
  describe("a dialog's focused button under the pointer", () => {
    const keepsRing = async (page: Page, selector: string) => {
      await tabTo(page, selector);
      await settle(page);
      const ring = (await style(page, selector)).boxShadow;
      expect(ring).toStartWith("rgb(18, 100, 163) 0px 0px 0px 1px");
      await page.hover(selector);
      await settle(page);
      expect((await style(page, selector)).boxShadow).toBe(ring);
    };

    for (const [kind, selector] of [
      ["primary", ".sbk-confirm__button--primary"],
      ["danger", ".sbk-confirm__button--danger"],
      ["primary", ".sbk-confirm__button--deny"],
    ] as const) {
      it(`keeps the ring of ${selector}`, async () => {
        await keepsRing(await openConfirm(kind), selector);
      });
    }

    for (const selector of [".sbk-modal__button--primary", ".sbk-modal__button--secondary"]) {
      it(`keeps the ring of ${selector}`, async () => {
        const page = await harness.open({
          view: {
            type: "modal",
            title: plain("Title"),
            submit: plain("Submit"),
            close: plain("Cancel"),
            blocks: [{ type: "section", text: plain("Body") }],
          },
        });
        await keepsRing(page, selector);
      });
    }
  });

  // Forced colors repaint a filled button like the page around it. Cancel has a border to show where
  // it is; a filled button has none, so there it draws an outline inside its own edge.
  describe("the edge of a dialog's filled buttons in forced colors", () => {
    const confirming = (style: "primary" | "danger"): Mount => ({
      blocks: [
        {
          type: "actions",
          elements: [
            {
              type: "button",
              text: plain("Go"),
              action_id: "b",
              confirm: {
                title: plain("Are you sure?"),
                text: plain("Everyone gets it."),
                confirm: plain("Send it"),
                deny: plain("Cancel"),
                style,
              },
            },
          ],
        },
      ],
    });
    for (const [what, selector, mount, opener] of [
      [
        "a confirm dialog's primary button",
        ".sbk-confirm__button--primary",
        confirming("primary"),
        ".sbk-button",
      ],
      [
        "a confirm dialog's danger button",
        ".sbk-confirm__button--danger",
        confirming("danger"),
        ".sbk-button",
      ],
      [
        "a modal's Submit",
        ".sbk-modal__button--primary",
        {
          view: {
            type: "modal",
            title: plain("Title"),
            submit: plain("Submit"),
            close: plain("Cancel"),
            blocks: [{ type: "section", text: plain("Body") }],
          },
        },
        undefined,
      ],
      [
        "the Confirm of a multi-select's dialog",
        ".sbk-modal__button--primary",
        {
          blocks: [
            {
              type: "section",
              text: plain("Pick some"),
              accessory: {
                type: "multi_static_select",
                action_id: "s",
                placeholder: plain("Select"),
                options: [option("Alpha")],
              },
            },
          ],
        },
        ".sbk-select__control",
      ],
    ] satisfies [string, string, Mount, string | undefined][]) {
      it(`outlines ${what} without changing its size, and keeps the focus outline`, async () => {
        const page = await harness.open(mount);
        if (opener) await page.click(opener);
        await page.waitForSelector(selector);
        await settle(page);
        const outline = async () => {
          const s = await style(page, selector);
          return [s.outlineStyle, s.outlineWidth, s.outlineOffset];
        };
        const size = () =>
          page.locator(selector).evaluate((el) => [el.clientWidth, el.clientHeight]);
        const before = await size();
        expect((await outline())[0]).toBe("none");

        await page.emulateMedia({ forcedColors: "active" });
        // Not every engine can emulate forced colors; where it can't, the media query never applies.
        if (!(await page.evaluate(() => matchMedia("(forced-colors: active)").matches))) return;
        await settle(page);
        expect(await outline()).toEqual(["solid", "1px", "-1px"]);
        expect(await size()).toEqual(before);
        // Down the middle of the button: its edge, a row lower where it starts on half a pixel, then
        // its fill.
        const middle = before[0]! / 2;
        const [top, next, fill] = [
          await paintedAt(page, selector, middle, 0),
          await paintedAt(page, selector, middle, 1),
          await paintedAt(page, selector, middle, 4),
        ].map(String);
        expect([top, next].some((edge) => edge !== fill)).toBe(true);

        await tabTo(page, selector);
        expect(await outline()).toEqual(["solid", "2px", "0px"]);
      });
    }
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

    // contexts/button/accessory@click-button-1: every reference holds the two arcs of Slack's spinner
    // a quarter through their turn, at these angles.
    it("rests the waiting button's spinner a quarter through its turn", async () => {
      const page = await harness.open({
        blocks: [
          { type: "actions", elements: [{ type: "button", text: plain("Go"), action_id: "b" }] },
        ],
        unanswered: true,
      });
      await page.click(".sbk-button");
      await page.waitForSelector(".sbk-spinner__arc");
      const degrees = (matrix: string) => {
        const [cos, sin] = matrix.match(/-?[\d.]+(?:e-?\d+)?/g)!.map(Number);
        return Math.round((Math.atan2(sin!, cos!) * 1800) / Math.PI) / 10;
      };
      const arcs = await restAndQuarter(page, ".sbk-spinner__arc", "transform");
      expect(arcs.map((arc) => degrees(arc.rest))).toEqual([119.6, 67.4]);
      expect(arcs.map((arc) => degrees(arc.quarter))).toEqual([119.6, 67.4]);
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

    // contexts/multi_static_select/accessory@dialog-hover-deny-1 and
    // extra/modal/input-confirm@hover-cancel-1: gray like every outline button.
    describe("Cancel under the pointer", () => {
      const text = plain("Body");
      const modal = {
        type: "modal",
        title: plain("Title"),
        submit: plain("Submit"),
        close: plain("Cancel"),
        blocks: [{ type: "section", text }],
      };
      const accessory = { type: "multi_static_select", action_id: "m", options: [option("Alpha")] };
      it.each([
        ["a modal", { view: modal }, undefined, ".sbk-modal__footer"],
        [
          "a selection dialog",
          { blocks: [{ type: "section", text, accessory }] },
          ".sbk-select__control",
          ".sbk-select-dialog__footer",
        ],
      ] as const)("turns gray in %s, also while pressed", async (_, mount, opener, footer) => {
        const page = await harness.open(mount as unknown as Mount);
        if (opener) await page.click(opener);
        const cancel = page.locator(`${footer} .sbk-modal__button`).filter({ hasText: "Cancel" });
        const primary = page.locator(`${footer} .sbk-modal__button--primary`);
        const fill = async (el: typeof cancel) => {
          await settle(page);
          return el.evaluate((e) => getComputedStyle(e).backgroundColor);
        };
        expect(await fill(cancel)).toBe("rgb(255, 255, 255)");
        await cancel.hover();
        expect(await fill(cancel)).toBe("rgb(248, 248, 248)");
        await page.mouse.down();
        expect(await fill(cancel)).toBe("rgb(248, 248, 248)");
        // The filled button beside it keeps its color.
        const green = await fill(primary);
        await primary.hover();
        expect(await fill(primary)).toBe(green);
      });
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
        // Slack fades a container around the button; ours is the button, whose colors ease as well.
        expect([
          s.opacity,
          list(s.transitionProperty)[0],
          list(s.transitionDuration)[0],
          timings(s.transitionTimingFunction)[0],
        ]).toEqual(["0", "opacity", "0.08s", "ease-in-out"]);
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
      for (const [theme, gray, text, fill, blend, tint] of [
        [
          "light",
          CONTENT_SEC,
          TEXT,
          "rgb(234, 234, 234)",
          "multiply",
          "linear-gradient(rgba(69, 68, 71, 0.13), rgba(69, 68, 71, 0.13))",
        ],
        [
          "dark",
          "rgb(185, 186, 189)",
          "rgb(248, 248, 248)",
          "rgb(33, 36, 40)",
          "lighten",
          "linear-gradient(rgba(248, 248, 248, 0.18), rgba(248, 248, 248, 0.18))",
        ],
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

        it(`tints ${name}'s copy button while pressed in ${theme}`, async () => {
          const page = await harness.open({ ...(await fixture(mount)), theme });
          const button = page.locator(selector).first();
          const tinted = () =>
            button.evaluate((el) => {
              const s = getComputedStyle(el);
              return [s.color, s.backgroundColor, s.backgroundBlendMode, s.backgroundImage];
            });
          await button.hover();
          await settle(page);
          expect(await tinted()).toEqual([text, fill, "normal", "none"]);
          await page.mouse.down();
          await settle(page);
          const pressed = await tinted();
          await page.mouse.up();
          expect(pressed).toEqual([text, fill, blend, tint]);
        });
      }

      it(`fades the colors of ${name}'s copy button in 80ms`, async () => {
        const page = await harness.open(await fixture(mount));
        const s = await style(page, selector);
        const durations = list(s.transitionDuration);
        const curves = timings(s.transitionTimingFunction);
        const fades = Object.fromEntries(
          list(s.transitionProperty).map((property, i) => [
            property,
            `${durations[i % durations.length]} ${curves[i % curves.length]}`,
          ]),
        );
        const eased = `0.08s ${SLACK_CURVE}`;
        expect(fades).toMatchObject({
          color: eased,
          "background-color": eased,
          "border-color": eased,
        });
      });
    }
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

    // catalog/section/overflow and contexts/overflow/home: 13px in a message's small button, 15px in
    // the Home tab's medium one. The dots are 3.5 of 20 units wide and reach from 2 to 18.
    it("draws its dots at Slack's size in a message and larger on the Home tab", async () => {
      const elements = [{ type: "overflow", action_id: "o", options: [option("Edit")] }];
      const blocks = [{ type: "actions", elements }];
      const dots = async (mount: Mount) => {
        const page = await harness.open(mount);
        return page.locator(".sbk-overflow__button svg").evaluate((el) => {
          const drawn = [...el.querySelectorAll("circle")].map((c) => c.getBBox());
          const last = drawn.at(-1)!;
          return {
            size: el.getBoundingClientRect().width,
            from: drawn[0]!.x,
            to: last.x + last.width,
            widths: drawn.map((d) => d.width),
          };
        });
      };
      const drawing = { from: 2, to: 18, widths: [3.5, 3.5, 3.5] };
      expect(await dots({ blocks })).toEqual({ size: 13, ...drawing });
      expect(await dots({ view: { type: "home", blocks } })).toEqual({ size: 15, ...drawing });
    });

    // extra/actions/longest-options@menu
    it("keeps an option's long label on one line, cut off without an ellipsis", async () => {
      const long = "Archive this message for everyone in the channel";
      const page = await harness.open({
        blocks: [
          {
            type: "actions",
            elements: [{ type: "overflow", action_id: "o", options: [option(long)] }],
          },
        ],
      });
      await page.click(".sbk-overflow__button");
      const label = await page.locator(".sbk-overflow__label").evaluate((el) => ({
        width: el.getBoundingClientRect().width,
        height: el.getBoundingClientRect().height,
        cutOff: el.scrollWidth > el.clientWidth,
        ellipsis: getComputedStyle(el).textOverflow,
      }));
      expect(label).toEqual({ width: 202, height: 28, cutOff: true, ellipsis: "clip" });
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

    // Slack's data table menu keeps the focus on Tab (extra/fidelity/data-table/many-items@tab-column-1).
    for (const [menu, trigger, blocks] of [
      ["overflow menu", ".sbk-overflow__button", overflow.blocks],
      [
        "data table's More actions menu",
        '.sbk-data-table [aria-label="More actions"]',
        [
          {
            type: "data_table",
            caption: "Stages",
            rows: [[{ type: "raw_text", text: "Stage" }], [{ type: "raw_text", text: "Build" }]],
          },
        ],
      ],
    ] as const) {
      it(`keeps the ${menu} working after Tab`, async () => {
        const page = await harness.open({ blocks: [...blocks!] });
        await page.click(trigger);
        for (const key of ["ArrowDown", "Tab", "ArrowDown"]) await page.keyboard.press(key);
        expect(await page.locator('[role="menuitem"][data-active]').count()).toBe(1);
        expect(
          await page.locator('[role="menuitem"]').nth(1).getAttribute("data-active"),
        ).not.toBeNull();
        await page.keyboard.press("Escape");
        expect(await page.locator('[role="menu"]').count()).toBe(0);
      });
    }

    // The menu stays open behind the dialog, and React hands it the keys pressed there.
    it("leaves the keys to the confirm dialog an option opens", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "actions",
            elements: [
              {
                type: "overflow",
                action_id: "o",
                options: [option("Edit"), option("Delete")],
                confirm: { title: plain("Sure?"), text: plain("It goes."), deny: plain("Keep") },
              },
            ],
          },
        ],
      });
      await page.click(".sbk-overflow__button");
      for (const key of ["ArrowDown", "Enter", "Tab", "Tab"]) await page.keyboard.press(key);
      expect(await focused(page)).toBe("Keep");
      await page.keyboard.press("Enter");
      expect(await page.locator('[role="alertdialog"]').count()).toBe(0);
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
          path: "M5.15 7.66",
        });
        expect(other.checked).toBe("false");
      });
    }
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

        // extra/confirm/long-{primary,danger}-label@confirm-hover-confirm-1 and +dark. Pressing isn't
        // recorded there: it follows the button above, Slack's same `c-button`.
        it(`tints and lifts a confirm dialog's ${style} button in ${theme}`, async () => {
          const confirm = {
            title: plain("Are you sure?"),
            text: plain("Everyone gets it."),
            confirm: plain("Yes"),
            deny: plain("No"),
            style,
          };
          const page = await harness.open({
            theme,
            blocks: [
              {
                type: "actions",
                elements: [{ type: "button", action_id: "b", text: plain("Go"), confirm }],
              },
            ],
          });
          await page.click(".sbk-button");
          const button = `.sbk-confirm__button--${style}`;
          const shadow = (selector: string) =>
            page.$eval(selector, (el) => getComputedStyle(el).boxShadow);
          const lifted =
            "rgba(0, 0, 0, 0.098) 0px 1px 3px 0px, rgba(0, 0, 0, 0.098) 0px 1px 2px -1px";
          await page.hover(".sbk-confirm__button--deny");
          await settle(page);
          expect([await shadow(".sbk-confirm__button--deny"), await shadow(button)]).toEqual([
            lifted,
            "none",
          ]);
          await page.hover(button);
          await settle(page);
          expect([await tint(page, button), await shadow(button)]).toEqual([
            [blend, `linear-gradient(${hover}, ${hover})`],
            lifted,
          ]);
          await page.mouse.down();
          await settle(page);
          expect([await tint(page, button), await shadow(button)]).toEqual([
            [blend, `linear-gradient(${pressed}, ${pressed})`],
            "none",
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

  // extra/home/auth-provider-details: the other menus on App Home are 31 x 36.
  it("draws the menu of a connected account small, in the middle of its row", async () => {
    const view = (await fixture("extra/home/auth-provider-details")) as Mount["view"];
    const page = await harness.open({ view });
    const row = page.locator(".sbk-auth-provider", { has: page.locator(".sbk-overflow") });
    const card = (await row.boundingBox())!;
    const menu = (await row.locator(".sbk-overflow__button").boundingBox())!;
    expect([menu.width, menu.height]).toEqual([30, 28]);
    expect(menu.y + menu.height / 2 - (card.y + card.height / 2)).toBe(0);

    // An app's own rules stay the stronger ones.
    await page.addStyleTag({
      content:
        ".sbk-overflow { align-self: flex-end } .sbk-home .sbk-overflow__button { width: 50px }",
    });
    const own = (await row.locator(".sbk-overflow__button").boundingBox())!;
    expect(own.width).toBe(50);
    expect(own.y).toBeGreaterThan(menu.y);
  });
});
