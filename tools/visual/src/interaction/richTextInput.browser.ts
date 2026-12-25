// Interaction tests, run in every engine: see helpers.ts.
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Page } from "playwright";
import { type Mount, settle } from "./harness";
import { CONTENT_SEC, fixture, inEachEngine, plain, style } from "./helpers";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

inEachEngine((_engine, harness) => {
  describe("rich text input", () => {
    const composer: Mount = {
      view: {
        type: "modal",
        title: plain("New entry"),
        blocks: [
          {
            type: "input",
            block_id: "summary",
            label: plain("Summary"),
            element: {
              type: "rich_text_input",
              action_id: "a",
              placeholder: plain("Write something"),
            },
          },
        ],
      },
    };
    const TOOL = ".sbk-rich-text-input__tool";
    const AA = ".sbk-rich-text-input__action--formatting";

    // The style isolation in base.css reverts every property, and WebKit makes `contenteditable`
    // editable through `-webkit-user-modify`, which `revert` would undo.
    it("takes focus and the text typed into it", async () => {
      const page = await harness.open(composer);
      const editor = page.locator(".sbk-rich-text-input__editor");
      await editor.click();
      await page.keyboard.type("Hello");
      expect(await editor.textContent()).toBe("Hello");
    });

    // extra/fidelity/rich-text-input/initial-value: Slack's editor sets the "ti" of "Initial" as two
    // letters, a little wider than the ligature its messages use.
    it("sets no ligatures in the editor", async () => {
      const page = await harness.open(
        await fixture("extra/fidelity/rich-text-input/initial-value"),
      );
      const ligatures = await page
        .locator(".sbk-rich-text-input__editor")
        .evaluate((el) => getComputedStyle(el).fontVariantLigatures);
      expect(ligatures).toBe("none");
    });

    it("dims the formatting buttons until the editor has focus", async () => {
      const page = await harness.open(composer);
      await settle(page);
      expect((await style(page, TOOL)).opacity).toBe("0.3");
      await page.click(".sbk-rich-text-input__editor");
      await settle(page);
      expect((await style(page, TOOL)).opacity).toBe("1");
    });

    it("hides and shows the formatting bar with Aa, underlining Aa while it shows", async () => {
      const page = await harness.open(composer);
      const underline = () =>
        page.locator(AA).evaluate((el) => {
          const after = getComputedStyle(el, "::after");
          return after.content === "none" ? "none" : `${after.width} x ${after.height}`;
        });
      expect(await page.locator(".sbk-rich-text-input__toolbar").count()).toBe(1);
      expect(await underline()).toBe("21px x 1.5px");

      await page.click(AA);
      expect(await page.locator(".sbk-rich-text-input__toolbar").count()).toBe(0);
      expect(await underline()).toBe("none");

      await page.click(AA);
      expect(await page.locator(".sbk-rich-text-input__toolbar").count()).toBe(1);
      expect(await underline()).toBe("21px x 1.5px");
    });
  });

  // extra/modal/actions-rich-text: a 228px field has room for Bold to Link, and a "More options"
  // button takes the place of the formats after them.
  describe("rich text toolbar in a narrow field", () => {
    const composer: Mount = {
      view: {
        type: "modal",
        title: plain("New entry"),
        blocks: [
          {
            type: "input",
            block_id: "summary",
            label: plain("Summary"),
            element: { type: "rich_text_input", action_id: "a" },
          },
        ],
      },
    };
    const TOOLBAR = ".sbk-rich-text-input__toolbar";
    /** The buttons drawn in the bar: their names, and the last one's place and size. */
    const drawn = (page: Page) =>
      page.locator(TOOLBAR).evaluate((bar) => {
        const tools = [...bar.querySelectorAll("button")].filter(
          (tool) => tool.getClientRects().length > 0,
        );
        const last = tools.at(-1)!.getBoundingClientRect();
        return {
          labels: tools.map((tool) => tool.getAttribute("aria-label")),
          last: [last.x - bar.getBoundingClientRect().x, last.width],
        };
      });
    const labels = async (page: Page) => (await drawn(page)).labels;
    const resize = async (page: Page, width: number) => {
      await page.addStyleTag({ content: `.sbk-rich-text-input { width: ${width}px !important }` });
      await settle(page);
    };
    const FOLDED = ["Bold", "Italic", "Underline", "Strikethrough", "Link", "More options"];
    const ALL = [
      ...FOLDED.slice(0, 5),
      "Ordered list",
      "Bulleted list",
      "Blockquote",
      "Code",
      "Code block",
    ];

    it("folds the formats that don't fit, and brings them back when they do", async () => {
      const page = await harness.open(composer);
      expect(await labels(page)).toEqual(ALL);

      await resize(page, 228);
      expect(await labels(page)).toEqual(FOLDED);
      // Slack's "More options" starts 173px into the bar, 28px wide.
      expect((await drawn(page)).last).toEqual([173, 28]);

      await resize(page, 400);
      expect(await labels(page)).toEqual(ALL);
    });

    // Each width is the narrowest that still has room for that many formats: the bar, its 8px of
    // padding and the field's border.
    it.each([
      [346, 10],
      [344, 9],
      [312, 8],
      [271, 7],
      [239, 6],
      [207, 5],
      [166, 4],
      [134, 3],
    ])("shows as many formats as a %dpx field has room for: %d", async (width, count) => {
      const page = await harness.open(composer);
      const fits = async () =>
        page.locator(TOOLBAR).evaluate((bar) => bar.scrollWidth <= bar.clientWidth);
      await resize(page, width);
      expect(await labels(page)).toEqual(
        count === 10 ? ALL : [...ALL.slice(0, count), "More options"],
      );
      expect(await fits()).toBe(true);
      await resize(page, width - 1);
      expect(await labels(page)).toEqual([...ALL.slice(0, count - 1), "More options"]);
      expect(await fits()).toBe(true);
    });

    // As a server sends it: the markup and the styles, with no script to measure anything.
    it("folds before the page's script runs", async () => {
      const page = await harness.open(composer);
      await page.locator(".sbk-rich-text-input").evaluate((field) => {
        field.replaceWith(field.cloneNode(true));
      });
      await resize(page, 228);
      expect(await labels(page)).toEqual(FOLDED);
    });

    // Tailwind 4 and other resets have this rule.
    it("shows More options on a page that resets [hidden] with !important", async () => {
      const page = await harness.open(composer);
      await page.addStyleTag({ content: "[hidden] { display: none !important }" });
      await resize(page, 228);
      expect(await labels(page)).toEqual(FOLDED);
    });

    it("has room for every format in a field sized to its content", async () => {
      const page = await harness.open(composer);
      await page.addStyleTag({
        content: ".sbk-rich-text-input { width: fit-content !important }",
      });
      await settle(page);
      expect(await labels(page)).toEqual(ALL);
    });

    it("stays folded when Aa hides the bar and shows it again", async () => {
      const page = await harness.open(composer);
      await resize(page, 228);
      const aa = page.locator(".sbk-rich-text-input__action--formatting");
      await aa.click();
      await aa.click();
      expect(await labels(page)).toEqual(FOLDED);
    });
  });

  describe("rich text toolbar drawings", () => {
    // The formatting bar's and the composer row's glyphs: our own drawings, tuned against Slack's
    // pixels, in a 20-unit box drawn at 18px. Each shape lists points that must land on it and
    // points that must miss it, in its own coordinates: on each stroke, 0.06 inside and outside its
    // edges, inside and past its round caps, beside a cap where a square one would reach, on either
    // side of each join's round edge, and past its sharp joins where a mitred one would reach. "s"
    // shapes are stroked, "f" shapes filled.
    const PROBES: Record<string, [kind: "s" | "f", hits: string, misses: string][]> = {
      Bold: [
        [
          "s",
          "7.61,2.83 7.61,3.97 7.61,1.69 13.4,6.42 12.26,6.42 14.54,6.42 7.61,10 7.61,8.86 7.61,11.14 5.22,6.42 6.36,6.42 4.08,6.42 4.43,10.79 4.43,2.04 8.39,10 8.39,11.14 8.39,8.86 15.05,13.48 13.91,13.48 16.19,13.48 8.39,16.96 8.39,15.82 8.39,18.1 5.22,13.48 6.36,13.48 4.08,13.48 4.43,17.75 4.43,9.21",
          "7.61,4.09 7.61,1.57 12.14,6.42 14.66,6.42 7.61,8.74 7.61,11.26 6.48,6.42 3.96,6.42 4.31,1.92 4.23,1.84 8.39,11.26 8.39,8.74 13.79,13.48 16.31,13.48 8.39,15.7 8.39,18.22 6.48,13.48 3.96,13.48 4.31,17.87 4.23,17.95",
        ],
      ],
      Italic: [
        [
          "s",
          "7.88,2.77 7.05,2.77 15.06,2.77 15.89,2.77 11.47,2.77 11.47,3.66 11.47,1.88 4.9,17.2 4.07,17.2 12.07,17.2 12.9,17.2 8.48,17.2 8.48,18.09 8.48,16.31 11.47,2.77 11.63,1.96 8.55,17.2 8.39,18.01 10.01,9.98 9.14,9.81 10.88,10.16",
          "6.83,2.77 7.07,1.96 16.11,2.77 15.87,3.58 11.47,1.76 3.85,17.2 4.09,16.39 13.12,17.2 12.88,18.01 8.48,18.21 11.68,1.74 8.34,18.23 9.02,9.78 11,10.19",
        ],
      ],
      Underline: [
        [
          "s",
          "5.56,2.39 5.56,1.76 14.44,2.39 14.44,1.76 5.56,6.43 4.87,6.43 6.25,6.43 10,14.9 10,15.59 10,14.21 14.44,6.43 15.13,6.43 13.75,6.43 2.85,17.92 2.22,17.92 17.15,17.92 17.78,17.92 10,17.92 10,18.61 10,17.23",
          "5.56,1.54 6.17,1.78 14.44,1.54 15.05,1.78 4.75,6.43 6.37,6.43 10,15.71 10,14.09 15.25,6.43 13.63,6.43 2,17.92 2.24,17.31 18,17.92 17.76,18.53 10,18.73 10,17.11",
        ],
      ],
      Strikethrough: [
        [
          "s",
          "13.3,4.23 13.69,4.73 6.7,9.42 7.09,9.92 7.42,3.51 6.99,2.97 7.84,4.05 13.94,12.97 13.57,12.46 5.71,14.96 5.49,14.37 11.48,16.99 11.31,16.32 11.64,17.67 2.76,10.3 2.13,10.3 17.24,10.3 17.87,10.3 10,10.3 10,10.99 10,9.61",
          "13.82,4.9 13.19,5.09 6.92,2.87 7.92,4.14 13.44,12.28 14.08,12.12 5.41,14.17 6.06,14.17 11.29,16.21 11.67,17.78 1.91,10.3 2.15,9.69 18.09,10.3 17.85,10.91 10,11.11 10,9.49",
        ],
      ],
      Link: [
        [
          "s",
          "12.09,3.05 11.49,3.11 6.46,6.54 6.32,5.95 12.72,3.05 12.65,3.72 12.79,2.39 14.03,3.18 14.03,3.85 14.03,2.52 18.21,6.66 17.55,6.66 18.88,6.66 11.62,10.14 11.62,9.48 11.62,10.8 7.23,8.49 7.81,8.16 6.65,8.82 8.28,10.74",
          "11.27,3.13 11.45,2.52 6.27,5.74 6.89,5.84 12.63,3.83 12.8,2.27 14.03,3.96 14.03,2.4 17.42,6.66 19,6.66 11.62,9.36 11.62,10.93 7.91,8.1 6.55,8.88 8.22,10.89",
        ],
        [
          "s",
          "12.09,3.05 11.49,3.11 6.46,6.54 6.32,5.95 12.72,3.05 12.65,3.72 12.79,2.39 14.03,3.18 14.03,3.85 14.03,2.52 18.21,6.66 17.55,6.66 18.88,6.66 11.62,10.14 11.62,9.48 11.62,10.8 7.23,8.49 7.81,8.16 6.65,8.82 8.28,10.74",
          "11.27,3.13 11.45,2.52 6.27,5.74 6.89,5.84 12.63,3.83 12.8,2.27 14.03,3.96 14.03,2.4 17.42,6.66 19,6.66 11.62,9.36 11.62,10.93 7.91,8.1 6.55,8.88 8.22,10.89",
        ],
      ],
      "Ordered list": [
        [
          "s",
          "7.83,4.3 7.22,4.3 17.73,4.3 18.34,4.3 12.78,4.3 12.78,4.96 12.78,3.63 7.83,10.8 7.22,10.8 17.73,10.8 18.34,10.8 12.78,10.8 12.78,11.46 12.78,10.14 7.83,17.21 7.22,17.21 17.73,17.21 18.34,17.21 12.78,17.21 12.78,17.88 12.78,16.55",
          "7,4.3 7.25,3.71 18.55,4.3 18.32,4.88 12.78,5.08 12.78,3.51 7,10.8 7.25,10.21 18.55,10.8 18.32,11.39 12.78,11.59 12.78,10.02 7,17.21 7.25,16.62 18.55,17.21 18.32,17.8 12.78,18 12.78,16.43",
        ],
        [
          "s",
          "2.08,2.81 1.63,2.82 3.58,6.48 3.58,6.93 2.83,2.79 2.84,3.3 2.82,2.29 3.58,4.63 3.07,4.63 4.09,4.63 3.92,2.43 2.26,6.48 1.81,6.48 4.65,6.48 5.1,6.48 3.46,6.48 3.46,6.99 3.46,5.97 2.07,13.92 1.95,14.35 4.88,17.65 5.33,17.65 4.07,13.15 3.8,13.58 4.33,12.72 3.17,16.46 2.79,16.12 3.54,16.81 3.47,17.65 3.47,18.16 3.47,17.14 1.62,17.85",
          "1.41,2.82 3.58,7.15 2.84,3.42 2.82,2.17 2.95,4.63 4.21,4.63 4.04,2.32 1.59,6.48 5.32,6.48 3.46,7.11 1.89,14.56 5.55,17.65 3.73,13.69 4.4,12.62 2.7,16.04 3.63,16.89 3.47,18.28 1.47,17.91 1.36,17.96",
        ],
      ],
      "Bulleted list": [
        [
          "s",
          "7.75,3 7.12,3 17.75,3 18.38,3 12.75,3 12.75,3.69 12.75,2.31 7.75,10 7.12,10 17.75,10 18.38,10 12.75,10 12.75,10.69 12.75,9.31 7.75,17 7.12,17 17.75,17 18.38,17 12.75,17 12.75,17.69 12.75,16.31",
          "6.9,3 7.14,2.39 18.6,3 18.36,3.61 12.75,3.81 12.75,2.19 6.9,10 7.14,9.39 18.6,10 18.36,10.61 12.75,10.81 12.75,9.19 6.9,17 7.14,16.39 18.6,17 18.36,17.61 12.75,17.81 12.75,16.19",
        ],
        ["f", "3,3 3.93,3 2.07,3 3,3.93 3,2.07", "4.07,3 1.93,3 3,4.07 3,1.93"],
        ["f", "3,10 3.93,10 2.07,10 3,10.93 3,9.07", "4.07,10 1.93,10 3,11.07 3,8.93"],
        ["f", "3,17 3.93,17 2.07,17 3,17.93 3,16.07", "4.07,17 1.93,17 3,18.07 3,15.93"],
      ],
      Blockquote: [
        [
          "s",
          "2.75,2.88 2.75,2.25 2.75,17.2 2.75,17.83 2.75,10.04 2.06,10.04 3.44,10.04 6.75,3.8 6.12,3.8 15.25,3.8 15.88,3.8 11,3.8 11,4.49 11,3.11 6.75,10.3 6.12,10.3 17.24,10.3 17.87,10.3 11.99,10.3 11.99,10.99 11.99,9.61 6.75,16.25 6.12,16.25 14.2,16.25 14.83,16.25 10.47,16.25 10.47,16.94 10.47,15.56",
          "2.75,2.03 3.36,2.27 2.75,18.05 2.14,17.81 1.94,10.04 3.56,10.04 5.9,3.8 6.14,3.19 16.1,3.8 15.86,4.41 11,4.61 11,2.99 5.9,10.3 6.14,9.69 18.09,10.3 17.85,10.91 11.99,11.11 11.99,9.49 5.9,16.25 6.14,15.64 15.05,16.25 14.81,16.86 10.47,17.06 10.47,15.44",
        ],
      ],
      Code: [
        [
          "s",
          "4.89,6.84 5.31,6.42 4.89,13.16 5.31,13.58 3.29,8.42 2.83,7.95 3.76,8.89 3.29,11.58 2.83,12.05 3.76,11.11 1.06,10 15.11,6.84 14.69,6.42 15.11,13.16 14.69,13.58 16.7,8.42 16.24,8.89 17.17,7.95 16.7,11.58 16.24,11.11 17.17,12.05 18.94,10 11.78,3.83 11.95,3.26 8.21,16.17 8.04,16.74 10,10 9.37,9.82 10.62,10.18",
          "5.47,6.27 5.7,6.84 5.47,13.73 4.89,13.97 2.75,7.87 3.84,8.97 2.75,12.13 3.84,11.03 0.91,10 0.78,10 14.53,6.27 15.11,6.03 14.53,13.73 14.3,13.16 16.16,8.97 17.25,7.87 16.16,11.03 17.25,12.13 19.09,10 19.21,10 12.01,3.05 12.49,3.44 7.98,16.95 7.5,16.56 9.25,9.78 10.74,10.22",
        ],
      ],
      "Code block": [
        [
          "s",
          "3.45,4.05 3.85,3.6 3.45,8.5 3.84,8.96 2.5,5.14 2,4.71 2.99,5.57 2.5,7.37 1.99,7.79 3,6.94 0.9,6.22 11,4.05 10.59,3.61 11,8.5 10.6,8.95 12.01,5.14 11.53,5.59 12.49,4.69 12.01,7.37 11.52,6.93 12.5,7.8 13.66,6.22 8.57,2.29 8.75,1.72 6.1,10.07 5.92,10.64 7.33,6.18 6.71,5.98 7.96,6.38 15.3,3.7 14.7,3.7 3.29,12.75 3.29,12.15 16.76,3.7 16.76,4.36 16.76,3.04 18.21,10.45 17.55,10.45 18.87,10.45 10.75,17.2 10.75,16.54 10.75,17.86 3.29,14.97 3.95,14.97 2.63,14.97 18.66,3.25 18.66,17.65 2.84,17.65",
          "3.99,3.43 4.27,4 3.98,9.13 3.38,9.32 1.91,4.63 3.08,5.65 1.9,7.87 3.09,6.86 0.74,6.22 10.44,3.45 11.03,3.23 10.45,9.11 10.18,8.55 11.44,5.67 12.58,4.61 11.43,6.85 12.59,7.88 13.82,6.22 13.94,6.22 8.82,1.51 9.3,1.91 5.85,10.85 5.37,10.45 6.59,5.94 8.08,6.42 14.48,3.7 14.72,3.12 3.29,11.93 3.87,12.17 16.76,4.48 16.76,2.92 17.43,10.45 18.99,10.45 10.75,16.42 10.75,17.98 4.07,14.97 2.51,14.97 18.78,3.13 18.86,3.05 18.78,17.77 18.86,17.85 2.72,17.77 2.64,17.85",
        ],
      ],
      "Show formatting": [
        [
          "s",
          "0.71,17.06 0.51,17.67 10.54,17.06 10.75,17.67 3.1,9.55 3.78,9.76 2.43,9.34 8.02,9.55 7.35,9.77 8.69,9.33 5.49,1.36 2.54,13.05 1.9,13.05 8.84,13.05 9.48,13.05 5.69,13.05 5.69,13.76 5.69,12.35 12.65,9.64 12.52,10.27 19.33,17.06 19.33,17.7 16.57,7.22 16.46,7.91 16.68,6.52 19.33,13.86 18.62,13.86 20.03,13.86",
          "0.45,17.88 -0.08,17.47 10.82,17.88 10.15,17.85 3.89,9.8 2.32,9.3 7.24,9.81 8.8,9.29 5.49,1.2 5.49,1.08 5.69,13.88 5.69,12.23 12.48,10.49 11.92,10.13 19.33,17.92 18.7,17.68 16.45,8.03 16.7,6.4 18.5,13.86 20.15,13.86",
        ],
        [
          "s",
          "19.33,11.96 19.95,11.96 19.04,14.82 19.29,14.25 17.36,11.96 17.36,11.28 17.36,12.65 12.64,14.47 11.95,14.45 13.32,14.49 17.57,16.44 17.9,17.04 17.25,15.84",
          "20.17,11.96 19.93,12.57 19.37,14.04 19.83,14.5 17.36,11.16 17.36,12.77 11.83,14.44 13.44,14.5 17.95,17.15 17.19,15.73",
        ],
      ],
      Emoji: [
        [
          "s",
          "18.25,10 18.94,10 17.56,10 1.75,10 1.06,10 2.44,10 10,18.25 10,18.94 10,17.56 10,1.75 10,1.06 10,2.44",
          "19.06,10 17.44,10 0.94,10 2.56,10 10,19.06 10,17.44 10,0.94 10,2.56",
        ],
        [
          "s",
          "6.68,12.15 6.3,11.65 13.32,12.15 13.7,11.65 10,14.34 10,15.03 10,13.65",
          "6.17,11.47 6.8,11.3 13.83,11.47 14.17,12.03 10,15.15 10,13.53",
        ],
        [
          "f",
          "7.57,7.96 8.86,7.96 6.28,7.96 7.57,9.25 7.57,6.67",
          "9,7.96 6.14,7.96 7.57,9.39 7.57,6.53",
        ],
        [
          "f",
          "12.43,7.96 13.72,7.96 11.14,7.96 12.43,9.25 12.43,6.67",
          "13.86,7.96 11,7.96 12.43,9.39 12.43,6.53",
        ],
      ],
    };
    const composer: Mount = {
      view: {
        type: "modal",
        title: plain("New entry"),
        blocks: [
          {
            type: "input",
            block_id: "summary",
            label: plain("Summary"),
            element: { type: "rich_text_input", action_id: "a" },
          },
        ],
      },
    };
    const NAMES: Record<string, string> = {
      Bold: "Bold",
      Italic: "Italic",
      Underline: "Underline",
      Strikethrough: "Strikethrough",
      Link: "Link",
      "Ordered list": "Ordered list",
      "Bulleted list": "Bulleted list",
      Blockquote: "Blockquote",
      Code: "Code",
      "Code block": "Code block",
      "Show formatting": "Aa",
      Emoji: "Emoji",
    };
    const glyphs = async () => {
      const page = await harness.open(composer);
      await settle(page);
      return page;
    };

    it("puts each shape's strokes, caps, joins and fills where they were tuned", async () => {
      const page = await glyphs();
      const misses = await page.evaluate((probes) => {
        const wrong: string[] = [];
        for (const [name, shapes] of Object.entries(probes)) {
          const svg = document.querySelector(`button[aria-label="${name}"] svg`)!;
          const drawn = [...svg.querySelectorAll<SVGGeometryElement>("path, circle")];
          if (drawn.length !== shapes.length) wrong.push(`${name}: ${drawn.length} shapes`);
          shapes.forEach(([kind, hits, misses], i) => {
            const shape = drawn[i];
            if (!shape) return;
            const at = (x: number, y: number) =>
              kind === "f"
                ? shape.isPointInFill(new DOMPoint(x, y))
                : shape.isPointInStroke(new DOMPoint(x, y));
            for (const [list, want] of [
              [hits, true],
              [misses, false],
            ] as const) {
              for (const point of list.split(" ").filter(Boolean)) {
                const [x, y] = point.split(",").map(Number);
                if (at(x!, y!) !== want)
                  wrong.push(`${name} #${i} ${point} ${want ? "missed" : "hit"}`);
              }
            }
          });
        }
        return wrong;
      }, PROBES);
      expect(misses).toEqual([]);
    });

    // The link's two hooks are one path turned about a point and then half a turn about the box's
    // center; the probes above are in the path's own coordinates, so they can't see the turn.
    it("turns the link's hooks where they were tuned", async () => {
      const page = await glyphs();
      const turns = await page.evaluate(() => {
        const svg = document.querySelector<SVGSVGElement>('button[aria-label="Link"] svg')!;
        return [...svg.querySelectorAll<SVGPathElement>("path")].map((path) => {
          const m = svg.getScreenCTM()!.inverse().multiply(path.getScreenCTM()!);
          return [m.a, m.b, m.c, m.d, m.e, m.f];
        });
      });
      // rotate(-44.97 13.36 6.66), then the same after rotate(180 10 10).
      const want = [
        [0.7075, -0.7067, 0.7067, 0.7075, -0.7988, 11.3902],
        [-0.7075, 0.7067, -0.7067, -0.7075, 20.7988, 8.6098],
      ];
      expect(turns.length).toBe(2);
      turns.forEach((m, i) =>
        m.forEach((v, k) => expect(Math.abs(v - want[i]![k]!)).toBeLessThan(0.001)),
      );
    });

    // Geometry can't see paint. Every glyph is an 18px box in its button's text color: strokes
    // round-capped and round-joined in that color with nothing filled, dots and eyes filled in it
    // with no stroke, all opaque and visible inside the svg (the bar dims whole buttons instead).
    it("paints each glyph in its button's text color, 18px square", async () => {
      const page = await glyphs();
      const paint = await page.evaluate(
        (names) =>
          Object.keys(names).map((name) => {
            const svg = document.querySelector<SVGSVGElement>(`button[aria-label="${name}"] svg`)!;
            const box = svg.getBoundingClientRect();
            const color = getComputedStyle(svg).color;
            const units = svg.getScreenCTM()!;
            return {
              name,
              color,
              size: [box.width, box.height],
              // CSS pixels per unit: the 20-unit box drawn 18px wide.
              scale: [units.a, units.d].map((v) => Math.round(v * 1000) / 1000),
              hidden: svg.getAttribute("aria-hidden"),
              shapes: [...svg.querySelectorAll("path, circle")].map((shape) => {
                const s = getComputedStyle(shape);
                let opacity = 1;
                for (
                  let e: Element | null = shape;
                  e && e !== svg.parentElement;
                  e = e.parentElement
                ) {
                  opacity *= Number(getComputedStyle(e).opacity);
                }
                const filled = s.fill !== "none";
                return filled
                  ? `fill ${s.fill === color} ${s.fillOpacity} stroke ${s.stroke} ${s.visibility} ${opacity}`
                  : `stroke ${s.stroke === color} ${s.strokeOpacity} ${s.strokeLinecap} ${s.strokeLinejoin} ${s.visibility} ${opacity}`;
              }),
            };
          }),
        NAMES,
      );
      const stroke = "stroke true 1 round round visible 1";
      const dot = "fill true 1 stroke none visible 1";
      const shapes: Record<string, string[]> = {
        "Ordered list": [stroke, stroke],
        "Bulleted list": [stroke, dot, dot, dot],
        Link: [stroke, stroke],
        "Show formatting": [stroke, stroke],
        Emoji: [stroke, stroke, dot, dot],
      };
      expect(paint).toEqual(
        Object.keys(NAMES).map((name) => ({
          name,
          color: "rgb(69, 68, 71)",
          size: [18, 18],
          scale: [0.9, 0.9],
          hidden: "true",
          shapes: shapes[name] ?? [stroke],
        })),
      );
    });
  });

  // Measured in Block Kit Builder (extra/modal/rich-and-file and its @dark reference): the rich
  // text composer's box, formatting bar, its buttons and separators, in both themes.
  describe("rich text input surfaces", () => {
    const SURFACES = {
      light: {
        box: ["rgb(255, 255, 255)", "rgba(94, 93, 96, 0.13)"],
        toolbar: "rgb(248, 248, 248)",
        tool: CONTENT_SEC,
        separator: "rgba(94, 93, 96, 0.13)",
      },
      dark: {
        box: ["rgb(33, 36, 40)", "rgb(86, 88, 86)"],
        toolbar: "rgb(33, 36, 40)",
        tool: "rgb(185, 186, 189)", // content-sec, dark
        separator: "rgba(121, 124, 129, 0.3)",
      },
    } as const;

    for (const theme of ["light", "dark"] as const) {
      it(`paints the composer in Slack's ${theme} colours`, async () => {
        const page = await harness.open({
          theme,
          view: {
            type: "modal",
            title: plain("New entry"),
            blocks: [
              {
                type: "input",
                label: plain("Summary"),
                element: { type: "rich_text_input", action_id: "summary" },
              },
            ],
          },
        });
        const got = await page.evaluate(() => {
          const c = (sel: string) => getComputedStyle(document.querySelector(sel)!);
          return {
            box: [
              c(".sbk-rich-text-input").backgroundColor,
              c(".sbk-rich-text-input").borderTopColor,
            ],
            toolbar: c(".sbk-rich-text-input__toolbar").backgroundColor,
            tool: c(".sbk-rich-text-input__tool").color,
            separator: c(".sbk-rich-text-input__separator").backgroundColor,
          };
        });
        expect(got).toEqual({ ...SURFACES[theme], box: [...SURFACES[theme].box] });
      });

      // extra/fidelity/rich-text-input/mixed, whose text starts bold and has inline code.
      it(`paints a pressed format button and inline code in Slack's ${theme} colors`, async () => {
        const page = await harness.open({
          ...(await fixture("extra/fidelity/rich-text-input/mixed")),
          theme,
        });
        const colors = async (selector: string) => {
          const s = await style(page, selector);
          return [s.color, s.backgroundColor, s.borderTopColor];
        };
        const bold = await colors('.sbk-rich-text-input__tool[aria-pressed="true"]');
        const code = await colors(".sbk-rich-text-input__editor .sbk-mrkdwn__code");
        expect({ bold: bold.slice(0, 2), code }).toEqual(
          theme === "light"
            ? {
                bold: ["rgb(29, 28, 29)", "rgb(234, 234, 234)"],
                code: ["rgb(192, 19, 67)", "rgb(248, 248, 248)", "rgba(94, 93, 96, 0.13)"],
              }
            : {
                bold: ["rgb(248, 248, 248)", "rgb(33, 36, 40)"],
                code: ["rgb(204, 119, 31)", "rgb(26, 29, 33)", "rgba(121, 124, 129, 0.3)"],
              },
        );
      });
    }
  });

  // Slack's `c-wysiwyg_container__footer` gets a hairline above it while the editor holds more
  // lines than it shows (extra/fidelity/rich-text-input/many-lines), and none otherwise.
  describe("rich text input footer divider", () => {
    const DIVIDER = "rgba(29, 28, 29, 0.13) 0px -1px 0px 0px";
    const withLines = (count: number): Mount => ({
      view: {
        type: "modal",
        title: plain("New entry"),
        submit: plain("Save"),
        blocks: [
          {
            type: "input",
            label: plain("Summary"),
            element: {
              type: "rich_text_input",
              action_id: "summary",
              initial_value: {
                type: "rich_text",
                elements: [
                  {
                    type: "rich_text_section",
                    elements: [
                      {
                        type: "text",
                        text: Array.from({ length: count }, (_, i) => `Line ${i + 1}`).join("\n"),
                      },
                    ],
                  },
                ],
              },
            },
          },
        ],
      },
    });
    const footerShadow = (page: Page) =>
      page.$eval(".sbk-rich-text-input__footer", (el) => getComputedStyle(el).boxShadow);

    it("divides the footer from text that runs past the editor", async () => {
      const page = await harness.open(withLines(12));
      expect(await footerShadow(page)).toBe(DIVIDER);
    });

    it("leaves the footer undivided while every line shows", async () => {
      const page = await harness.open(withLines(2));
      expect(await footerShadow(page)).toBe("none");
    });

    it("divides the footer once typing runs past the editor", async () => {
      const page = await harness.open(withLines(2));
      await page.click(".sbk-rich-text-input__editor");
      await page.keyboard.press("End");
      for (let i = 0; i < 10; i++) await page.keyboard.press("Shift+Enter");
      expect(await footerShadow(page)).toBe(DIVIDER);
    });
  });

  // extra/fidelity/rich-text-input/nested-lists, in Block Kit Builder.
  describe("rich text input lists", () => {
    const EDITOR = ".sbk-rich-text-input__editor";
    const list = (style: string, indent: number, text: string) => ({
      type: "rich_text_list",
      style,
      indent,
      elements: [{ type: "rich_text_section", elements: [{ type: "text", text }] }],
    });
    const field = (elements?: object[]): Mount => ({
      view: {
        type: "modal",
        title: plain("Notes"),
        blocks: [
          {
            type: "input",
            label: plain("Note"),
            element: {
              type: "rich_text_input",
              action_id: "a",
              ...(elements && { initial_value: { type: "rich_text", elements } }),
            },
          },
        ],
      },
    });
    const nested = (text: string) =>
      field(["bullet", "ordered"].flatMap((s) => [0, 1, 2].map((i) => list(s, i, text))));
    /** How far each item's own text starts from the editor's left, or its right. */
    const starts = (page: Page, side: "left" | "right" = "left") =>
      page.locator(EDITOR).evaluate((editor, side) => {
        const box = editor.getBoundingClientRect();
        return [...editor.querySelectorAll("li")].map((li) => {
          const range = document.createRange();
          range.selectNodeContents(li.firstChild!);
          const gap = Math.abs(range.getBoundingClientRect()[side] - box[side]);
          return Math.round(gap * 10) / 10;
        });
      }, side);
    /** What stands before each item: its number, or the drawing of its bullet. */
    const marks = (page: Page) =>
      page.locator(`${EDITOR} li`).evaluateAll((items) =>
        items.map((li) => {
          const { content, maskImage } = getComputedStyle(li, "::before");
          const shape = /<(circle|rect)[^>]*?(stroke)?=/.exec(decodeURIComponent(maskImage));
          if (!shape) return /lower-\w+/.exec(content)?.[0] ?? "decimal";
          return maskImage.includes("stroke") ? "ring" : shape[1];
        }),
      );
    const LEVELS = ["circle", "ring", "rect", "decimal", "lower-alpha", "lower-roman"];

    it("indents each level as Slack's editor does, with its own mark", async () => {
      const page = await harness.open(nested("Item"));
      expect(await starts(page)).toEqual([38, 68, 96, 38, 68, 96]);
      expect(await marks(page)).toEqual(LEVELS);
      const heights = await page.$$eval(`${EDITOR} li`, (items) =>
        items.map((li) => li.getBoundingClientRect().height),
      );
      expect(heights).toEqual(Array(6).fill(22.5));
    });

    it("keeps Hebrew lists at the left, further in at each level", async () => {
      const page = await harness.open(nested("פריט"));
      expect(await starts(page)).toEqual([12, 79.5, 124.5, 12, 79.5, 124.5]);
    });

    it("mirrors both on a right-to-left page", async () => {
      const at = async (text: string) => {
        const page = await harness.open(nested(text));
        await page.evaluate(() => document.documentElement.setAttribute("dir", "rtl"));
        return starts(page, "right");
      };
      expect((await at("פריט")).slice(0, 3)).toEqual([38, 68, 96]);
      expect((await at("Item")).slice(0, 3)).toEqual([12, 79.5, 124.5]);
    });

    it("gives a pasted list the same places and marks", async () => {
      const page = await harness.open(field());
      await page.click(EDITOR);
      await page.evaluate(() => {
        const html = "<ul><li>A<ul><li>B<ol><li>C</li></ol></li></ul></li><li>D</li></ul>";
        document.execCommand("insertHTML", false, html);
      });
      expect(await starts(page)).toEqual([38, 68, 96, 38]);
      expect(await marks(page)).toEqual(["circle", "ring", "lower-roman", "circle"]);
    });

    it("keeps the level of an item when Enter starts the next one", async () => {
      const page = await harness.open(field([list("ordered", 0, "A"), list("ordered", 1, "B")]));
      await page.locator(`${EDITOR} li`).last().click();
      await page.keyboard.press("End");
      await page.keyboard.press("Enter");
      await page.keyboard.type("C");
      expect(await starts(page)).toEqual([38, 68, 68]);
      expect(await marks(page)).toEqual(["decimal", "lower-alpha", "lower-alpha"]);
    });
  });
});
