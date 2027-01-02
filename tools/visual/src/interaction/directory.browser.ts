// Interaction tests, run in every engine: see helpers.ts.
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Page } from "playwright";
import { type Mount, settle } from "./harness";
import { inEachEngine, plain } from "./helpers";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

inEachEngine((_engine, harness) => {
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

    // Every recorded member list with a badge: its line of text and padding would make it 14.5px.
    it("draws a badge 14px tall", async () => {
      const page = await harness.open(mount("light"));
      await page.click(".sbk-select__control");
      await settle(page);
      const height = await page
        .locator(".sbk-select__member-badge")
        .evaluate((el) => el.getBoundingClientRect().height);
      expect(height).toBe(14);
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

      // contexts/users_select/home@open and modal-input@open highlight an agent: Slack writes its
      // badge in the row's white and keeps the badge's background.
      it(`writes a highlighted member's badge in white (${theme})`, async () => {
        const page = await harness.open({
          ...mount(theme),
          directory: [
            { type: "user", id: "U01", name: "Helper", badge: "AGENT", presence: "active" },
            { type: "user", id: "U02", name: "Robot", badge: "APP", presence: "active" },
          ],
        });
        await page.click(".sbk-select__control");
        await settle(page);
        const badges = await page.evaluate(() =>
          [...document.querySelectorAll(".sbk-select__option")].map((row) => {
            const badge = getComputedStyle(row.querySelector(".sbk-select__member-badge")!);
            return [row.hasAttribute("data-active"), badge.color, badge.backgroundColor];
          }),
        );
        expect(badges).toEqual([
          [true, "rgb(255, 255, 255)", want.badgeBg],
          [false, want.badge, want.badgeBg],
        ]);
      });

      it(`keeps a badge readable on the gray row of a typed match (${theme})`, async () => {
        const page = await harness.open(mount(theme));
        await page.click(".sbk-select__control");
        await page.keyboard.type("Helper");
        await settle(page);
        const badge = page.locator("[data-active][data-typed] .sbk-select__member-badge");
        expect(await badge.evaluate((el) => getComputedStyle(el).color)).toBe(want.badge);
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
        ["Active", [5.5, 5.5, 14.5, 14.5]],
        ["Away", [6.25, 6.25, 13.75, 13.75]],
        ["Active, notifications snoozed", [5.5, 4.25, 14.75, 14.5]],
        ["Away, notifications snoozed", [6.25, 4.25, 14.75, 13.75]],
        ["Active", [5, 5, 15, 14.4]],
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
          [14.43, 10],
          [14.57, 10],
        ]),
      ).toEqual([true, false]);
    });

    it("strokes the away ring's inner and outer edges where they were tuned", async () => {
      const page = await opened();
      expect(
        await inside(page, 1, 0, "stroke", [
          [12.96, 10],
          [13.04, 10],
          [14.46, 10],
          [14.54, 10],
        ]),
      ).toEqual([false, true, true, false]);
    });

    it("cuts the snoozed dot's top-right quarter away from its corner", async () => {
      const page = await opened();
      // The dot's left edge, then either side of the cut's left and bottom edges and inside the cut.
      expect(
        await inside(page, 2, 0, "fill", [
          [5.57, 10],
          [5.43, 10],
          [8.93, 8.7],
          [9.07, 8.7],
          [12, 10.57],
          [12, 10.43],
          [12, 8],
        ]),
      ).toEqual([true, false, true, false, true, false, false]);
    });

    it("strokes the snoozed z's bars where they were tuned", async () => {
      const page = await opened();
      // The top bar's top edge and right end, then the bottom bar's bottom edge and left end.
      expect(
        await inside(page, 2, 1, "stroke", [
          [13, 3.57],
          [13, 3.43],
          [15.43, 4.25],
          [15.57, 4.25],
          [13, 8.93],
          [13, 9.07],
          [10.57, 8.25],
          [10.43, 8.25],
          // The ends are round, so the bar's corners stay clear.
          [10.6, 3.6],
        ]),
      ).toEqual([true, false, true, false, true, false, true, false, false]);
    });

    it("strokes the snoozed z's diagonal where it was tuned", async () => {
      const page = await opened();
      // Either side of its edge at the middle, then either side of its lower end.
      expect(
        await inside(page, 2, 2, "stroke", [
          [13.33, 6.92],
          [13.44, 7.01],
          [11.64, 7.95],
          [11.56, 8.05],
        ]),
      ).toEqual([true, false, true, false]);
    });

    it("strokes the away-snoozed ring and stops it where the z's quarter starts", async () => {
      const page = await opened();
      // The ring's outer and inner edge on the left, its cut end at the top, then inside the cut.
      expect(
        await inside(page, 3, 0, "stroke", [
          [5.65, 10],
          [5.35, 10],
          [6.85, 10],
          [7.15, 10],
          [9.93, 6.25],
          [10.07, 6.25],
          [12.6, 7.4],
        ]),
      ).toEqual([true, false, true, false, true, false, false]);
    });

    it("draws Slackbot's heart where it was tuned", async () => {
      const page = await opened();
      // Either side of its left edge, its left lobe's top, its right edge, the dip between the
      // lobes, the point at the bottom and the curve down to it.
      expect(
        await inside(page, 4, 0, "fill", [
          [5.07, 7.6],
          [4.93, 7.6],
          [7.6, 5.07],
          [7.6, 4.93],
          [14.93, 7.6],
          [15.07, 7.6],
          [10, 6.75],
          [10, 6.45],
          [10, 14.25],
          [10, 14.55],
          [6.95, 11.7],
          [6.65, 11.95],
        ]),
      ).toEqual([true, false, true, false, true, false, true, false, true, false, true, false]);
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
});
