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

  // As in Slack's confirm and selection dialogs; no recording shows its modal.
  describe("an opened modal's keys", () => {
    const input = (label: string, element: object) => ({
      type: "input",
      optional: true,
      label: plain(label),
      element,
    });
    const colors = [option("Red"), option("Blue")];
    const modal = (...blocks: object[]) => ({
      type: "modal" as const,
      title: plain("New entry"),
      close: plain("Cancel"),
      submit: plain("Save"),
      blocks,
    });
    const open = async (opens: Mount["opens"]) => {
      const page = await harness.open({
        blocks: [
          {
            type: "actions",
            elements: [
              { type: "overflow", action_id: "open", options: [option("Edit")] },
              { type: "button", action_id: "b", text: plain("Page") },
            ],
          },
        ],
        opens,
      });
      await page.click(".sbk-overflow__button");
      await page.click(".sbk-overflow__option");
      await page.waitForSelector(".sbk-modal-layer .sbk-modal");
      return page;
    };
    const press = async (page: Page, ...keys: string[]) => {
      for (const key of keys) await page.keyboard.press(key);
    };
    const modals = (page: Page) => page.locator('.sbk-modal[role="dialog"]').count();
    const active = (page: Page) =>
      page.evaluate(() => {
        const el = document.activeElement!;
        return el.getAttribute("aria-label") ?? el.className;
      });

    it("keeps Tab inside it, both ways", async () => {
      const page = await open(modal(input("Name", { type: "plain_text_input", action_id: "n" })));
      expect(await active(page)).toContain("sbk-modal");
      await press(page, "Tab");
      expect(await active(page)).toBe("Close");
      await press(page, "Shift+Tab");
      expect(await active(page)).toContain("sbk-modal__button--primary");
      await press(page, "Tab");
      expect(await active(page)).toBe("Close");
    });

    it("goes round through the footer's own Close", async () => {
      const page = await open({ type: "modal", title: plain("New entry"), blocks: [] });
      await press(page, "Shift+Tab");
      expect(await active(page)).toContain("sbk-modal__button--secondary");
      await press(page, "Tab");
      expect(await active(page)).toBe("Close");
    });

    it("gives the focus back to what opened it on Escape", async () => {
      const page = await open(modal());
      await press(page, "Escape");
      expect(await modals(page)).toBe(0);
      expect(await active(page)).toBe("More options");
    });

    it("shows no ring around itself", async () => {
      const page = await open(modal());
      await press(page, "Shift");
      expect((await style(page, '.sbk-modal[role="dialog"]')).outlineStyle).toBe("none");
    });

    // What is open in the modal takes the first Escape, the modal the next.
    const layers = [
      {
        name: "a select's list",
        element: { type: "static_select", action_id: "s", options: colors },
        press: ".sbk-modal .sbk-select__control",
        layer: ".sbk-select__menu",
      },
      {
        name: "a calendar",
        element: { type: "datepicker", action_id: "d" },
        press: ".sbk-modal .sbk-datepicker__input",
        layer: ".sbk-datepicker__popup",
      },
      {
        name: "a calendar with the focus in it",
        element: { type: "datepicker", action_id: "d" },
        press: ".sbk-modal .sbk-datepicker__toggle",
        layer: ".sbk-datepicker__popup",
      },
      {
        name: "a list of times",
        element: { type: "timepicker", action_id: "t" },
        press: ".sbk-modal .sbk-timepicker__control",
        layer: ".sbk-timepicker__menu",
      },
    ];
    for (const { name, element, press: target, layer } of layers) {
      it(`closes ${name} before the modal`, async () => {
        const page = await open(modal(input("Pick", element)));
        await page.click(target);
        await page.waitForSelector(layer);
        await press(page, "Escape");
        expect([await page.locator(layer).count(), await modals(page)]).toEqual([0, 1]);
        await press(page, "Escape");
        expect(await modals(page)).toBe(0);
      });
    }

    it("closes a calendar Tab has left before the modal, and keeps what was typed", async () => {
      const page = await open(
        modal(
          input("Name", { type: "plain_text_input", action_id: "n" }),
          input("Day", { type: "datepicker", action_id: "d" }),
        ),
      );
      const calendar = page.locator(".sbk-datepicker__popup");
      const name = page.locator(".sbk-modal").getByRole("textbox", { name: "Name" });
      await name.fill("Ada Lovelace");
      await page.click(".sbk-modal .sbk-datepicker__input");
      await calendar.waitFor();
      await press(page, "Tab");
      expect([await active(page), await calendar.count()]).toEqual(["Open calendar", 1]);
      await press(page, "Escape");
      expect([await active(page), await calendar.count()]).toEqual(["Open calendar", 0]);
      expect(await name.inputValue()).toBe("Ada Lovelace");
      await press(page, "Escape");
      expect(await modals(page)).toBe(0);
    });

    it("closes a menu, and the confirm dialog of a button, before the modal", async () => {
      const confirm = { title: plain("Sure?"), text: plain("It goes."), deny: plain("Keep") };
      const page = await open(
        modal({
          type: "actions",
          elements: [
            { type: "overflow", action_id: "o", options: colors },
            { type: "button", action_id: "b", text: plain("Delete"), confirm },
          ],
        }),
      );
      await page.click(".sbk-modal .sbk-overflow__button");
      await page.waitForSelector(".sbk-overflow__menu");
      await press(page, "Escape");
      expect([await page.locator(".sbk-overflow__menu").count(), await modals(page)]).toEqual([
        0, 1,
      ]);
      await page.click(".sbk-modal .sbk-button");
      await page.waitForSelector(".sbk-confirm");
      await press(page, "Tab");
      expect(await active(page)).toBe("Close");
      expect(await page.evaluate(() => !!document.activeElement!.closest(".sbk-confirm"))).toBe(
        true,
      );
      await press(page, "Escape");
      expect([await page.locator(".sbk-confirm").count(), await modals(page)]).toEqual([0, 1]);
    });

    it("leaves a number input its own keys, and closes on Escape from it", async () => {
      const element = { type: "number_input", action_id: "n", is_decimal_allowed: true };
      const page = await open(modal(input("Guests", element)));
      const guests = page.locator(".sbk-modal").getByRole("spinbutton", { name: "Guests" });
      await press(page, "Tab", "Tab");
      await page.keyboard.type("2");
      await press(page, "ArrowUp");
      expect(await guests.inputValue()).toBe("3");
      await page.keyboard.type("e");
      await page.click(".sbk-modal__button--primary");
      expect(await page.locator(".sbk-modal .sbk-input__error").innerText()).toBe(
        "Please enter a number.",
      );
      await guests.focus();
      await press(page, "Escape");
      expect(await modals(page)).toBe(0);
    });

    it("keeps Tab in a calendar opened from it", async () => {
      const page = await open(modal(input("Day", { type: "datepicker", action_id: "d" })));
      await page.click(".sbk-modal .sbk-datepicker__toggle");
      await page.waitForSelector(".sbk-datepicker__popup");
      for (let i = 0; i < 6; i++) {
        await press(page, "Tab");
        expect(
          await page.evaluate(() => !!document.activeElement!.closest(".sbk-datepicker__popup")),
        ).toBe(true);
      }
    });
  });

  describe("a person's profile card", () => {
    // The page has no `box-sizing` of its own, and the card has 20px of padding on each side.
    it("is 300px wide in an app without a reset", async () => {
      const mention = { type: "user", user_id: "U0123456789" };
      const page = await harness.open({
        blocks: [
          {
            type: "rich_text",
            elements: [{ type: "rich_text_section", elements: [mention] }],
          },
        ],
        users: { U0123456789: "Ada" },
      });
      await page.click(".sbk-mention--user");
      const card = page.getByRole("dialog", { name: "Ada" });
      await card.waitFor();
      expect((await card.boundingBox())!.width).toBe(300);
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

  // extra/confirm/long-primary-label@confirm, contexts/file_input/modal-input. Slack rounds the dialog,
  // its header and its footer, each with a background: where they lie on each other, the soft edge of a
  // corner is more solid.
  describe("a dialog's edge", () => {
    const corners = (page: Page, selector: string) =>
      page.locator(selector).evaluate((el) => {
        const { borderRadius, backgroundColor } = getComputedStyle(el);
        return { borderRadius, backgroundColor };
      });
    const surface = (borderRadius: string) => ({
      borderRadius,
      backgroundColor: "rgb(255, 255, 255)",
    });

    const asks = {
      blocks: [
        {
          type: "actions",
          elements: [
            {
              type: "button",
              action_id: "b",
              text: plain("Ask"),
              confirm: { title: plain("Sure?"), text: plain("Really?") },
            },
          ],
        },
      ],
    };

    it("rounds the header and the footer of a confirm dialog", async () => {
      const page = await harness.open(asks);
      await page.click(".sbk-button");
      expect(await corners(page, ".sbk-confirm__header")).toEqual(surface("8px 8px 0px 0px"));
      expect(await corners(page, ".sbk-confirm__actions")).toEqual(surface("0px 0px 8px 8px"));
    });

    it("rounds the header and the footer of a modal", async () => {
      const view = { type: "modal", title: plain("Entry"), blocks: [{ type: "divider" }] };
      const page = await harness.open({ view });
      expect(await corners(page, ".sbk-modal__header")).toEqual(surface("8px 8px 0px 0px"));
      expect(await corners(page, ".sbk-modal__footer")).toEqual(surface("0px 0px 8px 8px"));
    });

    // An app's own style on the dialog shows in all of it. A gradient isn't drawn again in each part.
    it.each([
      ["modal", ".sbk-modal", "footer"],
      ["confirm dialog", ".sbk-confirm", "actions"],
    ])(
      "lets the header and the footer of a %s follow its own style",
      async (name, dialog, footer) => {
        const view = { type: "modal", title: plain("Entry"), blocks: [{ type: "divider" }] };
        const page = await harness.open(name === "modal" ? { view } : asks);
        if (name !== "modal") await page.click(".sbk-button");
        const parts = async (css: string) => {
          const tag = await page.addStyleTag({ content: `${dialog} { ${css} }` });
          const drawn = await page.evaluate(
            (selectors) =>
              selectors.map((selector) => {
                const { backgroundColor, backgroundImage, borderRadius } = getComputedStyle(
                  document.querySelector(selector)!,
                );
                return { backgroundColor, backgroundImage, borderRadius };
              }),
            [`${dialog}__header`, `${dialog}__${footer}`],
          );
          await tag.evaluate((el) => (el as Element).remove());
          return drawn;
        };
        const [top, bottom] = ["24px 24px 0px 0px", "0px 0px 24px 24px"];
        const pink = { backgroundColor: "rgb(255, 224, 240)", backgroundImage: "none" };
        expect(await parts("background: #ffe0f0; border-radius: 24px")).toEqual([
          { ...pink, borderRadius: top! },
          { ...pink, borderRadius: bottom! },
        ]);
        const clear = { backgroundColor: "rgba(0, 0, 0, 0)", backgroundImage: "none" };
        expect(await parts("background: linear-gradient(red, blue); border-radius: 24px")).toEqual([
          { ...clear, borderRadius: top! },
          { ...clear, borderRadius: bottom! },
        ]);
      },
    );

    it.each([
      ["light", "rgba(29, 28, 29, 0.13)"],
      ["dark", "rgba(232, 232, 232, 0.13)"],
    ] as const)("draws the edge around both as Slack does in %s", async (theme, color) => {
      const shadow = `${color} 0px 0px 0px 1px, rgba(0, 0, 0, 0.35) 0px 18px 48px 0px`;
      const confirm = await harness.open({ ...asks, theme });
      await confirm.click(".sbk-button");
      expect((await style(confirm, ".sbk-confirm")).boxShadow).toBe(shadow);
      const view = { type: "modal", title: plain("Entry"), blocks: [{ type: "divider" }] };
      const modal = await harness.open({ view, theme });
      expect((await style(modal, ".sbk-modal")).boxShadow).toBe(shadow);
    });
  });

  // The browser fires a click on the overlay for a press that begins or ends there. Measured in
  // Block Kit Builder on 25 December 2026.
  describe("a press on the overlay of a dialog", () => {
    const OUTSIDE = { x: 4, y: 300 };
    const dialogs = [
      ["confirm dialog", "extra/actions/more-elements", ".sbk-button", ".sbk-confirm"],
      ["full table", "extra/fidelity/table/rows-14-rich", ".sbk-table__open", ".sbk-chart-table"],
      [
        "selection dialog",
        "contexts/multi_static_select/accessory",
        ".sbk-section__accessory .sbk-select__control",
        ".sbk-select-dialog",
      ],
    ] as const;
    it("only closes the list that is open over the selection dialog", async () => {
      const page = await harness.open(await fixture("contexts/multi_static_select/accessory"));
      const count = (selector: string) => page.locator(selector).count();
      await page.click(".sbk-section__accessory .sbk-select__control");
      await page.click(".sbk-select-dialog__input");
      expect(await count("[role=listbox]")).toBe(1);
      await page.mouse.click(OUTSIDE.x, OUTSIDE.y);
      expect([await count("[role=listbox]"), await count(".sbk-select-dialog")]).toEqual([0, 1]);
      await page.mouse.click(OUTSIDE.x, OUTSIDE.y);
      expect(await count(".sbk-select-dialog")).toBe(0);
    });

    it("leaves Escape working in the selection dialog after one that closes its list", async () => {
      const page = await harness.open(await fixture("contexts/multi_static_select/accessory"));
      await page.click(".sbk-section__accessory .sbk-select__control");
      await page.click(".sbk-select-dialog__input");
      await page.mouse.click(OUTSIDE.x, OUTSIDE.y);
      expect(await page.locator("[role=listbox]").count()).toBe(0);
      expect(await page.locator(".sbk-select-dialog").count()).toBe(1);
      await page.keyboard.press("Escape");
      expect(await page.locator(".sbk-select-dialog").count()).toBe(0);
    });

    describe.each(dialogs)("%s", (_name, payload, opener, dialog) => {
      it.each([
        ["begins inside", true, false, 1],
        ["ends inside", false, true, 1],
        ["begins and ends on the overlay", false, false, 0],
      ] as const)("that %s", async (_way, from, to, open) => {
        const page = await harness.open(await fixture(payload));
        await page.locator(opener).first().click();
        await settle(page);
        const box = (await page.locator(dialog).boundingBox())!;
        const inside = { x: box.x + 40, y: box.y + 8 };
        const press = async (a: typeof inside, b: typeof inside) => {
          await page.mouse.move(a.x, a.y);
          await page.mouse.down();
          await page.mouse.move(b.x, b.y, { steps: 3 });
          await page.mouse.up();
        };
        await press(from ? inside : OUTSIDE, to ? inside : OUTSIDE);
        expect(await page.locator(dialog).count()).toBe(open);
        // One that kept it open leaves the next click on the overlay as it is.
        if (open) await press(OUTSIDE, OUTSIDE);
        expect(await page.locator(dialog).count()).toBe(0);
      });

      // The browser would move the focus to the page's body, where the dialog hears no key.
      it.each([
        ["begins there and ends inside", "left", true],
        ["is of the right button", "right", false],
        ["is of the middle button", "middle", false],
      ] as const)("leaves Escape working after one that %s", async (_way, button, inside) => {
        const page = await harness.open(await fixture(payload));
        await page.locator(opener).first().click();
        await settle(page);
        const box = (await page.locator(dialog).boundingBox())!;
        await page.mouse.move(OUTSIDE.x, OUTSIDE.y);
        await page.mouse.down({ button });
        if (inside) await page.mouse.move(box.x + 40, box.y + 8, { steps: 3 });
        await page.mouse.up({ button });
        expect(await page.locator(dialog).count()).toBe(1);
        await page.keyboard.press("Escape");
        expect(await page.locator(dialog).count()).toBe(0);
      });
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
    // Captured in Block Kit Builder (`extra/actions/more-elements@confirm`): a 520 x 210 dialog
    // with a 76px header whose 36px close button reaches 8px into the padding, one body line in the
    // 50px a text gets at least, and an 84px footer.
    it("lays the confirm dialog out at Slack's 520 x 210, with a 36px close button", async () => {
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
        dialog: [520, 210],
        header: [0, 0, 520, 76],
        close: [464, 20, 36, 36],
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
      expect((await css(page, ".sbk-confirm__header")).padding).toBe("20px 28px");
      expect((await css(page, ".sbk-confirm__title")).font).toBe("900 22px/27.5px");
      // Measured in Block Kit Builder (`extra/actions/more-elements@confirm`).
      expect((await css(page, ".sbk-confirm__close")).size).toBe("36 x 36");
      const body = await css(page, ".sbk-confirm__text");
      // On Slack's 22.5px line since December 2026 (22px before): `@confirm` references captured on
      // 13 December measure 22.5px.
      expect({ padding: body.padding, font: body.font }).toEqual({
        padding: "0px 28px",
        font: "400 15px/22.5px",
      });
      expect((await css(page, ".sbk-confirm__actions")).padding).toBe("24px 28px");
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

    // `extra/confirm/longest@confirm`: a dialog whose title ends 8px before the close button.
    it("keeps a long title on one line, cut off with an ellipsis", async () => {
      const long = structuredClone(withConfirm);
      const button = (long.blocks![0] as { elements: { confirm: { title: unknown } }[] })
        .elements[0]!;
      button.confirm.title = plain(
        "Do you really want to delete this message for all of us? ".repeat(2),
      );
      const page = await harness.open(long);
      await page.click(".sbk-button");
      await page.waitForSelector(".sbk-confirm");
      await settle(page);
      const title = await page.locator(".sbk-confirm__title").evaluate((el) => ({
        width: el.getBoundingClientRect().width,
        height: el.getBoundingClientRect().height,
        cutOff: el.scrollWidth > el.clientWidth,
        ellipsis: getComputedStyle(el).textOverflow,
      }));
      expect(title).toEqual({ width: 428, height: 27.5, cutOff: true, ellipsis: "ellipsis" });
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

    // The page has no `box-sizing` of its own, unlike the playground the references are compared in.
    it("is 200px wide with a long text, like Slack's, in an app without a reset", async () => {
      const page = await harness.open(await fixture("extra/fidelity/image/long-alt"));
      await page.hover(".sbk-image__img");
      const tip = page.getByRole("tooltip");
      await tip.waitFor();
      expect((await tip.boundingBox())!.width).toBe(200);
    });

    it("keeps the arrow in the middle over an image half out of the window", async () => {
      const page = await harness.open(await fixture("extra/fidelity/image/long-alt"));
      await page
        .locator(".sbk-image__img")
        .first()
        .evaluate((img: HTMLElement) => {
          img.style.cssText += ";position:fixed;left:-340px;top:300px;width:360px;height:200px";
        });
      await page.mouse.move(10, 400);
      await page.waitForSelector(".sbk-tooltip");
      const { fromCenter } = await arrowOf(page);
      const left = await page.$eval(".sbk-tooltip", (tip) => tip.getBoundingClientRect().left);
      expect({ fromCenter, left }).toEqual({ fromCenter: 0, left: 4 });
    });

    // Not recorded: Slack's highest is 130px (extra/fidelity/image/long-alt). An alt text can have 2,000
    // characters, which are higher than this window.
    it("starts a text that fits neither above nor below in the window, without an arrow", async () => {
      const image = {
        type: "image",
        image_url: "https://cdn.block-kit.dev/samples/cat.da842b96.jpg",
        alt_text: "A cat looking up at a bird. ".repeat(70),
      };
      const page = await harness.open({ blocks: [image] });
      await page.hover(".sbk-image__img");
      const tip = page.getByRole("tooltip");
      await tip.waitFor();
      expect((await tip.boundingBox())!.y).toBe(4);
      expect(await tip.locator(".sbk-tooltip__arrow").count()).toBe(0);
    });

    // Safari sends a tap the events of a mouse too, and no leave until a tap elsewhere.
    it("stays away when an image is tapped", async () => {
      const page = await harness.open(await fixture("extra/fidelity/image/alt-tooltip"), {
        touch: true,
      });
      await page.locator(".sbk-image__img").first().tap();
      await page.waitForTimeout(600);
      expect(await page.getByRole("tooltip").count()).toBe(0);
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

  // extra/home/dashboard and extra/modal/alert, and their @dark
  it.each([
    ["light", "rgba(94, 93, 96, 0.13)", "rgb(221, 221, 221)"],
    ["dark", "rgba(121, 124, 129, 0.3)", "rgb(53, 55, 59)"],
  ] as const)(
    "draws the lines of a Home tab and a modal as Slack does in %s",
    async (theme, home, footer) => {
      const line = async (view: Mount["view"], selector: string, side: "top" | "bottom") => {
        const page = await harness.open({ theme, view });
        const color = await page
          .locator(selector)
          .evaluate(
            (el, name) => getComputedStyle(el).getPropertyValue(name),
            `border-${side}-color`,
          );
        return color.replace(/0\.30\d+/, "0.3");
      };
      const blocks = [{ type: "divider" }];
      expect(await line({ type: "home", blocks }, ".sbk-home__menu", "bottom")).toBe(home);
      expect(
        await line({ type: "modal", title: plain("Entry"), blocks }, ".sbk-modal__footer", "top"),
      ).toBe(footer);
    },
  );
});
