// Interaction tests, run in every engine: see helpers.ts.
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Page } from "playwright";
import { type Mount, settle, tabTo } from "./harness";
import { BLUE, fixture, inEachEngine, option, plain, SLACK_CURVE, style } from "./helpers";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

inEachEngine((_engine, harness) => {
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

    // Where the arrow's tip is: from the bubble's edge, its left side and its right side.
    const arrowOf = (page: Page) =>
      page.$eval(".sbk-tooltip", (tip) => {
        const el = tip.querySelector<HTMLElement>(".sbk-tooltip__arrow")!;
        const [bubble, arrow] = [tip.getBoundingClientRect(), el.getBoundingClientRect()];
        const x = arrow.left + arrow.width / 2;
        const round = (v: number) => Math.round(v * 1000) / 1000;
        return {
          above: round(bubble.top - arrow.top),
          below: round(arrow.bottom - bubble.bottom),
          fromCenter: round(x - bubble.left - bubble.width / 2),
          fromRight: round(bubble.right - x),
          radius: getComputedStyle(el).borderTopLeftRadius,
        };
      });

    // Slack turns its 9px box about the corner that becomes the tip, 6px past the bubble
    // (contexts/file_input/modal-input@focus-file-1).
    it("points its square-cornered arrow exactly 6px below the bubble's middle", async () => {
      const page = await open();
      const { below, fromCenter, radius } = await arrowOf(page);
      expect({ below, fromCenter, radius }).toEqual({ below: 6, fromCenter: 0, radius: "0px" });
    });

    it("points it 6px above the bubble's middle when there's no room over the control", async () => {
      const page = await open();
      await page.mouse.move(0, 0);
      await page.addStyleTag({
        content: ".sbk-file-input__button{position:fixed!important;top:0}",
      });
      await page.hover(".sbk-file-input__button");
      await page.waitForSelector(".sbk-tooltip--bottom");
      const { above, fromCenter } = await arrowOf(page);
      expect({ above, fromCenter }).toEqual({ above: 6, fromCenter: 0 });
    });

    // catalog/callout/callout@hover-menu-1: Slack's `top-right` tooltip.
    it("points it 6px below an image's tooltip, 16px from its right edge", async () => {
      const page = await harness.open(await fixture("catalog/image/title"));
      await page.hover(".sbk-image__frame");
      await page.hover(".sbk-image .sbk-hover-actions__button[aria-haspopup]");
      await page.waitForSelector(".sbk-tooltip--end.sbk-tooltip--top");
      const { below, fromRight } = await arrowOf(page);
      expect({ below, fromRight }).toEqual({ below: 6, fromRight: 16 });
    });
  });
});
