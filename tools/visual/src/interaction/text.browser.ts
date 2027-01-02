// Interaction tests, run in every engine: see helpers.ts.
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Page } from "playwright";
import { type Mount, settle, tabTo } from "./harness";
import { BLUE, fixture, inEachEngine, option, plain, style, TEXT } from "./helpers";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

inEachEngine((engine, harness) => {
  // Every reference with a quote: rgb(234, 234, 234) in light, rgb(185, 186, 189) in dark
  // (extra/fidelity/rich-text-rich-text-quote/long-content@dark).
  describe("quote bars", () => {
    for (const [theme, bar] of [
      ["light", "rgb(234, 234, 234)"],
      ["dark", "rgb(185, 186, 189)"],
    ] as const) {
      it(`draws a rich text and a mrkdwn quote's bar in Slack's grey (${theme})`, async () => {
        const page = await harness.open({
          blocks: [
            {
              type: "rich_text",
              elements: [
                { type: "rich_text_quote", elements: [{ type: "text", text: "Rich text quote" }] },
              ],
            },
            { type: "section", text: { type: "mrkdwn", text: "&gt; Mrkdwn quote" } },
          ],
          theme,
        });
        const bars = await page.$$eval(".sbk-rich-text__quote, .sbk-mrkdwn__quote", (els) =>
          els.map((el) => getComputedStyle(el, "::before").backgroundColor),
        );
        expect(bars).toEqual([bar, bar]);
      });
    }

    // extra/rich-text/more-styles, light and dark
    for (const [theme, color] of [
      ["light", "rgb(221, 221, 221)"],
      ["dark", "rgb(209, 210, 211)"],
    ] as const) {
      it(`draws the second bar of a quote with a border 15px in, 12px before its text (${theme})`, async () => {
        const page = await harness.open({
          theme,
          blocks: [
            {
              type: "rich_text",
              elements: [
                {
                  type: "rich_text_quote",
                  border: 1,
                  elements: [{ type: "text", text: "Two bars" }],
                },
                { type: "rich_text_quote", elements: [{ type: "text", text: "One bar" }] },
              ],
            },
          ],
        });
        const look = await page.locator("blockquote blockquote").evaluate((quote) => {
          const bar = getComputedStyle(quote, "::before");
          const outer = quote.parentElement!;
          return {
            bar: [bar.backgroundColor, bar.width, bar.height, bar.borderRadius],
            barLeft: parseFloat(bar.left) + parseFloat(bar.marginLeft),
            text: getComputedStyle(quote).paddingLeft,
            height: outer.getBoundingClientRect().height,
          };
        });
        expect(look).toEqual({
          bar: [color, "4px", "22.5px", "8px"],
          barLeft: 15,
          text: "31px",
          height: 49,
        });
      });
    }
  });

  // extra/rich-text/tag-colors, light and dark: background and text.
  describe("tags", () => {
    const LOOKS = {
      light: [
        ["Gray", "rgb(234, 234, 234)", "rgb(38, 36, 38)"],
        ["Brown", "rgb(236, 222, 204)", "rgb(120, 76, 31)"],
        ["Purple", "rgb(244, 218, 255)", "rgb(131, 56, 138)"],
        ["Indigo", "rgb(220, 227, 250)", "rgb(40, 64, 169)"],
        ["Blue", "rgb(197, 246, 247)", "rgb(13, 106, 123)"],
        ["Green", "rgb(215, 245, 200)", "rgb(19, 119, 0)"],
        ["Yellow", "rgb(255, 244, 184)", "rgb(139, 104, 0)"],
        ["Orange", "rgb(253, 226, 190)", "rgb(134, 67, 0)"],
        ["Red", "rgb(255, 214, 228)", "rgb(192, 19, 67)"],
        ["No color", "rgba(29, 28, 29, 0.06)", "rgb(29, 28, 29)"],
      ],
      dark: [
        ["Gray", "rgb(26, 29, 33)", "rgb(224, 224, 224)"],
        ["Brown", "rgb(56, 32, 10)", "rgb(186, 155, 119)"],
        ["Purple", "rgb(67, 19, 73)", "rgb(207, 161, 222)"],
        ["Indigo", "rgb(10, 22, 90)", "rgb(137, 155, 220)"],
        ["Blue", "rgb(3, 49, 58)", "rgb(102, 190, 196)"],
        ["Green", "rgb(18, 49, 17)", "rgb(129, 188, 105)"],
        ["Yellow", "rgb(76, 52, 0)", "rgb(230, 209, 110)"],
        ["Orange", "rgb(75, 34, 0)", "rgb(225, 178, 123)"],
        ["Red", "rgb(83, 2, 15)", "rgb(230, 139, 167)"],
        ["No color", "rgba(248, 248, 248, 0.06)", "rgb(248, 248, 248)"],
      ],
    };
    for (const theme of ["light", "dark"] as const) {
      it(`have Slack's ten looks in the ${theme} theme`, async () => {
        const page = await harness.open({
          ...(await fixture("extra/rich-text/tag-colors")),
          theme,
        });
        const looks = await page.$$eval(".sbk-rich-text__tag", (tags) =>
          tags.slice(0, 10).map((tag) => {
            const { backgroundColor, color } = getComputedStyle(tag);
            return [tag.textContent, backgroundColor, color];
          }),
        );
        expect(looks).toEqual(LOOKS[theme]);
      });
    }
  });

  // Every recording with a badge: its line of text and padding would make it 14.5px.
  describe("the badge of an app's message", () => {
    it("is 14px tall", async () => {
      const page = await harness.open(await fixture("message/mrkdwn"));
      const height = await page
        .locator(".sbk-message__badge")
        .evaluate((el) => el.getBoundingClientRect().height);
      expect(height).toBe(14);
    });
  });

  // Every reference with an emoji in text: Slack's 22px image is in the middle of its line, 0.25px
  // below the top of a 22.5px one. On a screen with two device pixels to a CSS pixel, which the
  // comparison doesn't draw, that quarter moves the image by a device pixel.
  describe("an emoji on its line", () => {
    const text = ":tada: Shipped";
    const emoji = { type: "emoji", name: "tada" };
    const row = { type: "rich_text", elements: [{ type: "rich_text_section", elements: [emoji] }] };
    const overflow = { type: "overflow", action_id: "o", options: [option(text)] };
    const cases: [what: string, mount: Mount, line: string, below: number][] = [
      [
        "a section",
        { blocks: [{ type: "section", text: { type: "mrkdwn", text } }] },
        ".sbk-section__text",
        0.25,
      ],
      ["a header", { blocks: [{ type: "header", text: plain(text) }] }, ".sbk-header", 0.25],
      [
        "rich text",
        {
          blocks: [
            {
              type: "rich_text",
              elements: [
                {
                  type: "rich_text_section",
                  elements: [emoji, { type: "text", text: " Shipped" }],
                },
              ],
            },
          ],
        },
        ".sbk-rich-text__section",
        0.25,
      ],
      ["markdown", { blocks: [{ type: "markdown", text }] }, ".sbk-markdown__section", 0.25],
      [
        "an attachment",
        { attachments: [{ blocks: [{ type: "section", text: { type: "mrkdwn", text } }] }] },
        ".sbk-section__text",
        0.25,
      ],
      ["a table", { blocks: [{ type: "table", rows: [[row]] }] }, ".sbk-rtmini__section", 0.25],
      [
        "a card's body",
        { blocks: [{ type: "card", body: { type: "mrkdwn", text } }] },
        ".sbk-card__body",
        0.25,
      ],
      [
        "a modal's title",
        { view: { type: "modal", title: plain(text), blocks: [{ type: "divider" }] } },
        ".sbk-modal__title",
        4,
      ],
      [
        "a menu",
        { blocks: [{ type: "actions", elements: [overflow] }] },
        ".sbk-overflow__label",
        3,
      ],
    ];
    for (const [what, mount, line, below] of cases) {
      it(`is in the middle of it in ${what}`, async () => {
        const page = await harness.open(mount, { scale: 2 });
        if (what === "a menu") await page.click(".sbk-overflow button");
        await page.waitForSelector(`${line} .sbk-emoji__img`, { state: "attached" });
        await settle(page);
        const top = await page.evaluate((selector) => {
          const el = document.querySelector(selector)!;
          // An inline element's own box is as high as its font, not as its line.
          const box = getComputedStyle(el).display === "inline" ? el.parentElement! : el;
          const padding = Number.parseFloat(getComputedStyle(box).paddingTop);
          const image = el.querySelector(".sbk-emoji__img")!.getBoundingClientRect();
          return image.top - box.getBoundingClientRect().top - box.clientTop - padding;
        }, line);
        expect(top).toBeCloseTo(below, 1);
      });
    }
  });

  // catalog/rich-text/emoji: Slack aligns them to the top of their line.
  describe("a message of only emoji", () => {
    const height = async (count: number) => {
      const emoji = { type: "emoji", name: "basketball" };
      const page = await harness.open({
        blocks: [
          {
            type: "rich_text",
            elements: [
              { type: "rich_text_section", elements: Array.from({ length: count }, () => emoji) },
            ],
          },
        ],
      });
      return page.locator(".sbk-rich-text__section").evaluate((el) => ({
        height: el.getBoundingClientRect().height,
        overflow: el.scrollWidth - el.clientWidth,
        sizes: [
          ...new Set([...el.querySelectorAll("img")].map((img) => `${img.width}x${img.height}`)),
        ],
      }));
    };

    it("is as tall as the emoji", async () => {
      expect(await height(3)).toEqual({ height: 32, overflow: 0, sizes: ["32x32"] });
    });

    it("goes on to a second line", async () => {
      expect(await height(20)).toEqual({ height: 64, overflow: 0, sizes: ["32x32"] });
    });

    /**
     * The left of each of three emoji with a space between them, by the top of their line. In 30px
     * text, because Linux rounds the space of 15px text, 3.84px wide, up to 4px.
     */
    const lines = async (width: number) => {
      const emoji = { type: "emoji", name: "basketball" };
      const space = { type: "text", text: " " };
      const elements = [emoji, space, emoji, space, emoji];
      const page = await harness.open({
        blocks: [{ type: "rich_text", elements: [{ type: "rich_text_section", elements }] }],
      });
      return page.locator(".sbk-rich-text__section").evaluate((el, width) => {
        el.style.fontSize = "30px";
        el.style.width = `${width}px`;
        const from = el.getBoundingClientRect();
        const found: Record<number, number[]> = {};
        for (const img of el.querySelectorAll("img")) {
          const { left, top } = img.getBoundingClientRect();
          (found[Math.round(top - from.top)] ??= []).push(left - from.left);
        }
        return Object.values(found);
      }, width);
    };

    it("has the space that was typed between them, as wide as in text", async () => {
      const [[first, second, third] = []] = await lines(400);
      expect(first).toBe(0);
      expect(second! - first!).toBeCloseTo(32 + 7.7, 0);
      expect(third! - second!).toBeCloseTo(32 + 7.7, 0);
    });

    // With their spaces the three are 111.4px wide.
    it("counts those spaces in what fits on a line", async () => {
      expect((await lines(108)).map((line) => line.length)).toEqual([2, 1]);
      expect((await lines(114)).map((line) => line.length)).toEqual([3]);
    });
  });

  describe("copied text", () => {
    /** What a reader copies of a block, without the indent Firefox gives a quote or a list item. */
    const copied = async (block: object) => {
      const page = await harness.open({ blocks: [block] });
      const text = await page.evaluate(() => {
        getSelection()!.selectAllChildren(
          document.querySelector(".sbk-section, .sbk-rich-text, .sbk-markdown")!,
        );
        return getSelection()!.toString();
      });
      return text.trim().replaceAll(/^ +/gm, "");
    };
    const mrkdwn = (text: string) => ({ type: "section", text: { type: "mrkdwn", text } });
    const words = (text: string) => ({ type: "text", text });
    const rich = (...elements: object[]) => ({ type: "rich_text", elements });
    const section = (text: string) => ({ type: "rich_text_section", elements: [words(text)] });

    // Slack has a hidden line break in these gaps too (extra/section/blank-lines,
    // extra/fidelity/text-object/plain-line-breaks), but not in those of rich text.
    for (const [kind, block] of [
      ["mrkdwn", mrkdwn],
      ["plain text", (text: string) => ({ type: "section", text: plain(text) })],
      ["rich text", (text: string) => rich(section(text))],
    ] as const) {
      it(`keeps the blank lines of ${kind}`, async () => {
        const text = "One\nTwo\n\nThree\n\n\nFour";
        expect(await copied(block(text))).toBe(text);
      });
    }

    for (const [kind, mark] of [
      ["a quote", (text: string) => `> ${text}`],
      ["a code block", (text: string) => `\`\`\`${text}\`\`\``],
    ] as const) {
      it(`has as many blank lines around ${kind} as were typed`, async () => {
        const text = (box: string) => `One\n\n${box}\n\nThree\n\n\n${box}\n\n\nFour`;
        expect(await copied(mrkdwn(text(mark("Two"))))).toBe(text("Two"));
      });

      it(`keeps a blank line further on in the line after ${kind}`, async () => {
        const after = kind === "a quote" ? "\n*One*" : " One";
        expect(await copied(mrkdwn(`${mark("Box")}${after}\n\nTwo`))).toMatch(/One\n\nTwo$/);
      });
    }

    // Slack's gaps in a markdown block hold no line break either (extra/fidelity/markdown/blank-lines).
    for (const [kind, box] of [
      ["text", "Two"],
      ["a quote", "> Two"],
      ["two quotes", "> Two\n>\n> Two"],
      ["a code block", "```\nTwo\n```"],
      ["a code block with a language", "```js\nTwo\n```"],
      ["a list", "- Two"],
    ] as const) {
      it(`keeps the blank lines around ${kind} in a markdown block`, async () => {
        const text = `One\n\n${box}\n\nThree\n\n\n${box}\n\n\nFour`;
        const lines = await copied({ type: "markdown", text });
        expect(lines).toMatch(/^One\n\n[^]*Two\n\nThree\n\n\n[^]*Two\n\n\nFour$/);
        expect(lines).not.toContain("\n\n\n\n");
      });
    }

    it("keeps the blank line of code in a markdown list item", async () => {
      const text = "- One\n\n  ```\n  Two\n\n  Three\n  ```";
      expect(await copied({ type: "markdown", text })).toBe("One\nTwo\n\nThree");
    });

    for (const [kind, element] of [
      ["a quote", { type: "rich_text_quote", elements: [words("One")] }],
      ["a code block", { type: "rich_text_preformatted", elements: [words("One")] }],
      [
        "a code block with a language",
        { type: "rich_text_preformatted", language: "javascript", elements: [words("One")] },
      ],
      ["a list", { type: "rich_text_list", style: "bullet", elements: [section("One")] }],
    ] as const) {
      it(`has one blank line after ${kind} for the one that opens a section`, async () => {
        expect(await copied(rich(element, section("\nTwo")))).toMatch(/One\n\nTwo$/);
      });
    }
  });

  // Read in Block Kit Builder, 24 December 2026. The browser's own `bolder` makes bold text 900 inside
  // bold text.
  describe("the weight of bold text", () => {
    /** Each bold word, and each heading, which has no bold element, with the weight it draws at. */
    const weights = (page: Page) =>
      page.$$eval(".sbk-root b, .sbk-header", (els) =>
        els.map((el) => `${el.textContent} ${getComputedStyle(el).fontWeight}`),
      );

    it("is 700 in a markdown table and in bold text, and a heading keeps its own", async () => {
      const page = await harness.open(await fixture("extra/fidelity/markdown/bold-in-bold"));
      expect(await weights(page)).toEqual([
        "A bold word in a heading 900",
        "A bold word in a smaller heading 700",
        "Bold with more bold in it 700",
        "more bold 700",
        "Name 700",
        "due 700",
        "10 700",
      ]);
    });

    it("is 700 in a card's title, as in its other texts", async () => {
      const page = await harness.open(await fixture("extra/fidelity/card/bold-in-title"));
      const drawn = await weights(page);
      expect(drawn).toHaveLength(3);
      expect(drawn.filter((word) => !word.endsWith(" 700"))).toEqual([]);
    });
  });

  // extra/fidelity/rich-text-{attachment,work-object}-mention/default.
  describe("mentions that link to a URL", () => {
    for (const [type, line] of [
      ["attachment", "underline"],
      ["work-object", "none"],
    ] as const)
      it(`draws the link of an "${type}" mention with text-decoration ${line}`, async () => {
        const page = await harness.open(
          await fixture(`extra/fidelity/rich-text-${type}-mention/default`),
        );
        const drawn = await page
          .locator(".sbk-rich-text a")
          .evaluate((el) => getComputedStyle(el).textDecorationLine);
        expect(drawn).toBe(line);
      });

    // extra/rich-text/mention-details, light and dark
    for (const [theme, tint] of [
      ["light", "rgba(54, 197, 240, 0.13)"],
      ["dark", "rgba(3, 102, 150, 0.25)"],
    ] as const)
      it(`draws one with an icon as a blue chip behind it (${theme})`, async () => {
        const page = await harness.open({
          ...(await fixture("extra/rich-text/mention-details")),
          theme,
        });
        await settle(page);
        const chips = await page.$$eval(".sbk-rich-text__slug:has(img)", (els) =>
          els.map((el) => {
            const chip = getComputedStyle(el);
            const icon = getComputedStyle(el.querySelector("img")!);
            return [
              el.textContent,
              [chip.backgroundColor, chip.padding, chip.borderRadius],
              [icon.width, icon.height, icon.marginRight, icon.borderRadius],
              getComputedStyle(el.closest("a")!).textDecorationLine,
            ];
          }),
        );
        const look = [[tint, "1px 2px", "2px"], ["16px", "16px", "4px", "2px"], "none"];
        expect(chips).toEqual([
          ["An attachment", ...look],
          ["A work object", ...look],
        ]);
      });
  });

  // extra/fidelity/rich-text-rich-text-preformatted/mixed: a bordered block sits 13px into its
  // quote with 13px of padding on the left, and a link takes the block's own text colour, underlined.
  describe("preformatted blocks", () => {
    it("indents a bordered block in its quote and colours its links like its text", async () => {
      const page = await harness.open(
        await fixture("extra/fidelity/rich-text-rich-text-preformatted/mixed"),
      );
      const [bordered, plain] = await page.$$eval(".sbk-rich-text__pre", (els) =>
        els.map((el) => {
          const s = getComputedStyle(el);
          return { margin: s.marginLeft, padding: s.paddingLeft, color: s.color };
        }),
      );
      expect(bordered).toMatchObject({ margin: "13px", padding: "13px" });
      expect(plain).toMatchObject({ margin: "0px", padding: "8px" });
      const link = await style(page, ".sbk-rich-text__pre .sbk-link");
      expect([link.color, link.textDecorationLine]).toEqual([plain!.color, "underline"]);
    });
  });

  // extra/fidelity/rich-text-rich-text-list/nested: how far Slack's items stand from the block's left.
  describe("numbered lists", () => {
    it("indents only an outermost one with a border, by 11px", async () => {
      const list = (text: string, indent: number, border?: number) => ({
        type: "rich_text_list",
        style: "ordered",
        indent,
        border,
        elements: [{ type: "rich_text_section", elements: [{ type: "text", text }] }],
      });
      const page = await harness.open({
        blocks: [
          {
            type: "rich_text",
            elements: [list("One", 0), list("Two", 1), list("Three", 2), list("Four", 3)],
          },
          {
            type: "rich_text",
            elements: [list("Bordered", 0, 1), list("Bordered, nested", 1, 1)],
          },
        ],
      });
      const items = await page.$$eval(".sbk-rich-list__item", (els) =>
        els.map((el) => {
          const block = el.closest(".sbk-rich-text")!.getBoundingClientRect().left;
          return [el.firstChild!.textContent, Math.round(el.getBoundingClientRect().left - block)];
        }),
      );
      expect(items).toEqual([
        ["One", 20],
        ["Two", 48],
        ["Three", 76],
        ["Four", 104],
        ["Bordered", 31],
        ["Bordered, nested", 59],
      ]);
    });
  });

  // extra/fidelity/rich-text-rich-text-list/borders: how far Slack's items stand from the block's
  // left, and which lists share a quote bar.
  describe("lists with a border", () => {
    it("indents bordered lists of either style 11px and leaves the others outside the bar", async () => {
      const page = await harness.open(
        await fixture("extra/fidelity/rich-text-rich-text-list/borders"),
      );
      const items = await page.$$eval(".sbk-rich-list__item", (els) => {
        const bars = [...document.querySelectorAll("blockquote")];
        return els.map((el) => {
          const block = el.closest(".sbk-rich-text")!.getBoundingClientRect().left;
          return [
            el.textContent,
            Math.round(el.getBoundingClientRect().left - block),
            bars.indexOf(el.closest("blockquote")!),
          ];
        });
      });
      expect(items).toEqual([
        ["Plain, first", 20, -1],
        ["Plain, second", 20, -1],
        ["Bordered, numbered", 31, 0],
        ["Bordered, bullet", 39, 0],
        ["Bordered, bullet again", 39, 0],
        ["Plain, from its offset", 20, -1],
        ["Bordered bullets alone", 39, 2],
        ["Second bullet", 39, 2],
      ]);
    });
  });

  // extra/fidelity/rich-text-rich-text-list/{nested,borders}: Slack's dot and square are 6.75px across
  // and start 7.625px into the 28px before the text, 9.125px down an item that starts on a whole
  // pixel and 9.625px down one that starts on half a pixel.
  // A second level's ring is as wide, with a 1.125px stroke (many-items, mentions-and-styles).
  describe("bullets", () => {
    it("draws a dot, a ring and a square where Slack does, then starts over", async () => {
      const list = (indent: number) => ({
        type: "rich_text_list",
        style: "bullet",
        indent,
        elements: [{ type: "rich_text_section", elements: [{ type: "text", text: "Item" }] }],
      });
      const page = await harness.open(
        { blocks: [{ type: "rich_text", elements: [0, 1, 2, 3, 4, 5].map(list) }] },
        { scale: 8 },
      );
      const { PNG } = await import("pngjs");
      const clip = { x: 0, y: 0, width: 200, height: 200 };
      const png = PNG.sync.read(await page.screenshot({ clip }));
      const items = await page.$$eval(".sbk-rich-list__item", (els) =>
        els.map((el) => [el.getBoundingClientRect().x - 28, el.getBoundingClientRect().y] as const),
      );
      expect(items.length).toBe(6);
      for (const [i, [x, y]] of items.entries()) {
        const ink = (px: number, py: number) =>
          png.data[((y * 8 + py) * png.width + x * 8 + px) * 4]! < 150;
        /** Where the ink starts and stops along a row, in pixels from the slot's left. */
        const edges = (py: number) =>
          Array.from({ length: 26 * 8 }, (_, px) => px + 1)
            .filter((px) => ink(px, py) !== ink(px - 1, py))
            .map((px) => px / 8);
        const rows = Array.from({ length: 22 * 8 }, (_, py) => py).filter(
          (py) => edges(py).length > 0,
        );
        const [top, bottom] = [rows[0]!, rows.at(-1)! + 1];
        const start = y % 1 === 0 ? 9.125 : 9.625;
        // A dot's and a ring's top row is short, a square's nearly as wide as the square.
        const [middle, first] = [
          [[7.625, 14.375], 1.25],
          [[7.625, 8.75, 13.25, 14.375], 1.25],
          [[7.625, 14.375], 5.25],
        ][i % 3] as [number[], number];
        const drawn = edges(Math.round((top + bottom) / 2));
        expect(drawn.length).toBe(middle.length);
        const [left, right] = edges(top);
        const across = drawn.map((v, k) => Math.abs(v - middle[k]!));
        expect(Math.max(...across)).toBeLessThanOrEqual(0.13);
        // The references are Chromium's. The other engines round a line's place in their own way.
        expect(Math.abs(top / 8 - start)).toBeLessThanOrEqual(engine === "chromium" ? 0.13 : 1);
        expect(Math.abs((bottom - top) / 8 - 6.75)).toBeLessThanOrEqual(0.13);
        expect(Math.abs(right! - left! - first)).toBeLessThan(1);
      }
    });

    // extra/fidelity/rich-text-input/mixed
    it("draws the editor's dot as wide as a message's, 18.375px left of the text", async () => {
      const list = {
        type: "rich_text_list",
        style: "bullet",
        elements: [{ type: "rich_text_section", elements: [{ type: "text", text: "Item" }] }],
      };
      const page = await harness.open(
        {
          view: {
            type: "modal",
            title: { type: "plain_text", text: "Notes" },
            blocks: [
              {
                type: "input",
                label: { type: "plain_text", text: "Note" },
                element: {
                  type: "rich_text_input",
                  action_id: "note",
                  initial_value: { type: "rich_text", elements: [list] },
                },
              },
            ],
          },
        },
        { scale: 8 },
      );
      const { PNG } = await import("pngjs");
      const item = await page.$eval(".sbk-rich-text-input__editor li", (el) =>
        el.getBoundingClientRect().toJSON(),
      );
      const clip = { x: item.x - 24, y: item.y, width: 20, height: item.height };
      const png = PNG.sync.read(await page.screenshot({ clip }));
      const inked = Array.from({ length: png.width }, (_, x) => x).filter((x) =>
        Array.from({ length: png.height }, (_, y) => png.data[(y * png.width + x) * 4]!).some(
          (red) => red < 150,
        ),
      );
      const [left, right] = [inked[0]! / 8 - 24, (inked.at(-1)! + 1) / 8 - 24];
      expect(Math.abs(left + 18.375)).toBeLessThanOrEqual(0.13);
      expect(Math.abs(right + 11.625)).toBeLessThanOrEqual(0.13);
    });
  });

  describe("inline code", () => {
    // Every inline code in Slack's references preserves its spaces.
    it("draws each space of a run of them in mrkdwn and in Markdown", async () => {
      const page = await harness.open({
        blocks: [
          { type: "section", text: { type: "mrkdwn", text: "`a b` and `a   b`" } },
          { type: "markdown", text: "`a b` and `a   b`" },
        ],
      });
      const widths = await page
        .locator("code")
        .evaluateAll((codes) => codes.map((code) => code.getBoundingClientRect().width));
      // Two spaces more, of 7.2px each in the 12px monospace font.
      expect(widths.length).toBe(4);
      expect(widths[1]! - widths[0]!).toBeGreaterThan(13);
      expect(widths[3]! - widths[2]!).toBeGreaterThan(13);
    });

    // In mrkdwn Slack then draws no code (extra/fidelity/text-object/code-line-break). No reference has
    // one in a Markdown code span, where a line break is a space (CommonMark 6.1).
    it("shows a line break between backticks as typed in mrkdwn, and as a space in Markdown", async () => {
      const text = "x `aa\nbb` y";
      const page = await harness.open({
        blocks: [
          { type: "section", text: { type: "mrkdwn", text } },
          { type: "markdown", text },
        ],
      });
      expect(await page.locator(".sbk-section .sbk-mrkdwn").innerText()).toBe(text);
      const drawn = await page
        .locator("code")
        .evaluateAll((codes) =>
          codes.map((code) => [(code as HTMLElement).innerText, code.getClientRects().length]),
        );
      expect(drawn).toEqual([["aa bb", 1]]);
    });
  });

  describe("links", () => {
    it("shows the shared focus ring, with 4px corners, and no underline for keyboard focus", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "section",
            text: { type: "mrkdwn", text: "Read <https://example.com|the docs>" },
          },
        ],
      });
      await tabTo(page, ".sbk-link");
      const s = await style(page, ".sbk-link");
      expect(s.outlineStyle).toBe("none");
      expect(s.boxShadow.startsWith(`${BLUE} 0px 0px 0px 1px`)).toBe(true);
      expect(s.textDecorationLine).toBe("none");
      const radius = await page
        .locator(".sbk-link")
        .evaluate((el) => getComputedStyle(el).borderTopLeftRadius);
      expect(radius).toBe("4px");
    });

    // extra/fidelity/rich-text-citation/default: Slack's citation chip darkens on a blue tint,
    // brighter text in the dark theme.
    for (const [theme, text] of [
      ["light", "rgb(11, 76, 140)"],
      ["dark", "rgb(64, 179, 228)"],
    ] as const) {
      it(`tints a citation under the pointer in the ${theme} theme`, async () => {
        const page = await harness.open({
          ...(await fixture("extra/fidelity/rich-text-citation/default")),
          theme,
        });
        await page.hover(".sbk-rich-text__citation");
        await settle(page);
        const s = await style(page, ".sbk-rich-text__citation");
        expect([s.color, s.backgroundColor]).toEqual([text, "rgba(29, 155, 209, 0.2)"]);
      });

      // extra/fidelity/rich-text-canvas/default@hover-entity-1, rich-text-list-record the same,
      // rich-text-work-object-mention@hover-link-1: an entity pill takes the citation's colors.
      for (const name of ["canvas", "list-record", "work-object-mention"]) {
        it(`tints a ${name} pill under the pointer in the ${theme} theme`, async () => {
          const page = await harness.open({
            ...(await fixture(`extra/fidelity/rich-text-${name}/default`)),
            theme,
          });
          await page.hover(".sbk-rich-text__slug");
          await settle(page);
          const s = await style(page, ".sbk-rich-text__slug");
          expect([s.color, s.backgroundColor]).toEqual([text, "rgba(29, 155, 209, 0.2)"]);
        });
      }
    }

    // extra/fidelity/rich-text-message-mention/default@hover-entity-1: a pill the viewer can't
    // open keeps its gray under the pointer.
    it("leaves a grayed pill as it is under the pointer", async () => {
      const page = await harness.open(
        await fixture("extra/fidelity/rich-text-message-mention/default"),
      );
      const pill = ".sbk-rich-text__slug--disabled";
      const rest = await style(page, pill);
      expect([rest.color, rest.backgroundColor]).toEqual([
        "rgb(29, 28, 29)",
        "rgba(29, 28, 29, 0.06)",
      ]);
      await page.hover(pill);
      await settle(page);
      const hovered = await style(page, pill);
      expect([hovered.color, hovered.backgroundColor]).toEqual([rest.color, rest.backgroundColor]);
    });
  });

  // extra/fidelity/rich-text-citation/known-types, light and dark
  describe("citations of an app, a message and a memory", () => {
    for (const [theme, tint, blue, gray, text] of [
      ["light", "rgba(54, 197, 240, 0.13)", "rgb(18, 100, 163)", "rgba(29, 28, 29, 0.06)", TEXT],
      [
        "dark",
        "rgba(3, 102, 150, 0.25)",
        "rgb(43, 165, 206)",
        "rgba(232, 232, 232, 0.06)",
        "rgb(248, 248, 248)",
      ],
    ] as const) {
      it(`have Slack's sizes and colors in ${theme}`, async () => {
        const page = await harness.open({
          ...(await fixture("extra/fidelity/rich-text-citation/known-types")),
          theme,
        });
        await settle(page);
        const chips = () =>
          page.$$eval(".sbk-rich-text__citation", (els) =>
            els.slice(0, 3).map((el) => {
              const chip = getComputedStyle(el);
              const { width, height } = el.getBoundingClientRect();
              // Without its texts, whose widths depend on the system's hinting.
              const range = document.createRange();
              const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
              let room = width;
              while (texts.nextNode()) {
                if (texts.currentNode.parentElement!.closest(".sbk-visually-hidden")) continue;
                range.selectNodeContents(texts.currentNode);
                room -= range.getBoundingClientRect().width;
              }
              return [Math.round(room), height, chip.backgroundColor, chip.color];
            }),
          );
        expect(await chips()).toEqual([
          [20, 20, tint, blue],
          [12, 20, tint, blue],
          [8, 20, tint, blue],
        ]);
        const icon = await page
          .locator(".sbk-rich-text__citation img")
          .evaluate((el) => [el.clientWidth, el.clientHeight, getComputedStyle(el).borderRadius]);
        expect(icon).toEqual([12, 12, "4px"]);

        // known-types@hover-link-2: under the pointer a message turns out to be one we can't open.
        await page.locator(".sbk-rich-text__citation").nth(1).hover();
        await page.waitForSelector(".sbk-hover-card--message");
        expect((await chips())[1]).toEqual([28, 20, gray, text]);
      });
    }

    // A browser paints a line under one device pixel lighter than its color, so an ordinary screen
    // needs a thicker one than the drawing's own, a little lower, and a sharper screen doesn't.
    it.each([
      [1, 1, 0.009],
      [2, 1.8, -0.024],
    ])(
      "draw a message's trash can at %ix with a line of %d device pixels",
      async (scale, line, down) => {
        const page = await harness.open(
          await fixture("extra/fidelity/rich-text-citation/known-types"),
          { scale },
        );
        await page.locator(".sbk-rich-text__citation").nth(1).hover();
        const drawn = await page.getByRole("img", { name: "Deleted message" }).evaluate((svg) => {
          const shape = svg.querySelector("path")!;
          const { a, f } = shape.getScreenCTM()!;
          return {
            line: parseFloat(getComputedStyle(shape).strokeWidth) * a * devicePixelRatio,
            down: f - svg.getBoundingClientRect().y,
          };
        });
        expect(drawn.line).toBeCloseTo(line, 2);
        expect(Math.abs(drawn.down - down)).toBeLessThan(0.002);
      },
    );
  });

  // extra/rich-text/more-styles, light and dark
  describe("a truncated link", () => {
    for (const [theme, tint, blue] of [
      ["light", "rgba(54, 197, 240, 0.13)", "rgb(18, 100, 163)"],
      ["dark", "rgba(3, 102, 150, 0.25)", "rgb(43, 165, 206)"],
    ] as const) {
      it(`is Slack's blue chip with a link icon in ${theme}`, async () => {
        const link = { type: "link", url: "https://example.com", text: "A page", truncated: true };
        const page = await harness.open({
          theme,
          blocks: [
            { type: "rich_text", elements: [{ type: "rich_text_section", elements: [link] }] },
          ],
        });
        const look = await page.locator(".sbk-rich-text__slug").evaluate((chip) => {
          const of = (el: Element) => getComputedStyle(el);
          const text = of(chip.querySelector("a")!);
          const icon = of(chip.querySelector("svg")!);
          return {
            chip: [of(chip).backgroundColor, of(chip).padding, of(chip).borderRadius],
            text: [text.color, text.textDecorationLine],
            icon: [icon.color, icon.width, icon.marginRight],
          };
        });
        expect(look).toEqual({
          chip: [tint, "1px 2px", "2px"],
          text: [blue, "none"],
          icon: [blue, "15px", "4px"],
        });
      });
    }
  });

  // Measured in Block Kit Builder, 25 December 2026 (extra/fidelity/rich-text-citation/default).
  describe("the card of a citation", () => {
    const CHIP = ".sbk-rich-text__citation";
    const CARD = ".sbk-citation-card";
    const box = (page: Page, selector: string) =>
      page.$eval(selector, (el) => {
        const { top, bottom, left, right, width } = el.getBoundingClientRect();
        return { top, bottom, left, right, width };
      });
    /** Opens the card of a citation moved to `at` in the window. */
    const openAt = async (at: { top?: number; left?: number; right?: number }) => {
      const page = await harness.open(await fixture("extra/fidelity/rich-text-citation/default"));
      await page.$eval(
        CHIP,
        (el, to) => {
          const now = el.getBoundingClientRect();
          const root = document.getElementById("root")!;
          root.style.position = "relative";
          const top = to.top === undefined ? 200 - now.top : to.top - now.top;
          const left =
            to.left !== undefined
              ? to.left - now.left
              : to.right !== undefined
                ? innerWidth - to.right - now.right
                : 0;
          root.style.top = `${top}px`;
          root.style.left = `${left}px`;
        },
        at,
      );
      await page.hover(CHIP);
      await page.waitForSelector(CARD);
      await settle(page);
      return { page, chip: await box(page, CHIP), card: await box(page, CARD) };
    };

    it("is above the citation down to 10px from the top of the window, else below it", async () => {
      const above = await openAt({ top: 120 });
      expect(Math.round(above.card.top)).toBe(10);
      expect(Math.round(above.chip.top - above.card.bottom)).toBe(11);
      const below = await openAt({ top: 118 });
      // The other engines end the citation on a fraction of a pixel.
      const gap = Math.round(below.card.top - below.chip.bottom);
      expect(Math.abs(gap - 11)).toBeLessThanOrEqual(engine === "chromium" ? 0 : 1);
    });

    it("is centered on the citation", async () => {
      const { chip, card } = await openAt({ left: 300 });
      const middle = (chip.left + chip.right) / 2;
      expect(Math.abs((card.left + card.right) / 2 - middle)).toBeLessThanOrEqual(1);
    });

    // Not measured: the Builder can't bring a citation to either side of the window.
    it("stays inside the window at the left and right edge", async () => {
      expect((await openAt({ left: 5 })).card.left).toBe(8);
      const { page, card } = await openAt({ right: 5 });
      expect(await page.evaluate(() => document.documentElement.clientWidth)).toBe(card.right + 8);
    });

    it("cuts the title after two lines and the snippet after three", async () => {
      const page = await harness.open(await fixture("extra/fidelity/rich-text-citation/cards"));
      const height = async (chip: number, line: string) => {
        await page.mouse.move(0, 0);
        await page.waitForSelector(CARD, { state: "detached" });
        await page.locator(CHIP).nth(chip).hover();
        await page.waitForSelector(CARD);
        return page.$eval(`${CARD}__${line}`, (el) => el.getBoundingClientRect().height);
      };
      expect(await height(0, "title")).toBe(45);
      expect(await height(1, "snippet")).toBe(67.5);
    });

    it("fades in, and closes on Escape or a click on the citation", async () => {
      const { page } = await openAt({});
      expect(await page.$eval(CARD, (el) => getComputedStyle(el).animationDuration)).toBe("0.08s");
      await page.keyboard.press("Escape");
      expect(await page.locator(CARD).count()).toBe(0);
      const again = await openAt({});
      await again.page.$eval(CHIP, (el) =>
        el.addEventListener("click", (event) => event.preventDefault()),
      );
      await again.page.click(CHIP);
      expect(await again.page.locator(CARD).count()).toBe(0);
    });

    it("doesn't open with the keyboard focus", async () => {
      const page = await harness.open(await fixture("extra/fidelity/rich-text-citation/default"));
      await tabTo(page, CHIP);
      await page.waitForTimeout(600);
      expect(await page.locator(CARD).count()).toBe(0);
    });

    // extra/fidelity/rich-text-citation/default@focus-link-1
    it("keeps the citation's 2px corners inside the focus ring", async () => {
      const page = await harness.open(await fixture("extra/fidelity/rich-text-citation/default"));
      await tabTo(page, CHIP);
      const s = await style(page, CHIP);
      expect(s.boxShadow.startsWith(`${BLUE} 0px 0px 0px 1px`)).toBe(true);
      const radius = await page
        .locator(CHIP)
        .evaluate((el) => getComputedStyle(el).borderTopLeftRadius);
      expect(radius).toBe("2px");
    });
  });

  // Measured from Block Kit Builder's dark references (the @dark captures): Slack draws message
  // text a little softer (#d1d2d3) than cards, charts, data tables, container titles and alerts
  // (#f8f8f8), and secondary text (timestamp, context, image titles, video bylines) in #ababad.
  // Light values are the ones the light references already match.
  // Block Kit Builder, 6 December 2026: a modal's title is #f8f8f8 in the dark theme, lighter than
  // its body text, like the sender name (contexts/external_select/modal-input@dark).
  for (const [theme, color] of [
    ["light", "rgb(29, 28, 29)"],
    ["dark", "rgb(248, 248, 248)"],
  ] as const) {
    it(`colours a modal's title in ${theme}`, async () => {
      const page = await harness.open({
        view: { type: "modal", title: plain("Title"), blocks: [] },
        theme,
      });
      expect(
        await page.locator(".sbk-modal__title").evaluate((el) => getComputedStyle(el).color),
      ).toBe(color);
    });
  }

  describe("text colours in both themes", () => {
    /** The computed `color` (or another property) of the first match, after transitions. */
    const prop = (page: Page, selector: string, name = "color") =>
      page
        .locator(selector)
        .first()
        .evaluate((el, n) => getComputedStyle(el).getPropertyValue(n), name);
    const open = async (name: string, theme: "light" | "dark") =>
      harness.open({ ...(await fixture(name)), theme });

    const CASES: {
      what: string;
      fixture: string;
      selector: string;
      property?: string;
      light: string;
      dark: string;
    }[] = [
      {
        what: "message body text",
        fixture: "catalog/section/plain-text",
        selector: ".sbk-section__text",
        light: "rgb(29, 28, 29)",
        dark: "rgb(209, 210, 211)",
      },
      {
        what: "the sender name",
        fixture: "catalog/section/plain-text",
        selector: ".sbk-message__sender",
        light: "rgb(29, 28, 29)",
        dark: "rgb(248, 248, 248)",
      },
      {
        what: "the timestamp",
        fixture: "catalog/section/plain-text",
        selector: ".sbk-message__time",
        light: "rgb(97, 96, 97)",
        dark: "rgb(171, 171, 173)",
      },
      {
        what: "context text",
        fixture: "catalog/structure/plain-text",
        selector: ".sbk-context",
        light: "rgb(97, 96, 97)",
        dark: "rgb(171, 171, 173)",
      },
      {
        what: "an input label",
        fixture: "catalog/input/plain-text-input",
        selector: ".sbk-input__label",
        light: "rgb(29, 28, 29)",
        dark: "rgb(209, 210, 211)",
      },
      {
        what: "a card title",
        fixture: "catalog/card-and-carousel/card",
        selector: ".sbk-card__title",
        light: "rgb(29, 28, 29)",
        dark: "rgb(248, 248, 248)",
      },
      {
        what: "a card body",
        fixture: "catalog/card-and-carousel/card",
        selector: ".sbk-card__body .sbk-mrkdwn",
        light: "rgb(29, 28, 29)",
        dark: "rgb(248, 248, 248)",
      },
      {
        what: "a card subtitle",
        fixture: "catalog/card-and-carousel/card",
        selector: ".sbk-card__subtitle",
        light: "rgb(94, 93, 96)",
        dark: "rgb(154, 155, 158)",
      },
      {
        what: "a container title",
        fixture: "catalog/container/full-width",
        selector: ".sbk-container__title",
        light: "rgb(29, 28, 29)",
        dark: "rgb(248, 248, 248)",
      },
      {
        what: "a chart title",
        fixture: "catalog/data-visualization/bar-single-series",
        selector: ".sbk-dataviz__title",
        light: "rgb(29, 28, 29)",
        dark: "rgb(248, 248, 248)",
      },
      {
        what: "a data table cell",
        fixture: "catalog/table/paginated-data-table",
        selector: ".sbk-data-table__cell",
        light: "rgb(29, 28, 29)",
        dark: "rgb(248, 248, 248)",
      },
      {
        what: "the active page button",
        fixture: "catalog/table/paginated-data-table",
        selector: ".sbk-data-table__page-btn--active",
        property: "background-color",
        light: "rgb(0, 122, 90)",
        dark: "rgb(23, 126, 86)",
      },
      {
        what: "a video's provider separator",
        fixture: "extra/media/video",
        selector: ".sbk-video__separator",
        light: "rgb(94, 93, 96)",
        dark: "rgb(154, 155, 158)",
      },
      {
        what: "a multi-select's placeholder in an input block",
        fixture: "catalog/input/multi-static-select",
        selector: ".sbk-input__element .sbk-select__placeholder",
        light: "rgb(94, 93, 96)",
        dark: "rgb(154, 155, 158)",
      },
      {
        what: "the unrenderable-block message",
        fixture: "catalog/container/with-callout",
        selector: ".sbk-block-error__message",
        light: "rgb(94, 93, 96)",
        dark: "rgb(154, 155, 158)",
      },
    ];

    for (const theme of ["light", "dark"] as const) {
      for (const c of CASES) {
        it(`colours ${c.what} in ${theme}`, async () => {
          const page = await open(c.fixture, theme);
          await settle(page);
          expect(await prop(page, c.selector, c.property)).toBe(c[theme]);
        });
      }
    }

    // extra/fidelity/data-table/filter-mentions@loaded and extra/fidelity/task-card/long-rich@opened
    for (const [theme, tint] of [
      ["light", "rgba(54, 197, 240, 0.13)"],
      ["dark", "rgba(3, 102, 150, 0.25)"],
    ] as const) {
      it(`draws a member mention as a chip with 2px corners in ${theme}`, async () => {
        const page = await harness.open({
          theme,
          users: { U0123456789: "Ada Lovelace" },
          blocks: [{ type: "section", text: { type: "mrkdwn", text: "Ask <@U0123456789>" } }],
        });
        await settle(page);
        const look = ["background-color", "padding", "border-radius"].map((property) =>
          prop(page, ".sbk-mention", property),
        );
        expect(await Promise.all(look)).toEqual([tint, "1px 2px", "2px"]);
      });
    }

    it("draws a private channel mention in Slack's dark grey on its dark tint", async () => {
      const page = await harness.open({
        theme: "dark",
        blocks: [{ type: "section", text: { type: "mrkdwn", text: "See <#C0PRIVATE>" } }],
      });
      await settle(page);
      expect([
        await prop(page, ".sbk-mention--private"),
        await prop(page, ".sbk-mention--private", "background-color"),
      ]).toEqual(["rgba(232, 232, 232, 0.7)", "rgba(232, 232, 232, 0.13)"]);
    });

    // extra/input/more-selects@dark: a channel the app can't resolve becomes a "Private channel"
    // pill, which Slack tints with the same light grey as the private channel mention.
    it("draws a select's private channel pill on Slack's dark tint", async () => {
      const page = await harness.open({
        theme: "dark",
        blocks: [
          {
            type: "actions",
            elements: [
              {
                type: "multi_channels_select",
                action_id: "c",
                initial_channels: ["C0PRIVATE"],
              },
            ],
          },
        ],
      });
      await settle(page);
      expect([
        await prop(page, ".sbk-select__missing-channel"),
        await prop(page, ".sbk-select__missing-channel", "background-color"),
      ]).toEqual(["rgba(232, 232, 232, 0.7)", "rgba(232, 232, 232, 0.13)"]);
    });

    // extra/input/more-selects@dark: Slack's p-block_kit_max_selected_items__info is the
    // secondary text colour of the theme.
    it("writes a multi-select's item limit hint in dark's secondary grey", async () => {
      const page = await harness.open({
        theme: "dark",
        blocks: [
          {
            type: "input",
            label: { type: "plain_text", text: "Pick" },
            element: {
              type: "multi_static_select",
              action_id: "m",
              max_selected_items: 3,
              options: [{ text: { type: "plain_text", text: "One" }, value: "1" }],
            },
          },
        ],
      });
      await settle(page);
      expect(await prop(page, ".sbk-select__max-info")).toBe("rgb(185, 186, 189)");
    });

    // An input block's radio group ends with the last option's own 8px margin, as in Slack:
    // catalog/input/radio-buttons is 158px tall in both themes, like the checkboxes beside it.
    it("adds no extra space below a radio group in an input block", async () => {
      const page = await open("catalog/input/radio-buttons", "light");
      const gap = await page.evaluate(() => {
        const group = document.querySelector(".sbk-radio-buttons")!.getBoundingClientRect();
        const block = document.querySelector(".sbk-block")!.getBoundingClientRect();
        return Math.round(block.bottom - group.bottom);
      });
      expect(gap).toBe(0);
    });
  });

  // Measured in Block Kit Builder's references (catalog/input/datepicker@open+dark,
  // catalog/section/multi-static-select@dialog+dark, message/mrkdwn@dark,
  // extra/modal/form@open+dark): dark-mode text the earlier passes left on the wrong token.
  describe("leftover text colours in both themes", () => {
    const WANT = {
      light: { clear: TEXT, title: TEXT, here: TEXT, selected: "rgb(18, 100, 163)" },
      dark: {
        clear: "rgb(209, 210, 211)",
        title: "rgb(209, 210, 211)",
        here: "rgb(222, 167, 0)",
        selected: "rgb(43, 165, 206)",
      },
    } as const;
    const colour = (page: Page, selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((el) => getComputedStyle(el).color);

    for (const theme of ["light", "dark"] as const) {
      const want = WANT[theme];
      describe(theme, () => {
        it("writes the calendar's Clear selection in Slack's body text colour", async () => {
          const page = await harness.open({
            theme,
            blocks: [
              {
                type: "input",
                label: plain("Due"),
                element: { type: "datepicker", action_id: "d", initial_date: "1990-04-28" },
              },
            ],
          });
          await page.click(".sbk-datepicker__input");
          await settle(page);
          expect(await colour(page, ".sbk-calendar__clear")).toBe(want.clear);
        });

        it("titles the selection dialog in Slack's body text colour", async () => {
          const page = await harness.open({
            theme,
            blocks: [
              {
                type: "section",
                text: plain("Pick"),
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
          expect(await colour(page, ".sbk-select-dialog__title")).toBe(want.title);
        });

        it("writes @here in Slack's broadcast colour", async () => {
          const page = await harness.open({
            theme,
            blocks: [{ type: "section", text: { type: "mrkdwn", text: "Hi <!here>" } }],
          });
          expect(await colour(page, ".sbk-mention--broadcast")).toBe(want.here);
        });

        it("marks the chosen option of an open list in Slack's selected colour", async () => {
          const page = await harness.open({
            theme,
            blocks: [
              {
                type: "actions",
                elements: [
                  {
                    type: "static_select",
                    action_id: "s",
                    options: [option("High"), option("Medium"), option("Low")],
                    initial_option: option("Medium"),
                  },
                ],
              },
            ],
          });
          await page.click(".sbk-select__control");
          await settle(page);
          expect(await colour(page, '.sbk-select__option[aria-selected="true"]')).toBe(
            want.selected,
          );
        });
      });
    }
  });

  // Slack's c-missing_text--non-existent, as extra/fidelity/rich-text-rich-text-list/many-items
  // (and its @dark) computes it once the Builder's lookup settles: an empty 120 x 8 outline sitting
  // on the baseline, in the quote bar's grey (#ddd, #35373b in dark).
  // extra/fidelity/rich-text-rich-text-list/many-items and its @dark reference.
  describe("color swatches", () => {
    for (const [theme, border] of [
      ["light", "rgb(97, 96, 97)"],
      ["dark", "rgb(171, 171, 173)"],
    ] as const) {
      it(`stands on the text's baseline in Slack's gray border (${theme})`, async () => {
        const page = await harness.open({
          blocks: [
            {
              type: "rich_text",
              elements: [
                { type: "rich_text_section", elements: [{ type: "color", value: "#1264a3" }] },
              ],
            },
          ],
          theme,
        });
        const swatch = await page.locator(".sbk-rich-text__color-swatch").evaluate((el) => {
          // An empty inline block stands with its bottom edge on the baseline.
          const mark = document.createElement("span");
          mark.style.display = "inline-block";
          el.after(mark);
          const below = el.getBoundingClientRect().bottom - mark.getBoundingClientRect().bottom;
          mark.remove();
          return {
            below: Math.round(below * 100) / 100,
            border: getComputedStyle(el).borderTopColor,
          };
        });
        expect(swatch).toEqual({ below: 1, border });
      });
    }
  });

  // extra/rich-text/more-styles, light and dark
  describe("client_highlight", () => {
    for (const [theme, tint, text, link] of [
      ["light", "rgba(255, 198, 0, 0.18)", "rgb(29, 28, 29)", "rgb(18, 100, 163)"],
      ["dark", "rgba(160, 115, 0, 0.18)", "rgb(222, 167, 0)", "rgb(43, 165, 206)"],
    ] as const) {
      it(`has Slack's yellow behind it, and none of a mention's own tint, in ${theme}`, async () => {
        const highlighted = { client_highlight: true };
        const page = await harness.open({
          theme,
          users: { U0123456789: "Ada Lovelace" },
          blocks: [
            {
              type: "rich_text",
              elements: [
                {
                  type: "rich_text_section",
                  elements: [
                    { type: "text", text: "Text", style: highlighted },
                    { type: "link", url: "https://example.com", text: "link", style: highlighted },
                    { type: "user", user_id: "U0123456789", style: highlighted },
                    { type: "broadcast", range: "here", style: highlighted },
                  ],
                },
              ],
            },
          ],
        });
        await settle(page);
        const looks = await page.$$eval(
          ".sbk-rich-text__highlight, .sbk-rich-text__highlight :is(.sbk-link, .sbk-mention, .sbk-mention--broadcast)",
          (els) =>
            els.map((el) => {
              const { backgroundColor, color } = getComputedStyle(el);
              return [backgroundColor, color];
            }),
        );
        const none = "rgba(0, 0, 0, 0)";
        expect(looks).toEqual([
          [tint, text],
          [tint, text],
          [none, link],
          [tint, text],
          [none, link],
          [tint, text],
          [none, text],
        ]);
        const mention = ".sbk-rich-text__highlight .sbk-mention";
        await page.hover(mention);
        await settle(page);
        expect((await style(page, mention)).backgroundColor).toBe(none);
      });
    }
  });

  describe("unknown mentions in both themes", () => {
    const WANT = {
      light: { border: "rgb(221, 221, 221)" },
      dark: { border: "rgb(53, 55, 59)" },
    } as const;
    const outline = (page: Page, selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((el) => {
          const c = getComputedStyle(el);
          return {
            display: c.display,
            width: c.width,
            height: c.height,
            verticalAlign: c.verticalAlign,
            border: `${c.borderTopWidth} ${c.borderTopStyle} ${c.borderTopColor}`,
            borderRadius: c.borderTopLeftRadius,
            background: c.backgroundColor,
          };
        });
    const section = (element: unknown) => ({
      type: "rich_text",
      elements: [
        { type: "rich_text_section", elements: [{ type: "text", text: "Hey " }, element] },
      ],
    });

    const drawn = (theme: "light" | "dark") => ({
      display: "inline-block",
      width: "120px",
      height: "8px",
      verticalAlign: "baseline",
      border: `1px solid ${WANT[theme].border}`,
      borderRadius: "1000px",
      background: "rgba(0, 0, 0, 0)",
    });

    for (const theme of ["light", "dark"] as const) {
      describe(theme, () => {
        it("outlines a user the resolver doesn't know", async () => {
          const page = await harness.open({
            theme,
            users: {},
            blocks: [section({ type: "user", user_id: "U0123456789" })],
          });
          expect(await outline(page, ".sbk-mention--missing")).toEqual(drawn(theme));
        });

        it("outlines a user group it can't resolve", async () => {
          const page = await harness.open({
            theme,
            blocks: [section({ type: "usergroup", usergroup_id: "S0123456789" })],
          });
          expect(await outline(page, ".sbk-mention--missing")).toEqual(drawn(theme));
        });
      });
    }
  });

  // Slack's texts sit in `dir="auto"` spans (packages/block-kit/src/textDirection.test.tsx holds
  // ours to its list). What that draws is the browser's; no reference has right-to-left text in one.
  // extra/rich-text/more-styles, light and dark
  describe("a mention of a user an LLM made up", () => {
    for (const [theme, tint, gray] of [
      ["light", "rgb(234, 234, 234)", "rgb(94, 93, 96)"],
      ["dark", "rgb(33, 36, 40)", "rgb(154, 155, 158)"],
    ] as const) {
      it(`is Slack's gray chip with a warning sign in ${theme}`, async () => {
        const user = { type: "user", user_id: "U0123456789", from_llm: true };
        const page = await harness.open({
          theme,
          users: { U0000000000: "Ada Lovelace" },
          blocks: [
            { type: "rich_text", elements: [{ type: "rich_text_section", elements: [user] }] },
          ],
        });
        const look = await page.locator(".sbk-mention--not-found").evaluate((el) => {
          const chip = getComputedStyle(el);
          const icon = getComputedStyle(el.querySelector("svg")!);
          return [chip.backgroundColor, chip.color, chip.padding, icon.width, icon.color];
        });
        expect(look).toEqual([tint, gray, "1px 2px", "15px", gray]);
      });
    }
  });

  describe("right-to-left text on a left-to-right page", () => {
    const HEBREW = "שלום Ada, מה שלומך?";
    /** Where one character of the text in `selector` is drawn, and the box it is in. */
    const drawn = (page: Page, selector: string, character: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((el, character) => {
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          let node = walker.nextNode()!;
          while (!node.textContent!.includes(character)) node = walker.nextNode()!;
          const range = document.createRange();
          const at = node.textContent!.indexOf(character);
          range.setStart(node, at);
          range.setEnd(node, at + 1);
          return { x: range.getBoundingClientRect().x, box: el.getBoundingClientRect().x };
        }, character);

    for (const type of ["plain_text", "mrkdwn"]) {
      it(`ends a ${type} sentence at the left, where the text still starts`, async () => {
        const page = await harness.open({
          blocks: [{ type: "section", text: { type, text: HEBREW } }],
        });
        const [end, name, start] = await Promise.all(
          ["?", "A", "ש"].map((c) => drawn(page, ".sbk-section__text", c)),
        );
        // The line stays at the left edge, its last character first, and its parts run leftwards.
        expect(end!.x - end!.box).toBeLessThan(3);
        expect(name!.x).toBeGreaterThan(end!.x);
        expect(start!.x).toBeGreaterThan(name!.x);
      });
    }

    it("keeps an English sentence next to a Hebrew one as it is", async () => {
      const page = await harness.open({
        blocks: [{ type: "context", elements: [plain(HEBREW), plain("Hi Ada!")] }],
      });
      const second = ".sbk-context > :nth-child(2)";
      const [first, last] = [await drawn(page, second, "H"), await drawn(page, second, "!")];
      expect(last.x).toBeGreaterThan(first.x);
    });

    it("copies the text without marks, and names a button by it alone", async () => {
      const page = await harness.open({
        blocks: [
          { type: "section", text: plain(HEBREW) },
          {
            type: "actions",
            elements: [{ type: "button", action_id: "a", text: plain(HEBREW) }],
          },
        ],
      });
      const copied = await page.locator(".sbk-section__text").evaluate((el) => {
        getSelection()!.selectAllChildren(el);
        return String(getSelection()).trim();
      });
      expect(copied).toBe(HEBREW);
      expect(await page.getByRole("button", { name: HEBREW, exact: true }).count()).toBe(1);
    });
  });

  // extra/fidelity/auth-provider/long-content
  describe("an auth provider's cut-off texts", () => {
    const tooltip = (page: Page) => page.getByRole("tooltip");

    it("show whole in a tooltip, and only when they are cut off", async () => {
      const view = (await fixture("extra/fidelity/auth-provider/long-content")) as Mount["view"];
      const [long] = view!.blocks as Record<string, unknown>[];
      const short = {
        ...long,
        value: "short",
        name: plain("Tracker"),
        description: plain("Tickets."),
      };
      const page = await harness.open({ view: { type: "home", blocks: [long, short] } });

      await page.locator(".sbk-auth-provider__name").first().hover();
      await tooltip(page).waitFor();
      expect(await tooltip(page).textContent()).toBe(
        "Example Tracker for the whole engineering organization and its partners",
      );
      await page.locator(".sbk-auth-provider__description").first().hover();
      await page.waitForFunction(() =>
        document.querySelector('[role="tooltip"]')?.textContent?.startsWith("See the tickets"),
      );

      await page.locator(".sbk-auth-provider__name").last().hover();
      await page.waitForTimeout(600);
      expect(await tooltip(page).count()).toBe(0);
    });

    it("follow the size and the text of a name while the pointer is on it", async () => {
      const show = (name: string) => ({
        view: { type: "home", blocks: [{ type: "auth_provider", value: "a", name: plain(name) }] },
      });
      const long = "Example Tracker for the whole company";
      const page = await harness.open(show(long), { viewport: { width: 400, height: 700 } });
      const name = page.locator(".sbk-auth-provider__name");
      await name.hover();
      await tooltip(page).waitFor();

      // It fits, and is cut off again after the pointer left.
      await page.setViewportSize({ width: 800, height: 700 });
      await tooltip(page).waitFor({ state: "detached" });
      await page.mouse.move(5, 600);
      await page.setViewportSize({ width: 400, height: 700 });
      await page.waitForTimeout(600);
      expect(await tooltip(page).count()).toBe(0);

      // A longer name in the open tooltip leaves the name itself in sight.
      await name.hover();
      await tooltip(page).waitFor();
      await page.evaluate((mount) => window.mountBlockKit(mount), show(`${long}, `.repeat(6)));
      await page.waitForFunction(
        () => (document.querySelector('[role="tooltip"]')?.textContent?.length ?? 0) > 200,
      );
      await settle(page);
      const tip = (await tooltip(page).boundingBox())!;
      const box = (await name.boundingBox())!;
      expect(tip.y + tip.height <= box.y || tip.y >= box.y + box.height).toBe(true);
    });
  });
});
