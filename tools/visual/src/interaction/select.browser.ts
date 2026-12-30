// Interaction tests, run in every engine: see helpers.ts.
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Page } from "playwright";
import { type Mount, settle, tabTo } from "./harness";
import {
  becomes,
  BLUE,
  CONTENT_SEC,
  fixture,
  inEachEngine,
  option,
  plain,
  style,
  TEXT,
} from "./helpers";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

const SURFACE_SEC = "rgb(248, 248, 248)"; // #f8f8f8

inEachEngine((engine, harness) => {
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

    // catalog/actions/selects-with-initial-options and its @dark reference.
    // A browser paints a line under 1px much lighter, which only shows on a screen with one device
    // pixel per CSS pixel. Slack's 13px arrow is as dark there as on a screen with two
    // (`extra/fidelity/static-select/no-search`: 6.7 and 6.4 pixels full of ink).
    it("paints the arrow of a select without search as dark on every screen", async () => {
      const ink = async (scale: number) => {
        const element = {
          type: "static_select",
          action_id: "s",
          placeholder: plain("Pick a stage"),
          options: [option("Won")],
          show_search_input: false,
        };
        const page = await harness.open(
          { blocks: [{ type: "actions", elements: [element] }] },
          { scale },
        );
        const { PNG } = await import("pngjs");
        const arrow = page.locator(".sbk-select--button .sbk-select__chevron");
        const { data } = PNG.sync.read(await arrow.screenshot());
        let dark = 0;
        for (let i = 0; i < data.length; i += 4) dark += 1 - data[i]! / 255;
        return dark / scale ** 2;
      };
      const [one, two] = [await ink(1), await ink(2)];
      expect(one).toBeGreaterThan(6);
      expect(one).toBeLessThan(7.5);
      expect(two).toBeGreaterThan(6);
      expect(two).toBeLessThan(7.5);
    });

    it("draws a chosen channel's # in the body text's color", async () => {
      const colors = [];
      for (const theme of ["light", "dark"] as const) {
        const page = await harness.open({
          theme,
          blocks: [
            {
              type: "actions",
              elements: [
                { type: "channels_select", action_id: "c", initial_channel: "C0123456789" },
              ],
            },
          ],
        });
        colors.push(
          await page
            .locator(".sbk-select__content svg")
            .first()
            .evaluate((svg) => getComputedStyle(svg).color),
        );
      }
      expect(colors).toEqual(["rgb(29, 28, 29)", "rgb(209, 210, 211)"]);
    });
  });

  describe("multi-select section accessory", () => {
    // Slack's `c-button--outline` (catalog/section/multi-conversations-select@dark and
    // @hover-field-1, +dark).
    for (const [theme, border, rest, hovered] of [
      ["light", "rgba(94, 93, 96, 0.45)", "rgb(255, 255, 255)", SURFACE_SEC],
      ["dark", "rgba(121, 124, 129, 0.5)", "rgb(26, 29, 33)", "rgb(26, 29, 33)"],
    ] as const) {
      const lifted = "rgba(0, 0, 0, 0.098) 0px 1px 3px 0px, rgba(0, 0, 0, 0.098) 0px 1px 2px -1px";
      const button = ".sbk-section__accessory .sbk-select__control";
      const open = (disabled: boolean) =>
        harness.open({
          theme,
          blocks: [
            {
              type: "section",
              text: plain("Pick"),
              accessory: {
                type: "multi_static_select",
                action_id: "m",
                placeholder: plain("Pick options"),
                options: [option("Alpha")],
                ...(disabled && { disabled }),
              },
            },
          ],
        });
      const drawn = (page: Page) =>
        page.$eval(button, (el) => {
          const s = getComputedStyle(el);
          return [s.borderTopColor, s.backgroundColor, s.boxShadow];
        });

      it(`draws its border and hover as Slack's button in ${theme}`, async () => {
        const page = await open(false);
        expect(await drawn(page)).toEqual([border, rest, "none"]);
        await page.hover(button);
        await settle(page);
        expect(await drawn(page)).toEqual([border, hovered, lifted]);
        await page.mouse.down();
        await settle(page);
        expect((await drawn(page))[2]).toBe("none");
      });

      it(`keeps its focus ring while hovered in ${theme}`, async () => {
        const page = await open(false);
        await tabTo(page, button);
        await settle(page);
        const focused = await drawn(page);
        await page.hover(button);
        await settle(page);
        expect((await drawn(page))[2]).toBe(focused[2]);
      });

      it(`doesn't change when hovered while disabled in ${theme}`, async () => {
        const page = await open(true);
        const before = await drawn(page);
        await page.hover(button, { force: true });
        await settle(page);
        expect(await drawn(page)).toEqual(before);
      });
    }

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

    it("keeps the keyboard in the dialog once it has removed a chip", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "section",
            text: { type: "mrkdwn", text: "Pick some" },
            accessory: {
              type: "multi_static_select",
              action_id: "m",
              options: [option("Alpha"), option("Bravo")],
              initial_options: [option("Alpha")],
            },
          },
        ],
      });
      await page.click(".sbk-select__control");
      await page.getByRole("button", { name: "Remove Alpha" }).focus();
      await page.keyboard.press("Enter");
      await page.getByRole("button", { name: "Remove Alpha" }).waitFor({ state: "detached" });
      expect(
        await page.evaluate(() => document.activeElement?.closest('[role="dialog"]') !== null),
      ).toBe(true);
      expect(await page.locator('[role="option"]').count()).toBe(0);
      await page.keyboard.press("Escape");
      expect(await page.locator('[role="dialog"]').count()).toBe(0);
    });

    // contexts/multi_static_select/accessory@dialog-remove.
    it("only closes the dialog's open list on a click on a chip's x, and removes the chip on the next", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "section",
            text: plain("Pick"),
            accessory: {
              type: "multi_static_select",
              placeholder: plain("Select items"),
              options: [option("Alpha"), option("Bravo"), option("Charlie")],
              initial_options: [option("Alpha"), option("Bravo")],
            },
          },
        ],
      });
      await page.click(".sbk-section__accessory .sbk-select__control");
      const field = page.locator(".sbk-select-dialog__input");
      const state = async () => ({
        chips: await page.locator(".sbk-select-dialog__field .sbk-select__chip").allInnerTexts(),
        lists: await page.locator('[role="listbox"]').count(),
        focused: await field.evaluate((el) => el === document.activeElement),
      });
      await field.click();
      expect(await state()).toEqual({ chips: ["Alpha", "Bravo"], lists: 1, focused: true });

      const remove = page.getByRole("button", { name: "Remove Alpha" });
      await remove.click();
      await page.locator('[role="listbox"]').waitFor({ state: "detached" });
      expect(await state()).toEqual({ chips: ["Alpha", "Bravo"], lists: 0, focused: true });
      await remove.click();
      await remove.waitFor({ state: "detached" });
      expect(await state()).toEqual({ chips: ["Bravo"], lists: 0, focused: true });
    });

    // The click leaves the focus in the field, so no blur drops the mark.
    it.each([
      ["another chip", "Alpha", ["Bravo", "Charlie"]],
      ["the marked chip", "Charlie", ["Alpha", "Bravo"]],
    ])("leaves no chip marked after a click on the x of %s", async (_, name, left) => {
      const page = await harness.open({
        blocks: [
          {
            type: "section",
            text: plain("Pick"),
            accessory: {
              type: "multi_static_select",
              placeholder: plain("Select items"),
              options: [option("Alpha"), option("Bravo"), option("Charlie")],
              initial_options: [option("Alpha"), option("Bravo"), option("Charlie")],
            },
          },
        ],
      });
      await page.click(".sbk-section__accessory .sbk-select__control");
      const marked = page.locator(".sbk-select__chip--marked");
      const chips = page.locator(".sbk-select-dialog__field .sbk-select__chip");
      await page.locator(".sbk-select-dialog__input").click();
      await page.keyboard.press("Backspace");
      expect(await marked.allInnerTexts()).toEqual(["Charlie"]);
      const remove = page.getByRole("button", { name: `Remove ${name}` });
      await remove.click();
      await remove.waitFor({ state: "detached" });
      expect(await chips.allInnerTexts()).toEqual(left);
      expect(await marked.count()).toBe(0);

      // Picked again, it comes back without a mark.
      await page.keyboard.press("ArrowDown");
      await page.getByRole("option", { name }).click();
      await remove.waitFor();
      expect(await marked.count()).toBe(0);
    });

    // Captured in Block Kit Builder (`contexts/multi_static_select/accessory@open-hover-option-1`):
    // a click on the dialog's field opens its list on a grey first row with the Enter key 24px from
    // the row's right. A click pick drops it, and it is back once the pointer leaves the list
    // (`accessory@open-pick-option-1`).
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
      expect(await page.locator(typed).count()).toBe(0);
      await page.mouse.move(2, 2);
      expect(await page.locator(typed).textContent()).toBe("AlphaEnter");
    });

    // Recorded for an input block's list (`extra/fidelity/multi-static-select/far-picked@leave`).
    it("stays scrolled when the pointer leaves the list, until an arrow key goes to the first row", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "input",
            label: plain("Pick some"),
            element: {
              type: "multi_static_select",
              action_id: "m",
              options: Array.from({ length: 40 }, (_, i) => option(`Option ${i + 1}`)),
            },
          },
        ],
      });
      await page.click('[role="combobox"]');
      const list = page.locator(".sbk-select__menu");
      const scrolled = () => list.evaluate((el) => el.scrollTop);
      await list.locator('[role="option"]').nth(2).hover();
      await list.evaluate((el) => void (el.scrollTop = 200));
      await page.mouse.move(2, 2);
      expect(await list.locator("[data-typed]").textContent()).toBe("Option 1Enter");
      expect(await scrolled()).toBe(200);
      await page.keyboard.press("ArrowDown");
      expect(await list.locator("[data-active]:not([data-typed])").textContent()).toBe("Option 1");
      expect(await scrolled()).toBeLessThan(20);
    });

    // contexts/multi_users_select/accessory@dialog-found-user: the dialog lists a person as an input
    // block's list does (a 20px photo, the name in bold, their presence and full name), and the
    // match of what's typed is gray with an Enter key.
    it("draws the person you search for in the dialog as Slack does", async () => {
      const page = await harness.open({
        directory: [
          {
            type: "user",
            id: "U01",
            name: "User One",
            realName: "User One",
            presence: "active",
            avatarUrl:
              "data:image/gif;base64,R0lGODlhAQABAIAAAMLCwgAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==",
          },
        ],
        blocks: [
          {
            type: "section",
            text: plain("Pick"),
            accessory: { type: "multi_users_select", placeholder: plain("Select users") },
          },
        ],
      });
      await page.click(".sbk-section__accessory .sbk-select__control");
      await page.click(".sbk-select-dialog__input");
      await page.keyboard.type("user");
      await settle(page);
      const row = await page.locator('.sbk-select__menu [role="option"]').evaluate((el) => {
        const box = el.getBoundingClientRect();
        const at = (selector: string) =>
          el.querySelector(selector)!.getBoundingClientRect().left - box.left;
        const name = el.querySelector("strong")!;
        return {
          text: (el as HTMLElement).innerText.replace(/\s+/g, " ").trim(),
          height: box.height,
          background: getComputedStyle(el).backgroundColor,
          photo: [at("img"), el.querySelector("img")!.getBoundingClientRect().width],
          name: at("strong"),
          color: getComputedStyle(name).color,
          weight: getComputedStyle(name).fontWeight,
        };
      });
      expect(row).toEqual({
        text: "User One User One Enter",
        height: 28,
        background: "rgba(29, 28, 29, 0.06)",
        photo: [24, 20],
        name: 52,
        color: "rgb(29, 28, 29)",
        weight: "700",
      });
    });

    // contexts/multi_users_select/accessory@dialog-find-user-tab: Tab picks the match of what's
    // typed, closes the list and stays in the field. Typing there opens the list again, and Tab
    // picks again.
    it("picks the match of what's typed on Tab, also after a pick closed the list", async () => {
      const page = await harness.open({
        directory: [
          { type: "user", id: "U01", name: "ada", realName: "Ada Lovelace" },
          { type: "user", id: "U02", name: "grace", realName: "Grace Hopper" },
        ],
        blocks: [
          {
            type: "section",
            text: plain("Pick"),
            accessory: { type: "multi_users_select", placeholder: plain("Select users") },
          },
        ],
      });
      await page.click(".sbk-section__accessory .sbk-select__control");
      await page.click(".sbk-select-dialog__input");
      const chips = () =>
        page.locator(".sbk-select-dialog__field .sbk-select__chip").allInnerTexts();
      for (const [typed, picked] of [
        ["ada", ["ada"]],
        ["g", ["ada", "grace"]],
      ] as const) {
        await page.keyboard.type(typed);
        await page.keyboard.press("Tab");
        expect((await chips()).map((chip) => chip.trim())).toEqual([...picked]);
        expect(await page.locator(".sbk-select__menu").count()).toBe(0);
        expect(
          await page
            .locator(".sbk-select-dialog__input")
            .evaluate((el) => el === document.activeElement),
        ).toBe(true);
      }
    });

    // contexts/multi_users_select/accessory@dialog-pick-user: Enter picks the match and closes the
    // list, and Tab then goes to Cancel with the pick still there. Tab on someone already picked
    // leaves them picked too.
    it("keeps a pick when Tab follows it", async () => {
      const page = await harness.open({
        directory: [{ type: "user", id: "U01", name: "ada", realName: "Ada Lovelace" }],
        blocks: [
          {
            type: "section",
            text: plain("Pick"),
            accessory: { type: "multi_users_select", placeholder: plain("Select users") },
          },
        ],
      });
      await page.click(".sbk-section__accessory .sbk-select__control");
      const field = page.locator(".sbk-select-dialog__input");
      const after = async () => ({
        chips: await page.locator(".sbk-select-dialog__field .sbk-select__chip").count(),
        lists: await page.locator(".sbk-select__menu").count(),
        focus: await page.evaluate(
          () => document.activeElement?.textContent || document.activeElement?.tagName,
        ),
      });
      await field.click();
      await page.keyboard.type("ada");
      await page.keyboard.press("Enter");
      expect(await after()).toEqual({ chips: 1, lists: 0, focus: "INPUT" });
      await page.keyboard.press("Tab");
      expect(await after()).toEqual({ chips: 1, lists: 0, focus: "Cancel" });
      await field.click();
      await page.keyboard.type("ada");
      await page.keyboard.press("Tab");
      expect(await after()).toEqual({ chips: 1, lists: 0, focus: "Cancel" });
    });

    // No recording shows Slack taking what's typed as an ID: Enter and Tab pick a listed match. So
    // text that has a match, or that isn't an ID, stays a search, however the highlight went away.
    for (const [type, id, name] of [
      ["users", "U01", "grace"],
      ["conversations", "C01", "growth"],
      ["channels", "C01", "growth"],
    ] as const) {
      const mount = (element: object, accessory: boolean): Mount => ({
        directory: [{ type: type === "users" ? "user" : "channel", id, name }],
        blocks: [
          accessory
            ? { type: "section", text: plain("Pick"), accessory: element }
            : { type: "actions", elements: [element] },
        ],
      });
      const element = { type: `multi_${type}_select`, action_id: "m", placeholder: plain("Pick") };
      const names = async (page: Page, chip: string) =>
        (await page.locator(chip).allInnerTexts()).map((text) => text.trim());

      it(`adds only a typed ID, not a search, to a ${type} dialog`, async () => {
        const page = await harness.open(mount(element, true));
        const chips = () => names(page, ".sbk-select-dialog__field .sbk-select__chip");
        await page.click(".sbk-section__accessory .sbk-select__control");
        await page.click(".sbk-select-dialog__input");
        await page.keyboard.type("gr");
        for (const key of ["ArrowDown", "ArrowDown", "Enter"]) await page.keyboard.press(key);
        expect(await chips()).toEqual([]);
        await page.click(".sbk-select__option");
        await page.keyboard.press("Enter");
        expect(await chips()).toEqual([name]);
        await page.keyboard.type("x");
        await page.keyboard.press("Enter");
        expect(await chips()).toEqual([name]);
        await page.locator(".sbk-select-dialog__input").fill("U0123456789");
        await page.keyboard.press("Enter");
        expect(await chips()).toHaveLength(2);
        await page.getByRole("button", { name: "Confirm" }).click();
        expect(await page.locator(".sbk-section__accessory .sbk-select__control").innerText()).toBe(
          "2 selected",
        );
      });

      it(`adds only a typed ID, not a search, to a ${type} field`, async () => {
        const page = await harness.open(mount(element, false));
        const chips = () => names(page, ".sbk-select__chip");
        const field = page.getByRole("combobox");
        await field.click();
        await page.keyboard.type("gr");
        for (const key of ["ArrowDown", "ArrowDown", "Enter"]) await page.keyboard.press(key);
        expect(await chips()).toEqual([]);
        await page.click(".sbk-select__option");
        await page.keyboard.press("Enter");
        expect(await chips()).toEqual([name]);
        await field.fill("grx");
        await page.keyboard.press("Enter");
        expect(await chips()).toEqual([name]);
        await field.fill("U0123456789");
        await page.keyboard.press("Enter");
        expect(await chips()).toHaveLength(2);
      });
    }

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

    // catalog/section/multi-static-select@dialog and its @dark reference.
    for (const [theme, ring, background] of [
      ["light", "rgba(29, 28, 29, 0.13)", "rgb(255, 255, 255)"],
      ["dark", "rgba(232, 232, 232, 0.13)", "rgb(26, 29, 33)"],
    ] as const) {
      it(`draws the dialog's edge and corners as Slack does in ${theme}`, async () => {
        const page = await harness.open({
          ...(await fixture("catalog/section/multi-static-select")),
          theme,
        });
        await page.click(".sbk-section__accessory .sbk-select__control");
        await settle(page);
        const { boxShadow } = await style(page, ".sbk-select-dialog");
        expect(boxShadow).toBe(`${ring} 0px 0px 0px 1px, rgba(0, 0, 0, 0.35) 0px 18px 48px 0px`);
        const parts = () =>
          page
            .locator(".sbk-select-dialog__header, .sbk-select-dialog__footer")
            .evaluateAll((all) =>
              all.map((el) => {
                const s = getComputedStyle(el);
                return [s.backgroundColor, s.backgroundImage, s.borderRadius];
              }),
            );
        expect(await parts()).toEqual([
          [background, "none", "8px 8px 0px 0px"],
          [background, "none", "0px 0px 8px 8px"],
        ]);

        // An app's own style on the dialog shows in all of it, and a gradient is drawn once.
        const own = (css: string) => page.addStyleTag({ content: `.sbk-select-dialog { ${css} }` });
        await own("background: #ffe0f0; border-radius: 24px");
        expect(await parts()).toEqual([
          ["rgb(255, 224, 240)", "none", "24px 24px 0px 0px"],
          ["rgb(255, 224, 240)", "none", "0px 0px 24px 24px"],
        ]);
        await own("background: linear-gradient(red, blue)");
        expect(await parts()).toEqual([
          ["rgba(0, 0, 0, 0)", "none", "24px 24px 0px 0px"],
          ["rgba(0, 0, 0, 0)", "none", "0px 0px 24px 24px"],
        ]);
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

    // extra/actions/multi-confirm@side-asks.
    describe("asking its confirm", () => {
      const QUESTION = ".sbk-select-dialog__question";
      const FRAME = ".sbk-select-dialog__question-frame";
      type Size = { width: number; height: number };
      const openDialog = async (
        reducedMotion: boolean,
        {
          long = false,
          text,
          ...options
        }: { long?: boolean; text?: object; viewport?: Size; touch?: boolean } = {},
      ) => {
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
                  initial_options: [option("Alpha")],
                  confirm: {
                    title: plain(
                      long ? "Change the stage of this? ".repeat(4).trim() : "Change it?",
                    ),
                    text:
                      text ??
                      plain(long ? "People see this. ".repeat(18).trim() : "People will see this."),
                    confirm: plain("Yes, change it"),
                    deny: plain("Keep it"),
                  },
                },
              },
            ],
          },
          { reducedMotion, ...options },
        );
        await page.click(".sbk-section__accessory .sbk-select__control");
        await settle(page);
        return page;
      };
      const CONFIRM = ".sbk-select-dialog__footer .sbk-modal__button--primary";
      const isAsking = (page: Page) => page.locator(QUESTION).count();

      it("slides the question up from below its frame", async () => {
        const page = await openDialog(false);
        const start = await page.evaluate(
          async ([confirm, question, frame]) => {
            document.querySelector<HTMLElement>(confirm!)!.click();
            await new Promise((done) => setTimeout(done));
            const box = document.querySelector(question!)!;
            for (const a of box.getAnimations()) {
              a.pause();
              a.currentTime = 0;
            }
            const clip = document.querySelector(frame!)!;
            return {
              below: Math.round(
                box.getBoundingClientRect().top - clip.getBoundingClientRect().bottom,
              ),
              scrolled: clip.scrollTop,
              focused: document.activeElement?.textContent,
            };
          },
          [CONFIRM, QUESTION, FRAME],
        );
        expect(start).toEqual({ below: 0, scrolled: 0, focused: "Keep it" });
      });

      for (const reducedMotion of [false, true]) {
        const motion = reducedMotion ? "with reduced motion" : "with the slide";
        it(`isn't answered by the second click of a double click on Confirm, ${motion}`, async () => {
          const page = await openDialog(reducedMotion);
          // On the part of Confirm that "Yes, change it" covers.
          const box = (await page.locator(CONFIRM).boundingBox())!;
          const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
          await page.mouse.dblclick(...at, { delay: 30 });
          await settle(page);
          expect(await isAsking(page)).toBe(1);
          // Read and pressed, it is answered.
          await page.waitForTimeout(300);
          await page.mouse.click(...at);
          await settle(page);
          expect(await page.locator(".sbk-select-dialog").count()).toBe(0);
        });
      }

      it("keeps the picks after a double click on the deny button, which lies over Cancel", async () => {
        const page = await openDialog(true);
        await page.click(CONFIRM);
        await page.waitForTimeout(400);
        const box = (await page.locator(`${QUESTION} .sbk-confirm__button--deny`).boundingBox())!;
        await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2, { delay: 30 });
        await settle(page);
        expect(await isAsking(page)).toBe(0);
        expect(await page.locator(".sbk-select-dialog .sbk-select__chip").count()).toBe(1);
        // A later press counts.
        await page.waitForTimeout(400);
        await page.click(".sbk-select-dialog__footer .sbk-modal__button--secondary");
        expect(await page.locator(".sbk-select-dialog").count()).toBe(0);
      });

      it("takes a tap after its first moments, also as one of a series on the same spot", async () => {
        const page = await openDialog(true, { touch: true });
        const box = (await page.locator(CONFIRM).boundingBox())!;
        const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
        await page.touchscreen.tap(...at);
        await becomes(() => isAsking(page), 1);
        await page.waitForTimeout(320);
        await page.touchscreen.tap(...at);
        await becomes(() => page.locator(".sbk-select-dialog").count(), 0);
      });

      // extra/actions/multi-confirm-long@side-asks: above its dialog, without a limit. The small
      // window is ours: nothing recorded shows one.
      for (const [name, viewport, fits] of [
        ["stands above its dialog where it fits the window", { width: 800, height: 700 }, true],
        ["scrolls its text in a window it doesn't fit", { width: 320, height: 340 }, false],
      ] as const) {
        it(name, async () => {
          const page = await openDialog(true, { long: true, viewport });
          await page.click(CONFIRM);
          await settle(page);
          const seen = await page.evaluate((question) => {
            const rect = (s: string) => document.querySelector(s)!.getBoundingClientRect();
            const text = document.querySelector<HTMLElement>(`${question}-text`)!;
            return {
              above: rect(question).top < rect(".sbk-select-dialog").top,
              inside:
                rect(`${question}-title`).top >= 0 &&
                rect(`${question} .sbk-confirm__actions`).bottom <= innerHeight,
              titleWhole: rect(`${question}-title`).bottom <= rect(`${question}-text`).top,
              textShows: text.clientHeight > 20,
              scrolls: text.scrollHeight > text.clientHeight,
            };
          }, QUESTION);
          expect(seen).toEqual({
            above: true,
            inside: true,
            titleWhole: true,
            textShows: true,
            scrolls: !fits,
          });
          if (fits) return;
          // By keyboard: Shift+Tab goes from the deny button to the text.
          await page.keyboard.press("Shift+Tab");
          await page.keyboard.press("End");
          await becomes(
            () => page.locator(`${QUESTION}-text`).evaluate((el) => el.scrollTop > 0),
            true,
          );
        });
      }

      it("lets the keyboard reach its text while the window is too small for it", async () => {
        const page = await openDialog(true, { long: true, viewport: { width: 800, height: 700 } });
        await page.click(CONFIRM);
        await settle(page);
        const stop = () => page.locator(`${QUESTION}-text`).getAttribute("tabindex");
        expect(await stop()).toBe("-1");
        await page.setViewportSize({ width: 320, height: 340 });
        await becomes(stop, "0");
        await page.setViewportSize({ width: 800, height: 700 });
        await becomes(stop, "-1");
      });

      it("keeps the focus on its text when the window grows, so that Escape still closes", async () => {
        const page = await openDialog(true, { long: true, viewport: { width: 320, height: 340 } });
        await page.click(CONFIRM);
        await settle(page);
        const text = page.locator(`${QUESTION}-text`);
        const scrolls = () => text.evaluate((el) => el.scrollHeight > el.clientHeight);
        const focused = () => text.evaluate((el) => el === document.activeElement);
        await page.keyboard.press("Shift+Tab");
        expect([await scrolls(), await focused()]).toEqual([true, true]);
        await page.setViewportSize({ width: 800, height: 700 });
        await becomes(scrolls, false);
        await settle(page);
        expect(await focused()).toBe(true);
        await page.keyboard.press("Escape");
        await becomes(() => page.locator(".sbk-select-dialog").count(), 0);
      });

      it("is answered a second after it appears by a click of a series that began before", async () => {
        const page = await openDialog(true);
        await page.click(CONFIRM);
        await becomes(() => isAsking(page), 1);
        await page.waitForTimeout(1050);
        const yes = (await page.getByRole("button", { name: "Yes, change it" }).boundingBox())!;
        await page.mouse.move(yes.x + yes.width / 2, yes.y + yes.height / 2);
        // The second click of one series, as someone's long double-click time makes it.
        await page.mouse.down({ clickCount: 2 });
        await page.mouse.up({ clickCount: 2 });
        await becomes(() => page.locator(".sbk-select-dialog").count(), 0);
      });

      // The scrolling text clips what stands outside its box.
      it("leaves room for the focus ring of a link at the edge of its text", async () => {
        const page = await openDialog(true, {
          text: { type: "mrkdwn", text: "<https://example.com|Read this> first." },
        });
        await page.click(CONFIRM);
        await settle(page);
        const room = await page.evaluate((question) => {
          const text = document.querySelector(`${question}-text`)!.getBoundingClientRect();
          const link = document.querySelector(`${question}-text a`)!.getBoundingClientRect();
          return Math.min(link.left - text.left, link.top - text.top, text.bottom - link.bottom);
        }, QUESTION);
        // --sbk-focus-shadow reaches 5px out.
        expect(room).toBeGreaterThanOrEqual(5);
      });

      it("counts both clicks of a double click that begins after it went", async () => {
        const page = await openDialog(true);
        await page.click(CONFIRM);
        await page.waitForTimeout(400);
        await page.click(`${QUESTION} .sbk-confirm__button--deny`);
        await page.waitForTimeout(400);
        const clicks = await page.evaluate((title) => {
          const seen: number[] = [];
          document.querySelector(title)!.addEventListener("click", (e) => {
            seen.push((e as MouseEvent).detail);
          });
          Object.assign(window, { seen });
          return seen.length;
        }, ".sbk-select-dialog__footer");
        expect(clicks).toBe(0);
        // Beside the buttons, so that nothing closes.
        const footer = (await page.locator(".sbk-select-dialog__footer").boundingBox())!;
        await page.mouse.dblclick(footer.x + 6, footer.y + footer.height / 2);
        expect(await page.evaluate(() => (window as unknown as { seen: number[] }).seen)).toEqual([
          1, 2,
        ]);
      });

      it("isn't answered by a click in its first moments that counts as a new one", async () => {
        const page = await openDialog(true);
        const box = (await page.locator(CONFIRM).boundingBox())!;
        const at = [box.x + box.width / 2, box.y + box.height / 2] as const;
        await page.mouse.click(...at);
        await page.mouse.click(...at);
        await settle(page);
        expect(await isAsking(page)).toBe(1);
      });
    });
  });

  // extra/modal/plain-line-breaks@open, extra/fidelity/static-select/mixed@open: Slack's label has
  // `white-space: nowrap`, `overflow: hidden` and `text-overflow: ellipsis`.
  describe("option group labels", () => {
    const label = async (text: string) => {
      const page = await harness.open({
        blocks: [
          {
            type: "actions",
            elements: [
              {
                type: "static_select",
                action_id: "s",
                option_groups: [{ label: plain(text), options: [option("Alpha")] }],
              },
            ],
          },
        ],
      });
      await page.click(".sbk-select__control");
      return page.$eval(".sbk-select__group-label", (row) => {
        const text = row.firstElementChild as HTMLElement;
        return {
          row: row.getBoundingClientRect().height,
          text: text.getBoundingClientRect().height,
          cutOff: text.scrollWidth > text.clientWidth,
          ellipsis: getComputedStyle(text).textOverflow,
        };
      });
    };

    // extra/actions/longest-options@open
    it("keeps a long label on one line, cut off without an ellipsis", async () => {
      expect(
        await label("Projects that the design and research teams share with everyone else"),
      ).toEqual({ row: 28, text: 22.5, cutOff: true, ellipsis: "clip" });
    });

    it("draws both lines of a label with a line break", async () => {
      expect(await label("One\nTwo")).toEqual({
        row: 28,
        text: 45,
        cutOff: false,
        ellipsis: "clip",
      });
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

    // The list is 322px wide with 8px kept free on both sides, so it needs a window of 338px. 305px is
    // a 320px window with a scrollbar.
    for (const [width, list] of [
      [338, 322],
      [320, 304],
      [305, 289],
    ] as const) {
      it(`keeps the list and its options in a window ${width}px wide`, async () => {
        const page = await harness.open(select, { viewport: { width, height: 568 } });
        await page.click(".sbk-select__control");
        await settle(page);
        const boxes = await Promise.all(
          [".sbk-select__menu", ".sbk-select__option"].map((s) =>
            page.locator(s).first().boundingBox(),
          ),
        );
        expect(boxes.map((box) => [box!.x, box!.width])).toEqual([
          [8, list],
          [8, list],
        ]);
      });
    }

    // Measured in Block Kit Builder: Slack's menus cover the field's bottom 4px.
    // Slack counts 30px for each row it hasn't drawn yet, so its list is a little taller inside until
    // you scroll: 628px of rows in extra/fidelity/option-group/many-items@open and 562px in
    // extra/fidelity/static-select/many-items@open, whose list-end stops at 320.
    for (const [name, fixtureName, height, rows] of [
      ["three groups", "extra/fidelity/option-group/many-items", 652, 620],
      ["twenty options", "extra/fidelity/static-select/many-items", 586, 560],
    ] as const) {
      it(`opens a list of ${name} ${height}px tall inside, and ends it at the last row`, async () => {
        const page = await harness.open(await fixture(fixtureName));
        await page.locator(".sbk-select__control").first().click();
        const list = page.locator(".sbk-select__menu");
        await becomes(() => list.evaluate((el) => el.scrollHeight), height);
        await list.evaluate((el) => el.scrollTo(0, el.scrollHeight));
        await becomes(
          () => list.evaluate((el) => [el.scrollHeight, el.scrollTop]),
          [rows + 24, rows + 24 - 264],
        );
      });
    }

    // The room for rows not drawn yet is measured from the rows, so other rows need another
    // measurement, also when there are as many options as before.
    it("ends the list at its last row when a search gives as many options in fewer groups", async () => {
      const labels = (word: string) => Array.from({ length: 30 }, (_, i) => `${word} ${i + 1}`);
      const element = {
        type: "static_select",
        action_id: "s",
        placeholder: plain("Pick"),
        option_groups: [
          ...labels("Red").map((text) => ({ label: plain(`${text}s`), options: [option(text)] })),
          { label: plain("Blues"), options: labels("Blue").map(option) },
        ],
      };
      const page = await harness.open({ blocks: [{ type: "actions", elements: [element] }] });
      const field = page.locator(".sbk-select__control input");
      await field.click();
      const list = page.locator(".sbk-select__menu");
      const options = () => list.locator(".sbk-select__option-label").allTextContents();
      await field.fill("Red");
      await becomes(options, labels("Red"));
      await field.fill("Blue");
      await becomes(options, labels("Blue"));
      await list.evaluate((el) => el.scrollTo(0, el.scrollHeight));
      // The label, 30 options and the padding.
      await becomes(
        () => list.evaluate((el) => [el.scrollHeight, el.scrollTop]),
        [31 * 28 + 24, 31 * 28 + 24 - 264],
      );
    });

    it("keeps the padding below the last row when a page's own CSS makes rows taller", async () => {
      const page = await harness.open(await fixture("extra/fidelity/static-select/many-items"));
      await page.addStyleTag({ content: ".sbk-select__option { height: 56px !important; }" });
      await page.locator(".sbk-select__control").first().click();
      const list = page.locator(".sbk-select__menu");
      await becomes(() => list.evaluate((el) => el.scrollHeight), 20 * 56 + 24);
    });

    // The longer the list, the more room it keeps for rows not drawn yet: 260px for 150 options,
    // 438px for 30 small groups and 960px for 500 options, all more than the list's own height.
    const many = (count: number) =>
      Array.from({ length: count }, (_, i) => option(`Option ${i + 1}`));
    for (const [name, choices, last] of [
      ["150 options", { options: many(150) }, "Option 150"],
      ["500 options", { options: many(500) }, "Option 500"],
      [
        "30 groups of one option",
        {
          option_groups: many(30).map((one, i) => ({
            label: plain(`Group ${i + 1}`),
            options: [one],
          })),
        },
        "Option 30",
      ],
    ] as const) {
      it(`keeps a list of ${name} 264px tall and in the window, and shows its last option on End`, async () => {
        const element = {
          type: "static_select",
          action_id: "s",
          placeholder: plain("Pick"),
          ...choices,
        };
        const page = await harness.open({ blocks: [{ type: "actions", elements: [element] }] });
        await page.locator(".sbk-select__control").click();
        const list = page.locator(".sbk-select__menu");
        const size = () =>
          list.evaluate((el) => {
            const box = el.getBoundingClientRect();
            return { height: box.height, inWindow: box.bottom <= window.innerHeight };
          });
        await becomes(size, { height: 264, inWindow: true });
        await page.keyboard.press("End");
        // The last option, highlighted, with the list's 12px below it.
        await becomes(
          () =>
            list.evaluate((el) => {
              const row = el.querySelector("[data-active]");
              const label = row?.querySelector(".sbk-select__option-label")?.textContent;
              const below = row
                ? el.getBoundingClientRect().bottom - row.getBoundingClientRect().bottom
                : undefined;
              return { label, below };
            }),
          { label: last, below: 12 },
        );
        expect(await size()).toEqual({ height: 264, inWindow: true });
      });
    }

    it("shows a screen reader only the options of a long list", async () => {
      const page = await harness.open(await fixture("extra/fidelity/static-select/many-items"));
      await page.locator(".sbk-select__control").first().click();
      const list = page.locator(".sbk-select__menu");
      await becomes(() => list.evaluate((el) => el.scrollHeight), 586);
      const [name, ...rows] = (await list.ariaSnapshot()).split("\n");
      expect(name).toStartWith("- listbox");
      expect(rows.map((row) => row.trim().split(" ")[1])).toEqual(rows.map(() => "option"));
      expect(rows).toHaveLength(20);
    });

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

    // extra/payloads/selects@outside-click.
    it("only closes the open list on a click on another select, and opens that on the next", async () => {
      const page = await harness.open(await fixture("extra/payloads/selects"));
      const fields = page.locator(".sbk-select__control");
      const state = async () => {
        await settle(page);
        return page.evaluate(() => {
          const inputs = [...document.querySelectorAll('.sbk-select [role="combobox"]')];
          return {
            focused: inputs.indexOf(document.activeElement!),
            open: inputs.findIndex((i) => i.getAttribute("aria-expanded") === "true"),
          };
        });
      };
      await fields.nth(0).click();
      expect(await state()).toEqual({ focused: 0, open: 0 });
      // At its left edge, clear of the first one's list.
      await fields.nth(1).click();
      expect(await state()).toEqual({ focused: 0, open: -1 });
      await fields.nth(1).click();
      expect(await state()).toEqual({ focused: 1, open: 1 });
    });

    // Where it's a press for the context menu, no click follows and maybe no release either.
    it("loses no later click to a right press on another select", async () => {
      const page = await harness.open(await fixture("extra/payloads/selects"));
      const fields = page.locator(".sbk-select__control");
      await fields.nth(0).click();
      const box = (await fields.nth(1).boundingBox())!;
      await page.mouse.move(box.x + 5, box.y + box.height / 2);
      await page.mouse.down({ button: "right" });
      const clicks = await page.evaluateHandle(() => {
        const seen: string[] = [];
        document.addEventListener("click", (e) => seen.push((e.target as Element).tagName));
        document.body.click();
        return seen;
      });
      expect(await clicks.jsonValue()).toEqual(["BODY"]);
      await page.mouse.up({ button: "right" });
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
      const highlighted = () => page.locator(".sbk-select__option[data-active]").innerText();
      await becomes(highlighted, "Option 1");
      const scrollTops: number[] = [];
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press("ArrowDown");
        // The list scrolls in the same task of React's that draws the highlight.
        await becomes(highlighted, `Option ${i + 2}`);
        scrollTops.push(await page.locator(".sbk-select__menu").evaluate((el) => el.scrollTop));
      }
      expect(scrollTops).toEqual([0, 0, 0, 0, 0, 0, 0, 12, 40, 68, 96, 124]);
    });

    // The rows scroll under the pointer, which browsers report as the pointer entering them.
    it("keeps the arrow keys' highlight with the mouse at rest on the list", async () => {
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
      const highlighted = () => page.locator(".sbk-select__option[data-active]").innerText();
      await page.click(".sbk-select__control");
      await page.locator(".sbk-select__option").nth(3).hover();
      await becomes(highlighted, "Option 4");
      for (let i = 0; i < 10; i++) {
        await page.keyboard.press("ArrowDown");
        // Long enough for the browser to report the row now under the pointer.
        await settle(page);
      }
      expect(await highlighted()).toBe("Option 14");

      const box = (await page.locator(".sbk-select__menu").boundingBox())!;
      await page.mouse.move(box.x + 40, box.y + 30);
      await becomes(async () => (await highlighted()) === "Option 14", false);
    });

    it("gives the field the focus when the reader keeps a chip, so its list takes the keys", async () => {
      const page = await harness.open(await fixture("extra/actions/clear-confirm"));
      const list = page.locator(".sbk-select__menu");
      await page.getByRole("button", { name: "Remove In review" }).click();
      await page.getByRole("button", { name: "Keep it" }).click();
      await becomes(() => list.count(), 1);
      await page.keyboard.type("rel");
      const names = async () =>
        (await page.locator(".sbk-select__option").allInnerTexts()).map(
          (row) => row.split("\n")[0],
        );
      await becomes(names, ["Released"]);
      await page.keyboard.press("Escape");
      await becomes(() => list.count(), 0);
      expect(await page.locator(".sbk-select__chip").count()).toBe(2);
    });

    // As Slack's lists do: extra/fidelity/static-select/many-items@wheel, the multi-select's
    // recording of that name and contexts/timepicker/actions@wheel.
    it.each([
      ["static_select", "highlights the row a wheel scrolls under the mouse"],
      ["multi_static_select", "highlights the row a wheel scrolls under the mouse"],
      ["timepicker", "highlights no row once a wheel scrolls the list"],
    ])("%s: %s", async (type) => {
      const list = type !== "timepicker";
      const page = await harness.open({
        blocks: [
          {
            type: "input",
            label: plain("Field"),
            element: {
              type,
              action_id: "s",
              ...(list && {
                options: Array.from({ length: 40 }, (_, i) => option(`Row ${i + 1}`)),
              }),
            },
          },
        ],
      });
      const rows = page.locator('[role="option"]');
      const active = () =>
        rows.evaluateAll((els) => els.findIndex((el) => el.hasAttribute("data-active")));
      await page.locator('[role="combobox"]').click();
      await rows.nth(2).hover();
      await becomes(active, 2);
      const hovered = () => rows.evaluateAll((els) => els.findIndex((el) => el.matches(":hover")));
      await page.mouse.wheel(0, 280);
      // WebKit scrolls smoothly, and its last word on the row under the mouse can come from before the
      // end of the scroll. So wait until it stands still, and compare with the row it names.
      let under = -1;
      for (let still = 0, tries = 0; still < 10 && tries < 80; tries++) {
        await page.waitForTimeout(50);
        const now = await hovered();
        still = now === under && now !== 2 ? still + 1 : 0;
        under = now;
      }
      expect(under).toBeGreaterThan(2);
      expect(await active()).toBe(list ? under : -1);
      if (!list) return;

      // The arrow keys take over again, though the mouse still rests on the list.
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press("ArrowDown");
        await settle(page);
      }
      expect(await active()).toBe(under + 12);
    });

    it("leaves the highlight alone when the list opens under a mouse at rest", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "actions",
            elements: [
              {
                type: "static_select",
                action_id: "s",
                placeholder: plain("Pick one"),
                options: Array.from({ length: 5 }, (_, i) => option(`Option ${i + 1}`)),
              },
            ],
          },
        ],
      });
      await page.click(".sbk-select__control");
      const third = (await page.locator(".sbk-select__option").nth(2).boundingBox())!;
      await page.keyboard.press("Escape");
      await page.mouse.move(third.x + 20, third.y + 10);
      await page.keyboard.press("ArrowDown");
      await settle(page);
      await page.waitForTimeout(300);
      expect(await page.locator(".sbk-select__option[data-active]").innerText()).toStartWith(
        "Option 1",
      );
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

    /** Focuses the field and presses a key that opens the list: a letter or ArrowDown. */
    async function openWithKey(page: Page, key: string) {
      await page.focus(".sbk-select__control input");
      await page.keyboard.press(key);
      await settle(page);
    }

    // Captured in Block Kit Builder (`@open` references): a click opens the list on the blue
    // highlight, first row, white text, with no Enter key.
    it("opens on the blue highlight, without the key, when clicked", async () => {
      const page = await harness.open(select);
      await page.click(".sbk-select__control");
      // Its first drawing has no highlight, and only then does it get the one for a click.
      await becomes(() => page.locator(".sbk-select__option[data-active]").count(), 1);
      await settle(page);
      expect(await page.locator(".sbk-select__keycap").count()).toBe(0);
      expect(
        await css(page, ".sbk-select__option[data-active]", ["background-color", "color"]),
      ).toEqual({ "background-color": BLUE, color: "rgb(255, 255, 255)" });
      expect(await page.locator(".sbk-select__option[data-active]").textContent()).toBe("Alpha");
    });

    it("opens on a grey typed highlight with Slack's Enter key 24px from the right, by typing", async () => {
      const page = await harness.open(select);
      await openWithKey(page, "a");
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

    // The second: contexts/static_select/actions@escape-down.
    for (const [name, keys] of [
      [
        "turns the typed highlight into the blue keyboard one, without the key, on",
        ["a", "ArrowDown"],
      ],
      ["opens on the blue highlight, without the key, with", ["ArrowDown"]],
    ] as const)
      it(`${name} an arrow key`, async () => {
        const page = await harness.open(select);
        await openWithKey(page, keys[0]);
        for (const key of keys.slice(1)) await page.keyboard.press(key);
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
      // extra/fidelity/option-group/many-items@open
      expect(rule).toBe("rgba(94, 93, 96, 0.13)");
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

    // contexts/multi_static_select/modal-input@typed-tab, @arrow-tab and @typed-escape-tab.
    it("picks in a modal's multi-select on Tab, and clears the text Escape left", async () => {
      const page = await harness.open({
        view: {
          type: "modal",
          title: plain("Task"),
          blocks: [
            {
              type: "input",
              label: plain("Multi"),
              element: {
                type: "multi_static_select",
                action_id: "m",
                options: [option("Alpha"), option("Bravo"), option("Charlie")],
              },
            },
          ],
        },
      });
      const field = page.locator(".sbk-select__input");
      const state = async () => ({
        chips: (await page.locator(".sbk-select__chip").allInnerTexts()).map((chip) => chip.trim()),
        text: await field.inputValue(),
        focused: await field.evaluate((el) => el === document.activeElement),
        lists: await page.locator(".sbk-select__menu").count(),
      });
      await field.click();
      await page.keyboard.type("br");
      await page.keyboard.press("Tab");
      expect(await state()).toEqual({ chips: ["Bravo"], text: "", focused: true, lists: 0 });

      await page.keyboard.type("ch");
      await page.keyboard.press("Escape");
      expect(await state()).toEqual({ chips: ["Bravo"], text: "ch", focused: true, lists: 0 });
      await page.keyboard.press("Tab");
      expect(await state()).toEqual({ chips: ["Bravo"], text: "", focused: false, lists: 0 });
    });

    // extra/input/multi-select-kinds@click-far and @click-tab. Slack's Tab stays on the picked row
    // until Escape; ours moves on.
    it("keeps the list of a message's multi-select open and at its top after a pick, and lets Tab leave", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "input",
            label: plain("Multi"),
            element: {
              type: "multi_static_select",
              action_id: "m",
              options: Array.from({ length: 60 }, (_, i) => option(`Option ${i + 1}`)),
            },
          },
        ],
      });
      const field = page.locator(".sbk-select__input");
      const list = page.locator(".sbk-select__menu");
      await field.click();
      await page.getByRole("option", { name: "Option 40", exact: true }).click();
      await page.mouse.move(890, 5);
      expect(await page.locator(".sbk-select__chip").allInnerTexts()).toHaveLength(1);
      expect(await list.evaluate((el) => el.scrollTop)).toBe(0);
      expect(await page.locator("[data-active]").innerText()).toStartWith("Option 1");

      await page.keyboard.press("Tab");
      await page.waitForFunction(() => document.querySelectorAll(".sbk-select__chip").length === 2);
      expect(await list.count()).toBe(1);
      await page.keyboard.press("Tab");
      expect(await list.count()).toBe(0);
      expect(await field.evaluate((el) => el === document.activeElement)).toBe(false);
    });

    // A wheel hands the highlight to the row it brings under the mouse. A pick ends that, or the row
    // that lies there once the list is back at its top would be the next one Tab picks.
    it.each([
      ["a message", "Color 1 of the longest listEnter"],
      // There the list stays where it was, and moves down as the field grows with its chips.
      ["a modal", undefined],
    ])(
      "leaves no row under a resting mouse highlighted after a wheel and a click in %s",
      async (where, gray) => {
        const color = (n: number) => option(`Color ${n} of the longest list`);
        const blocks = [
          {
            type: "input",
            label: plain("Multi"),
            element: {
              type: "multi_static_select",
              action_id: "m",
              // Long names, so that the chip of the pick starts a second line in the field.
              options: Array.from({ length: 60 }, (_, i) => color(i + 1)),
              initial_options: [color(59), color(60)],
            },
          },
        ];
        const page = await harness.open(
          where === "a message"
            ? { blocks }
            : { view: { type: "modal", title: plain("Task"), blocks } },
        );
        const rows = page.locator('[role="option"]');
        const active = () =>
          rows.evaluateAll((els) => els.findIndex((el) => el.hasAttribute("data-active")));
        await page.locator(".sbk-select__input").click();
        await rows.nth(2).hover();
        await becomes(active, 2);
        await page.mouse.wheel(0, 600);
        // WebKit scrolls smoothly, and can name the row under the mouse from before the end. So wait
        // until the list and the highlight stand still, wherever that is.
        const top = () => page.locator(".sbk-select__menu").evaluate((el) => el.scrollTop);
        let now = { top: 0, active: 2 };
        for (let still = 0, tries = 0; still < 10 && tries < 80; tries++) {
          await page.waitForTimeout(50);
          const next = { top: await top(), active: await active() };
          still =
            next.top === now.top && next.active === now.active && next.active > 2 ? still + 1 : 0;
          now = next;
        }
        expect(now.top).toBeGreaterThan(0);
        expect(now.active).toBeGreaterThan(2);
        await page.mouse.down();
        await page.mouse.up();
        const chips = page.locator(".sbk-select__chip");
        await chips.nth(2).waitFor();
        // Browsers tell a row that has come under the mouse only once it's drawn.
        await page.waitForTimeout(300);
        expect(await page.locator("[data-active]").allTextContents()).toEqual(gray ? [gray] : []);
        await page.keyboard.press("Tab");
        await page.waitForTimeout(100);
        expect(await chips.count()).toBe(gray ? 4 : 3);
        if (gray) expect(await chips.allTextContents()).toContain("Color 1 of the longest list");
      },
    );

    // The list narrows under the mouse, which stays where it was.
    it("picks the first match on Tab with the mouse at rest on the list", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "input",
            label: plain("Multi"),
            element: {
              type: "multi_static_select",
              action_id: "m",
              options: ["Bravo", "Alpha", "Alto", "Algae"].map((name) => option(name)),
            },
          },
        ],
      });
      const field = page.locator(".sbk-select__input");
      await field.click();
      const second = (await page.locator(".sbk-select__option").nth(1).boundingBox())!;
      await page.keyboard.press("Escape");
      await page.mouse.move(second.x + 20, second.y + 10);
      await page.keyboard.type("al");
      await page.waitForTimeout(300);
      await page.keyboard.press("Tab");
      expect(
        (await page.locator(".sbk-select__chip").allInnerTexts()).map((chip) => chip.trim()),
      ).toEqual(["Alpha"]);
    });

    // contexts/multi_static_select/modal-input@open and catalog/input/multi-users-select@focus-field-1:
    // a press and Tab open the list on a gray first row with an Enter key.
    it("grays an input block's multi-select's first row when pressed or tabbed into", async () => {
      const element = {
        type: "multi_static_select",
        action_id: "m",
        options: [option("Alpha"), option("Bravo")],
      };
      const first = async (reach: (page: Page) => Promise<void>) => {
        // Nothing chosen: Tab would stop at a chip's "x" before the field.
        const page = await harness.open({
          blocks: [{ type: "input", label: plain("Multi"), element }],
        });
        await reach(page);
        await page.locator(".sbk-select__menu").waitFor();
        await settle(page);
        return page.locator(".sbk-select__option[data-active]").allTextContents();
      };
      const field = ".sbk-select__control";
      expect(await first((page) => page.click(field))).toEqual(["AlphaEnter"]);
      // Past the text, on the field's own padding.
      expect(await first((page) => page.click(field, { position: { x: 3, y: 3 } }))).toEqual([
        "AlphaEnter",
      ]);
      expect(await first((page) => page.keyboard.press("Tab"))).toEqual(["AlphaEnter"]);
    });

    // Slack's tick starts the same 18px before the label in a group, whose options sit 8px further
    // in (`extra/modal/form@open`, `extra/fidelity/static-select/mixed@open`). `tick` is the left,
    // top, right and bottom of the middle of its stroke, in pixels from the row's top left corner.
    // The browser paints it half a pixel lower, from the next whole pixel.
    const alpha = { options: [option("Alpha"), option("Bravo")] };
    for (const [where, options, tick] of [
      ["a list", alpha, [10.35, 11.64, 16.65, 17.04]],
      [
        "a group",
        { option_groups: [{ label: plain("Group one"), ...alpha }] },
        [18.35, 11.64, 24.65, 17.04],
      ],
    ] as const) {
      it(`draws the chosen option's tick at Slack's size and place, in ${where}`, async () => {
        const element = {
          type: "static_select",
          action_id: "t",
          placeholder: plain("Pick one"),
          initial_option: option("Alpha"),
          ...options,
        };
        const page = await harness.open({ blocks: [{ type: "actions", elements: [element] }] });
        await page.click(".sbk-select__control");
        await settle(page);
        const drawn = await page.evaluate(() => {
          const path = document.querySelector<SVGPathElement>(".sbk-select__check path")!;
          const row = path.closest("[role=option]")!.getBoundingClientRect();
          const b = path.getBBox();
          const m = path.getScreenCTM()!;
          const from = new DOMPoint(b.x, b.y).matrixTransform(m);
          const to = new DOMPoint(b.x + b.width, b.y + b.height).matrixTransform(m);
          return {
            tick: [from.x - row.x, from.y - row.y, to.x - row.x, to.y - row.y],
            stroke: parseFloat(getComputedStyle(path).strokeWidth) * m.a,
          };
        });
        drawn.tick.forEach((v, i) => expect(Math.abs(v - tick[i]!)).toBeLessThan(0.02));
        expect(drawn.stroke).toBeCloseTo(1.125, 2);
      });
    }

    // contexts/static_select/actions@typed-option: Slack's query starts 9px in, where its placeholder
    // does.
    it("keeps the text you type in a single select where its placeholder was", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "actions",
            elements: [
              {
                type: "static_select",
                action_id: "s",
                options: [option("Alpha"), option("Bravo")],
              },
            ],
          },
        ],
      });
      const inset = () =>
        page.locator(".sbk-select__input").evaluate((input) => {
          const field = input.closest(".sbk-select__control")!;
          return input.getBoundingClientRect().x - field.getBoundingClientRect().x;
        });
      const placeholder = await inset();
      await page.click(".sbk-select__control");
      await page.keyboard.type("Br");
      expect([placeholder, await inset()]).toEqual([9, 9]);
    });

    it("ticks a multi-select's chosen option in Slack's blue, 18px before its label", async () => {
      const page = await harness.open(multi);
      await page.click(".sbk-select__control");
      await settle(page);
      const chosen = ".sbk-select__option--selected";
      const [row, check, label] = (await Promise.all(
        [chosen, `${chosen} .sbk-select__check`, `${chosen} .sbk-select__option-text`].map((s) =>
          box(page, s),
        ),
      )) as [Box, Box, Box];
      expect([Math.round(check.x - row.x), Math.round(check.width)]).toEqual([6, 15]);
      expect(Math.round(label.x - row.x)).toBe(24);
      expect((await css(page, `${chosen} .sbk-select__check`, ["color"])).color).toBe(BLUE);
      expect(await page.locator(".sbk-select__check").count()).toBe(1);
    });

    // extra/fidelity/static-select/no-search@keys-open, @arrows-tab
    it("opens and picks with Space, and picks with Tab on the way out, without search", async () => {
      const select = (action_id: string) => ({
        type: "static_select",
        action_id,
        show_search_input: false,
        options: [option("Alpha"), option("Bravo")],
      });
      const page = await harness.open({
        blocks: [{ type: "actions", elements: [select("one"), select("two")] }],
      });
      const [one, two] = [0, 1].map((n) => page.locator(".sbk-select__control").nth(n));
      const lists = () => page.locator(".sbk-select__menu").count();
      await one!.click();
      await page.keyboard.press("Escape");
      // The ring fades in.
      await settle(page);
      expect(await one!.evaluate((el) => getComputedStyle(el).boxShadow)).toContain("5px");
      await page.keyboard.press("Space");
      expect(await lists()).toBe(1);
      await page.keyboard.press("Space");
      expect(await lists()).toBe(0);
      expect(await one!.textContent()).toBe("Alpha");

      await page.keyboard.press("Enter");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Tab");
      expect(await lists()).toBe(0);
      expect(await one!.textContent()).toBe("Bravo");
      expect(await two!.evaluate((el) => el === document.activeElement)).toBe(true);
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

    // Slack centers what's typed in the row, 0.75px low, so its place follows the chip's height.
    it.each([
      // contexts/multi_static_select/modal-input@pick-type
      ["an option's 29.5px", chips, 29.5],
      // extra/fidelity/multi-users-select/initial-value@typed-user
      ["a person's 28px", "extra/fidelity/multi-users-select/initial-value", 28],
    ] as const)("centers what's typed beside %s chip", async (_, mount, height) => {
      const page = await harness.open(typeof mount === "string" ? await fixture(mount) : mount);
      const field = () =>
        page.evaluate(() => {
          const input = document.querySelector(".sbk-select__input")!;
          const { paddingTop, paddingBottom } = getComputedStyle(input);
          const box = input.getBoundingClientRect();
          const chip = [...document.querySelectorAll(".sbk-select__chip")]
            .at(-1)!
            .getBoundingClientRect();
          // The browser centers an input's line in the box inside its padding.
          const middle =
            (box.top + parseFloat(paddingTop) + box.bottom - parseFloat(paddingBottom)) / 2;
          return {
            chip: chip.height,
            below: middle - (chip.top + chip.bottom) / 2,
            control: document.querySelector(".sbk-select__control")!.getBoundingClientRect().height,
          };
        });
      const before = await field();
      await page.click(".sbk-select__input");
      await page.keyboard.type("a");
      const after = await field();
      expect(after.chip).toBeCloseTo(height, 1);
      expect(after.below).toBeCloseTo(0.75, 1);
      expect(after.control).toBe(before.control);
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
    // extra/actions/clear-confirm@mark-typed, which answers with Escape.
    describe("typing over the marked chip of a multi-select with a confirm", () => {
      const openMarked = async () => {
        const page = await harness.open(await fixture("extra/actions/clear-confirm"));
        await page.click(".sbk-select__input");
        await page.keyboard.press("Backspace");
        return page;
      };
      const answer = (page: Page, name: string) => page.getByRole("button", { name }).click();
      const typed = (page: Page) => page.locator(".sbk-select__input").inputValue();
      const chips = (page: Page) => page.locator(".sbk-select__chip").allInnerTexts();

      it.each([
        ["Yes, change it", (page: Page) => answer(page, "Yes, change it"), ["Planning"]],
        ["Keep it", (page: Page) => answer(page, "Keep it"), ["Planning", "In review"]],
        [
          "the page beside the dialog",
          (page: Page) => page.mouse.click(4, 300),
          ["Planning", "In review"],
        ],
      ] as const)("keeps what is typed after a click on %s", async (_where, click, left) => {
        const page = await openMarked();
        await page.keyboard.type("r");
        await click(page);
        await page.locator(".sbk-confirm").waitFor({ state: "detached" });
        expect(await chips(page)).toEqual([...left]);
        expect(await typed(page)).toBe("r");
        // The list still shows only what it matches.
        expect(await page.locator("[role=option]").count()).toBe(2);
      });

      // Only Chromium lets a test compose text.
      if (engine === "chromium")
        it("asks once a composition ends, and keeps its text", async () => {
          const page = await openMarked();
          const cdp = await page.context().newCDPSession(page);
          for (const text of ["k", "か"]) {
            await cdp.send("Input.imeSetComposition", {
              text,
              selectionStart: 1,
              selectionEnd: 1,
            });
          }
          expect(await page.locator(".sbk-confirm").count()).toBe(0);
          await cdp.send("Input.insertText", { text: "か" });
          await page.waitForSelector(".sbk-confirm");
          expect(await typed(page)).toBe("か");
        });
    });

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
            const gap = Math.max(remove.left - text.right, text.left - remove.right);
            return Math.round(gap * 10) / 10;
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

      // Slack has no right-to-left reference: the chip mirrors its left-to-right spaces.
      describe("on a right-to-left page", () => {
        const rtl = async (mount: Mount) => {
          const page = await harness.open(mount);
          await page.evaluate(() => document.documentElement.setAttribute("dir", "rtl"));
          await settle(page);
          return page;
        };

        it("is the same after a person, a channel and an option", async () => {
          const picked = await rtl(
            directorySelect("multi_conversations_select", {
              initial_conversations: ["U02", "C01"],
            }),
          );
          expect(await spaces(picked)).toEqual([8, 4]);
          expect(await spaces(await rtl(chips))).toEqual([4, 4]);
        });

        it("is the same after a person it can't resolve", async () => {
          const page = await rtl({
            ...directorySelect("multi_users_select", { initial_users: ["U09"] }),
            directory: [],
          });
          expect(await spaces(page)).toEqual([8]);
        });

        it("keeps a person's avatar 6px and a channel's icon 2px before the name", async () => {
          const page = await rtl(
            directorySelect("multi_conversations_select", {
              initial_conversations: ["U02", "C01"],
            }),
          );
          const gaps = await page.locator(".sbk-select__chip").evaluateAll((all) =>
            all.map((chip) => {
              const picture = chip.querySelector(
                ".sbk-select__chip-avatar, .sbk-select__chip-icon",
              );
              const text = chip.querySelector(".sbk-select__chip-text")!.getBoundingClientRect();
              return Math.round((picture!.getBoundingClientRect().left - text.right) * 10) / 10;
            }),
          );
          expect(gaps).toEqual([6, 2]);
        });
      });
    });

    // contexts/multi_users_select/accessory@dialog-picked-user: Slack's selection dialog draws a
    // person as an input block does, with their photo.
    it("shows a picked person's photo in the selection dialog", async () => {
      const photo =
        "data:image/gif;base64,R0lGODlhAQABAIAAAMLCwgAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==";
      const page = await harness.open({
        directory: [{ type: "user", id: "U01", name: "User One", avatarUrl: photo }],
        blocks: [
          {
            type: "section",
            text: plain("Pick"),
            accessory: { type: "multi_users_select", placeholder: plain("Select users") },
          },
        ],
      });
      await page.click(".sbk-section__accessory .sbk-select__control");
      await page.getByRole("dialog").getByRole("combobox").click();
      await page.getByRole("option", { name: "User One" }).click();
      const chip = await page
        .locator(".sbk-select-dialog__field .sbk-select__chip")
        .evaluate((el) => {
          const box = el.getBoundingClientRect();
          const photo = el.querySelector("img")!.getBoundingClientRect();
          const name = el.querySelector("strong")!;
          return {
            height: box.height,
            photo: [photo.left - box.left, photo.top - box.top, photo.width, photo.height],
            name: Math.round(name.getBoundingClientRect().left - box.left),
            weight: getComputedStyle(name).fontWeight,
            // Slack's `clamp(4px, min(22.222%, 12px), 12px)` of 26px, on all four corners.
            corners: getComputedStyle(el.querySelector("img")!.parentElement!).borderRadius,
          };
        });
      expect(chip).toEqual({
        height: 28,
        photo: [1, 1, 26, 26],
        name: 33,
        weight: "700",
        corners: "5.778px",
      });
    });

    // Every picked token in the references records `max-width: calc(100% - 4px)` and one clamped line
    // (`c-truncate--break_words`). `extra/fidelity/multi-static-select/long-picked-option` and
    // `long-picked-accessory@dialog` show a name cut off by them.
    describe("a name too long for the field", () => {
      const LONG = "Ada Lovelace of the Analytical Engine and the Department of Very Long Names";
      const people = [
        { type: "user", id: "U01", name: LONG },
        { type: "channel", id: "C01", name: LONG.toLowerCase().replaceAll(" ", "-") },
      ] as const;
      const input = (element: object): Mount => ({
        directory: [...people],
        blocks: [{ type: "input", label: plain("Pick some"), element }],
      });
      const option = { text: plain(LONG), value: "a" };
      const measure = (page: Page, field: string) =>
        page.locator(".sbk-select__chip").evaluate((chip, selector) => {
          const text = chip.querySelector(".sbk-select__chip-text")!;
          const box = chip.getBoundingClientRect();
          const remove = chip.querySelector(".sbk-select__chip-remove")!.getBoundingClientRect();
          const around = chip.closest(selector)!.getBoundingClientRect();
          return {
            inside: box.right <= around.right && remove.right <= box.right,
            fills:
              Math.round((box.right - chip.parentElement!.getBoundingClientRect().left) * 10) / 10,
            height: box.height,
            remove: remove.width,
            space: Math.round((remove.left - text.getBoundingClientRect().right) * 10) / 10,
            ellipsis: getComputedStyle(text).webkitLineClamp,
            whole: text.textContent,
          };
        }, field);

      for (const [what, element, height, space, whole] of [
        ["a person", { type: "multi_users_select", initial_users: ["U01"] }, 28, 8, LONG],
        [
          "a channel",
          { type: "multi_channels_select", initial_channels: ["C01"] },
          28,
          4,
          "ada-lovelace-of-the-analytical-engine-and-the-department-of-very-long-names",
        ],
        [
          "an option",
          { type: "multi_static_select", options: [option], initial_options: [option] },
          29.5,
          4,
          LONG,
        ],
      ] as const) {
        it(`is cut off inside the field, with its remove button in view, for ${what}`, async () => {
          const page = await harness.open(input(element), {
            viewport: { width: 420, height: 500 },
          });
          const parent = await page
            .locator(".sbk-select__chips")
            .evaluate((el) => el.getBoundingClientRect().width);
          expect(await measure(page, ".sbk-select__control")).toEqual({
            inside: true,
            fills: Math.round(parent * 10) / 10,
            height,
            remove: 18,
            space,
            ellipsis: "1",
            whole,
          });
        });
      }

      // Slack's field keeps 28px free after its chips, in the dialog as in an input block, and draws
      // the remove button in the name's color.
      it("ends where Slack's does in the selection dialog, with its remove button in the name's color", async () => {
        const page = await harness.open(
          await fixture("extra/fidelity/multi-static-select/long-picked-accessory"),
        );
        await page.click(".sbk-section__accessory .sbk-select__control");
        await settle(page);
        const chip = await page.evaluate(() => {
          const field = document.querySelector(".sbk-select-dialog__field")!;
          const box = field.querySelector(".sbk-select__chip")!.getBoundingClientRect();
          return {
            left: box.left - field.getBoundingClientRect().left,
            width: box.width,
            remove: getComputedStyle(field.querySelector(".sbk-select__chip-remove")!).color,
          };
        });
        expect(chip).toEqual({ left: 9, width: 430, remove: TEXT });
      });

      it("tints a chip's remove button under the pointer in the dialog as in the field", async () => {
        const tint = async (example: string, chips: string) => {
          const page = await harness.open(await fixture(example));
          const remove = page.locator(`${chips} .sbk-select__chip-remove`).first();
          if (chips.includes("dialog")) {
            await page.click(".sbk-section__accessory .sbk-select__control");
          }
          await remove.hover();
          await settle(page);
          return remove.evaluate((el) => getComputedStyle(el).backgroundColor);
        };
        const inField = await tint(
          "extra/fidelity/multi-static-select/long-picked-option",
          ".sbk-select__chips",
        );
        expect(inField).not.toBe("rgba(0, 0, 0, 0)");
        expect(
          await tint(
            "extra/fidelity/multi-static-select/long-picked-accessory",
            ".sbk-select-dialog__field",
          ),
        ).toBe(inField);
      });

      it("is cut off in the selection dialog", async () => {
        const page = await harness.open(
          {
            blocks: [
              {
                type: "section",
                text: plain("Pick"),
                accessory: {
                  type: "multi_static_select",
                  options: [option],
                  initial_options: [option],
                },
              },
            ],
          },
          { viewport: { width: 420, height: 600 } },
        );
        await page
          .locator(".sbk-select--multi button, .sbk-select--multi [role=button]")
          .first()
          .click();
        await settle(page);
        expect(await measure(page, ".sbk-select-dialog__field")).toMatchObject({
          inside: true,
          height: 29.5,
          remove: 18,
          space: 4,
          ellipsis: "1",
          whole: LONG,
        });
      });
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

    // extra/fidelity/option-group/many-items@open+dark
    it("rules the option groups apart in Slack's dark grey", async () => {
      const page = await harness.open(groups);
      await page.click(".sbk-select__control");
      await settle(page);
      const rule = await page.evaluate(() =>
        [...document.querySelectorAll(".sbk-select__menu .sbk-select__divider")].map(
          (el) => getComputedStyle(el, "::before").borderTopColor,
        ),
      );
      expect(rule).toEqual(["rgba(121, 124, 129, 0.3)"]);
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
});
