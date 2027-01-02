// Interaction tests, run in every engine: see helpers.ts.
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Page } from "playwright";
import { reveal } from "../probes";
import { type Mount, settle } from "./harness";
import { fixture, inEachEngine, plain, style } from "./helpers";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

inEachEngine((engine, harness) => {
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

    // catalog/callout/callout@menu and catalog/data-visualization/area-multi-series@menu: an open
    // menu leaves its button as it is at rest once the pointer is off it.
    const AT_REST = {
      chart: { light: "rgb(97, 96, 97)", dark: "rgb(171, 171, 173)" },
      image: { light: "rgb(69, 68, 71)", dark: "rgb(185, 186, 189)" },
    } as const;
    for (const host of ["chart", "image"] as const) {
      for (const theme of ["light", "dark"] as const) {
        it(`leaves a ${theme} ${host}'s button plain while its menu is open`, async () => {
          const page = await hovered(host, theme);
          await page.click(button(host));
          await page.mouse.move(0, 0);
          await settle(page);
          expect(await page.locator(button(host)).getAttribute("aria-expanded")).toBe("true");
          const s = await style(page, button(host));
          expect({ background: s.backgroundColor, color: s.color }).toEqual({
            background: "rgba(0, 0, 0, 0)",
            color: AT_REST[host][theme],
          });
        });
      }
    }

    // The same in every reference of an image, a chart and a table with actions.
    for (const [theme, ring] of [
      ["light", "rgba(29, 28, 29, 0.13)"],
      ["dark", "rgba(232, 232, 232, 0.13)"],
    ] as const) {
      it(`edges the ${theme} pill of actions as Slack does`, async () => {
        const page = await harness.open(await mounts.image(theme));
        const { boxShadow } = await style(page, ".sbk-hover-actions");
        expect(boxShadow).toBe(`${ring} 0px 0px 0px 1px, rgba(0, 0, 0, 0.047) 0px 1px 2px 0px`);
      });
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

    // Block Kit Builder, 2 January 2027. What the mouse opened leaves the button's tooltip away when
    // Escape closes it, unless the pointer still rests on the button or Tab was pressed since.
    describe("closed with Escape after the mouse opened it", () => {
      const tooltips = (page: Page) =>
        page.evaluate(() =>
          [...document.querySelectorAll(".sbk-tooltip")].map((t) => t.textContent),
        );
      const mouseOpens = async (page: Page, trigger: string) => {
        await reveal((await page.$(trigger))!);
        await page.click(trigger);
        await settle(page);
      };

      for (const [host, mount, trigger] of [
        ["a chart's menu", chart, CHART_TRIGGER],
        ["an image's menu", async () => image, IMAGE_TRIGGER],
      ] as const) {
        it(`gives the focus back from ${host} without a tooltip`, async () => {
          const page = await harness.open(await mount(), { viewport: WIDE });
          await mouseOpens(page, trigger);
          await page.mouse.move(5, 5);
          await page.keyboard.press("Escape");
          await settle(page);
          expect([await focusedLabel(page), await tooltips(page)]).toEqual(["More actions", []]);
        });

        it(`shows the tooltip after Escape while the pointer rests on ${host}'s button`, async () => {
          const page = await harness.open(await mount(), { viewport: WIDE });
          await mouseOpens(page, trigger);
          await page.keyboard.press("Escape");
          await settle(page);
          expect([await focusedLabel(page), await tooltips(page)]).toEqual([
            "More actions",
            ["More actions"],
          ]);
        });
      }

      const iconButton: Mount = {
        blocks: [
          {
            type: "context_actions",
            elements: [
              {
                type: "icon_button",
                action_id: "delete",
                icon: "trash",
                text: plain("Delete"),
                confirm: {
                  title: plain("Delete it?"),
                  text: plain("It won't come back."),
                  confirm: plain("Delete it"),
                  deny: plain("Keep it"),
                },
              },
            ],
          },
        ],
      };

      for (const [name, keys, expected] of [
        ["without a tooltip", [], []],
        ["with its tooltip when Tab was pressed in it", ["Tab"], ["Delete"]],
      ] as const) {
        // WebKit, like Safari, doesn't focus a clicked button, so this dialog has no focus to give back.
        it.skipIf(engine === "webkit")(
          `gives the focus back from an icon button's confirm dialog ${name}`,
          async () => {
            const page = await harness.open(iconButton, { viewport: WIDE });
            await page.click('button[aria-label="Delete"]');
            await page.waitForSelector(".sbk-confirm__overlay");
            await page.mouse.move(5, 5);
            for (const key of [...keys, "Escape"]) await page.keyboard.press(key);
            await settle(page);
            expect([await focusedLabel(page), await tooltips(page)]).toEqual([
              "Delete",
              [...expected],
            ]);
          },
        );
      }

      for (const [name, keys, expected] of [
        ["no tooltip when Enter reopened the menu", ["Enter"], []],
        [
          "the tooltip when Tab came back to the button and Enter reopened the menu",
          ["Shift+Tab", "Tab", "Enter"],
          ["More actions"],
        ],
      ] as const) {
        it(`shows ${name}`, async () => {
          const page = await harness.open(await chart(), { viewport: WIDE });
          await mouseOpens(page, CHART_TRIGGER);
          await page.mouse.move(5, 5);
          await page.keyboard.press("Escape");
          await settle(page);
          for (const key of keys) await page.keyboard.press(key);
          await page.waitForSelector(".sbk-hover-actions__menu");
          await page.keyboard.press("Escape");
          await settle(page);
          expect([await focusedLabel(page), await tooltips(page)]).toEqual([
            "More actions",
            [...expected],
          ]);
        });
      }

      it("gives the focus back from a chart's table without a tooltip", async () => {
        const page = await harness.open(await chart(), { viewport: WIDE });
        await mouseOpens(page, CHART_TRIGGER);
        await choose(page, "View as table");
        await settle(page);
        await page.keyboard.press("Escape");
        await settle(page);
        expect([await focusedLabel(page), await tooltips(page)]).toEqual(["More actions", []]);
      });

      it("shows the tooltip when Tab was pressed in the chart's table", async () => {
        const page = await harness.open(await chart(), { viewport: WIDE });
        await mouseOpens(page, CHART_TRIGGER);
        await choose(page, "View as table");
        await settle(page);
        await page.keyboard.press("Tab");
        await page.keyboard.press("Escape");
        await settle(page);
        expect([await focusedLabel(page), await tooltips(page)]).toEqual([
          "More actions",
          ["More actions"],
        ]);
      });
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

    // catalog/data-visualization/area-multi-series@menu and its dark reference.
    it.each([
      ["light", "rgba(94, 93, 96, 0.13)"],
      ["dark", "rgba(121, 124, 129, 0.3)"],
    ] as const)("rules Copy as image off in Slack's gray in %s", async (theme, color) => {
      const page = await harness.open(await chart("area-multi-series", theme));
      await openMenu(page, CHART_TRIGGER);
      expect((await style(page, `${MENU} hr`)).borderTopColor).toBe(color);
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

    // extra/fidelity/chart-table-modal/many-items@table-hover-close-1 and its @dark reference.
    for (const [theme, color, gray, tint, blend] of [
      ["light", "rgb(29, 28, 29)", "rgb(234, 234, 234)", "rgba(69, 68, 71, 0.06)", "multiply"],
      ["dark", "rgb(248, 248, 248)", "rgb(33, 36, 40)", "rgba(248, 248, 248, 0.08)", "lighten"],
    ] as const) {
      it(`tints the table modal's close button under the pointer in ${theme}`, async () => {
        const page = await harness.open(await chart("bar-multi-series", theme));
        await openMenu(page, CHART_TRIGGER);
        await choose(page, "View as table");
        await page.hover(`${DIALOG} [aria-label="Close"]`);
        await settle(page);
        const drawn = await page.locator(`${DIALOG} [aria-label="Close"]`).evaluate((el) => {
          const css = getComputedStyle(el);
          return [
            css.color,
            css.backgroundColor,
            css.backgroundImage,
            css.backgroundBlendMode.split(",")[0],
          ];
        });
        expect(drawn).toEqual([color, gray, `linear-gradient(${tint}, ${tint})`, blend]);
      });
    }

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

    // catalog/container/with-image@menu-hide
    it("keeps the image and its buttons in a container after Hide image, as Slack does", async () => {
      const page = await harness.open(await fixture("catalog/container/with-image"), {
        viewport: WIDE,
      });
      await openMenu(page, IMAGE_TRIGGER);
      await choose(page, "Hide image");
      expect({
        menu: await page.locator(MENU).count(),
        image: await page.locator(".sbk-image__frame").isVisible(),
        buttons: await page
          .locator(".sbk-hover-actions--image")
          .evaluate((el) => getComputedStyle(el).opacity),
        focus: await focusedLabel(page),
      }).toEqual({ menu: 0, image: true, buttons: "1", focus: "More actions" });
    });
  });
});
