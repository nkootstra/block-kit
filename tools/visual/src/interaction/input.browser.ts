// Interaction tests, run in every engine: see helpers.ts.
import { describe, expect, it, setDefaultTimeout } from "bun:test";
import type { Page } from "playwright";
import { type Mount, settle, tabTo } from "./harness";
import {
  CONTENT_SEC,
  CONTENT_TER,
  fixture,
  inEachEngine,
  middle,
  option,
  plain,
  replaceFont,
  style,
} from "./helpers";

// Opening a page, hovering and waiting for transitions takes a few seconds in Firefox and WebKit.
setDefaultTimeout(30_000);

const RED = "rgb(224, 30, 90)"; // #e01e5a, Slack's invalid focus ring

/** An input with a hint, and one whose hint the library writes for `dispatch_action`. */
const hints = (theme: "light" | "dark"): Mount => ({
  theme,
  blocks: [
    {
      type: "input",
      label: plain("Email"),
      hint: plain("We'll only use this for receipts."),
      element: { type: "plain_text_input", action_id: "e" },
    },
    {
      type: "input",
      label: plain("Search"),
      dispatch_action: true,
      element: {
        type: "plain_text_input",
        action_id: "q",
        dispatch_action_config: { trigger_actions_on: ["on_enter_pressed"] },
      },
    },
  ],
});

inEachEngine((_engine, harness) => {
  // Slack names checkboxes, radio buttons and a file input with a `legend`, where a space comes on
  // top of the margin before "(optional)". In a `label` there's only the margin.
  it("sets (optional) as far from each kind of label as Slack does", async () => {
    const page = await harness.open({
      view: (await fixture("extra/modal/optional-groups")) as Mount["view"],
    });
    const gaps = await page.$$eval(".sbk-input__label", (labels) =>
      labels.map((label) => {
        const optional = label.querySelector(".sbk-input__optional")!;
        const range = document.createRange();
        range.selectNodeContents(label.firstElementChild!);
        const text = range.getBoundingClientRect();
        const gap = optional.getBoundingClientRect().left - text.right;
        return `${label.textContent} ${Math.round(gap)}px`;
      }),
    );
    expect(gaps).toEqual([
      "Checkboxes (optional) 8px",
      "Radio buttons (optional) 8px",
      "Date (optional) 4px",
      "Date and time (optional) 4px",
      "Time (optional) 4px",
      "Rich text (optional) 4px",
      "Number (optional) 4px",
    ]);
  });

  describe("input hints", () => {
    it("colours hints, the dispatch hint and its return icon with Slack's tertiary grey", async () => {
      const page = await harness.open(hints("light"));
      const colors = await page.$$eval(".sbk-input__hint-text, .sbk-input__hint-icon", (els) =>
        els.map((el) => getComputedStyle(el).color),
      );
      expect(colors.length).toBeGreaterThanOrEqual(3);
      expect(new Set(colors)).toEqual(new Set([CONTENT_TER]));
    });

    it("keeps the dark theme's hint grey", async () => {
      const page = await harness.open(hints("dark"));
      expect((await style(page, ".sbk-input__hint-text")).color).toBe("rgb(154, 155, 158)");
    });
  });

  // Slack's `c-label__optional_tag` follows the label after a 4px margin. On most fields that's all;
  // a file input's label is a `legend`, with a space there too (extra/modal/optional-inputs). Where
  // Slack has no space, ours keeps one for screen readers that takes no room.
  describe("optional label", () => {
    const open = async (label: string, type = "plain_text_input", dir = "ltr") => {
      const page = await harness.open({
        view: {
          type: "modal",
          title: plain("Form"),
          blocks: [
            {
              type: "input",
              optional: true,
              label: plain(label),
              element: { type, action_id: "e" },
            },
          ],
        },
      });
      await page.evaluate((d) => document.documentElement.setAttribute("dir", d), dir);
      return page;
    };
    /**
     * The room between the label's own words and "(optional)", whichever comes first, and the width
     * of a space in the label's font, which depends on the platform's font hinting.
     */
    const measure = (page: Page) =>
      page.locator(".sbk-input__label").evaluate((el) => {
        const box = (node: Node, start: number, end: number) => {
          const range = document.createRange();
          range.setStart(node, start);
          range.setEnd(node, end);
          return range.getBoundingClientRect();
        };
        const words: Node[] = [];
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (node.textContent!.trim()) words.push(node);
        }
        const [label, tag] = words.map((node) => {
          const text = node.textContent!;
          return box(node, text.length - text.trimStart().length, text.trimEnd().length);
        }) as [DOMRect, DOMRect];
        // Its own element, since WebKit rounds the box of a single character inside a text.
        const space = document.createElement("span");
        space.style.whiteSpace = "pre";
        space.textContent = " ";
        const gap = Math.max(tag.left - label.right, label.left - tag.right);
        el.append(space);
        return {
          gap,
          space: space.getBoundingClientRect().width,
        };
      });

    const HEBREW = "\u05e9\u05dd \u05de\u05dc\u05d0";
    for (const [what, label, type, dir, spaces] of [
      ["4px after a text field's label", "Full name", "plain_text_input", "ltr", 0],
      ["a space and 4px after a file input's label", "Attached files", "file_input", "ltr", 1],
      ["4px from a right-to-left label", HEBREW, "plain_text_input", "rtl", 0],
      [
        "4px from an English label on a right-to-left page",
        "Full name",
        "plain_text_input",
        "rtl",
        0,
      ],
    ] as const) {
      it(`sets the tag ${what}`, async () => {
        const { gap, space } = await measure(await open(label, type, dir));
        const margin = gap - spaces * space;
        // Within a tenth of a pixel, compare Slack's margin with itself; otherwise show both.
        expect(Math.abs(margin - 4) < 0.1 ? 4 : margin).toBe(4);
      });
    }

    it("names the field with the words apart", async () => {
      const page = await open("External");
      expect(
        await page.getByRole("textbox", { name: "External (optional)", exact: true }).count(),
      ).toBe(1);
    });
  });

  // Measured in the references captured in Block Kit Builder on 13 December 2026.
  describe("input field metrics", () => {
    const metrics = (page: Page, selector: string) =>
      page
        .locator(selector)
        .first()
        .evaluate((el) => {
          const s = getComputedStyle(el);
          return {
            height: el.getBoundingClientRect().height,
            padding: s.padding,
            lineHeight: s.lineHeight,
          };
        });
    const field = (element: Record<string, unknown>, hint?: string): Mount => ({
      blocks: [
        {
          type: "input",
          label: plain("Label"),
          ...(hint ? { hint: plain(hint) } : {}),
          element: { action_id: "f", ...element },
        },
      ],
    });

    // `catalog/input/plain-text-input`: Slack's small `c-input_text` pads 8px on every side.
    it("pads a plain text input 8px on every side", async () => {
      const page = await harness.open(field({ type: "plain_text_input" }));
      expect(await metrics(page, ".sbk-text-input")).toEqual({
        height: 28,
        padding: "8px",
        lineHeight: "18px",
      });
    });

    // `catalog/input/datepicker`: 8px above and below the date, 28px beside it for the icons.
    it("pads a date picker's field 8px above and below the date", async () => {
      const page = await harness.open(field({ type: "datepicker", initial_date: "1990-04-28" }));
      expect((await metrics(page, ".sbk-datepicker__input")).padding).toBe("8px 28px");
    });

    // `extra/input/text-inputs`: a hint is one 22.5px line, like the label above the field.
    it("sets a hint on a 22.5px line", async () => {
      const page = await harness.open(field({ type: "plain_text_input" }, "A hint"));
      const hint = await metrics(page, ".sbk-input__hint");
      expect({ height: hint.height, lineHeight: hint.lineHeight }).toEqual({
        height: 22.5,
        lineHeight: "22.5px",
      });
    });

    // `extra/modal/dispatch-rich-text`: Slack's `c-button--medium` keeps the font's own line height.
    it("keeps the modal footer buttons on the font's own line height", async () => {
      const page = await harness.open({
        view: {
          type: "modal",
          title: plain("Title"),
          submit: plain("Submit"),
          close: plain("Cancel"),
          blocks: [{ type: "section", text: plain("Body") }],
        },
      });
      const buttons = await page.$$eval(".sbk-modal__button", (els) =>
        els.map((el) => getComputedStyle(el).lineHeight),
      );
      expect(buttons).toEqual(["normal", "normal"]);
    });
  });

  // Slack's `label` points at these fields (contexts/*/modal-input).
  describe("input label", () => {
    for (const [type, extra] of [
      ["plain_text_input", {}],
      ["plain_text_input", { multiline: true }],
      ["static_select", { options: [option("Alpha")] }],
      ["datepicker", {}],
      ["timepicker", {}],
    ] as const) {
      it(`focuses its ${type}${"multiline" in extra ? " with several lines" : ""} when clicked`, async () => {
        const page = await harness.open({
          view: {
            type: "modal",
            title: plain("Form"),
            blocks: [
              {
                type: "input",
                label: plain("Arrival"),
                element: { type, action_id: "a", ...extra },
              },
            ],
          },
        });
        await page.getByText("Arrival", { exact: true }).click();
        const field = page.locator(".sbk-input__element").locator("input, textarea").first();
        expect(await field.evaluate((el) => el === document.activeElement)).toBe(true);
      });
    }
  });

  // Slack's is a browser number field with a min and a max (extra/input/text-inputs).
  describe("number input", () => {
    const FIELD = ".sbk-text-input";
    const open = async (element: Record<string, unknown>) => {
      const page = await harness.open({
        blocks: [
          {
            type: "input",
            label: plain("Quantity"),
            element: { type: "number_input", action_id: "n", ...element },
          },
        ],
      });
      await page.click(FIELD);
      return page;
    };
    const press = async (page: Page, ...keys: string[]) => {
      for (const key of keys) await page.keyboard.press(key);
      return page.locator(FIELD).inputValue();
    };

    // A click beside the text puts the caret at that end of it, so the edit shows which end is there.
    it("keeps the minus before a number, at the right, on a right-to-left page", async () => {
      const edited: string[] = [];
      for (const [fromRight, key] of [
        [3, "1"],
        [60, "Delete"],
      ] as const) {
        const page = await open({ is_decimal_allowed: true, initial_value: "-2.5" });
        await page.evaluate(() => void (document.documentElement.dir = "rtl"));
        const field = (await page.locator(FIELD).boundingBox())!;
        await page.mouse.click(field.x + field.width - fromRight, field.y + field.height / 2);
        edited.push(await press(page, key));
      }
      expect(edited).toEqual(["-2.51", "2.5"]);
    });

    it("steps by one with the arrow keys, and stops at min_value and max_value", async () => {
      const page = await open({ min_value: "1", max_value: "4", initial_value: "3" });
      expect(await press(page, "ArrowUp")).toBe("4");
      expect(await press(page, "ArrowUp")).toBe("4");
      expect(await press(page, "ArrowDown", "ArrowDown", "ArrowDown", "ArrowDown")).toBe("1");
    });

    // contexts/number_input/modal-input@hover-input-1 and @focus-input-1: no buttons at the end.
    it("has no spin buttons to press at its end", async () => {
      const page = await open({ initial_value: "3" });
      const { width, height } = (await page.locator(FIELD).boundingBox())!;
      for (let x = width - 4; x > width - 30; x -= 4) {
        await page.locator(FIELD).click({ position: { x, y: height / 2 - 4 } });
      }
      expect(await page.locator(FIELD).inputValue()).toBe("3");
    });

    /** Types the text; "<" is Backspace, "D" Delete, "L" ArrowLeft and "S" Shift+ArrowLeft. */
    const enter = async (page: Page, keys: string) => {
      const named: Record<string, string> = {
        "<": "Backspace",
        D: "Delete",
        L: "ArrowLeft",
        S: "Shift+ArrowLeft",
      };
      for (const key of keys) {
        if (named[key]) await page.keyboard.press(named[key]);
        else await page.keyboard.type(key);
      }
    };
    /** The text the field shows, which only its selection gives, and the value it reports. */
    const read = (page: Page) =>
      page.locator(FIELD).evaluate((el) => {
        const field = el as HTMLInputElement;
        const { value, validity } = field;
        field.select();
        return { shown: String(getSelection()), value, bad: validity.badInput };
      });

    // What a key does differs by browser: Safari refuses the second "-" of "1-2", Chrome shows it.
    // In each, the value is the number shown, or empty and marked as no number.
    const typed =
      "5.-5 23.-2 5..5 1-2 --1 5-- 1.2.3 -.5 -..5 1,5 +5 5. - 1e5 2e abc 5abc 5.LL- -5<7 5.5<-7";
    for (const keys of typed.split(" ")) {
      it(`never reports another number than it shows, for the keys "${keys}"`, async () => {
        const page = await open({ is_decimal_allowed: true });
        await enter(page, keys);
        const { shown, value, bad } = await read(page);
        expect(bad || shown === "" ? value : Number(value)).toBe(
          bad || shown === "" ? "" : Number(shown),
        );
      });
    }

    for (const [keys, value] of [
      ["-1.5", "-1.5"],
      ["5.5SSD.7", "5.7"],
      ["12.34SSS<.5", "12.5"],
      ["5S-3", "-3"],
      ["7L-", "-7"],
    ] as const) {
      it(`takes ${value} from the keys "${keys}"`, async () => {
        const page = await open({ is_decimal_allowed: true });
        await enter(page, keys);
        expect(await read(page)).toEqual({ shown: value, value, bad: false });
      });
    }

    it("is refused by a modal while it holds text that is no number, also when optional", async () => {
      const page = await harness.open({
        view: {
          type: "modal",
          title: plain("Form"),
          submit: plain("Submit"),
          blocks: [
            {
              type: "input",
              optional: true,
              label: plain("Quantity"),
              element: { type: "number_input", action_id: "n", is_decimal_allowed: true },
            },
          ],
        },
      });
      await page.click(FIELD);
      // "2e" is no number in any browser, and each of them shows it.
      await enter(page, "2e");
      await page.click(".sbk-modal__button--primary");
      expect(await page.locator(".sbk-input__error").innerText()).toBe("Please enter a number.");
      expect((await read(page)).shown).toBe("2e");
      // Emptied again, the optional field has nothing left to refuse.
      await press(page, "End", "Backspace", "Backspace");
      expect(await page.locator(".sbk-input__error").count()).toBe(0);
    });

    it("starts empty, and is submitted as empty, for an initial_value that is no number", async () => {
      const texts = ["5.", "+5", " 7 ", "0x10", "1,5", "1e999"];
      const page = await harness.open({
        view: {
          type: "modal",
          title: plain("Form"),
          submit: plain("Submit"),
          blocks: texts.map((initial_value, i) => ({
            type: "input",
            block_id: `b${i}`,
            label: plain("Quantity"),
            element: {
              type: "number_input",
              action_id: "n",
              is_decimal_allowed: true,
              initial_value,
            },
          })),
        },
      });
      const shown = await page
        .locator(FIELD)
        .evaluateAll((fields) => fields.map((field) => (field as HTMLInputElement).value));
      expect(shown).toEqual(texts.map(() => ""));
      await page.click(".sbk-modal__button--primary");
      expect(await page.locator(".sbk-input__error").allInnerTexts()).toEqual(
        texts.map(() => "Please complete this required field."),
      );
    });
  });

  describe("invalid inputs", () => {
    const invalid: Mount = {
      errors: { text: "Required", select: "Required", date: "Required", time: "Required" },
      blocks: [
        {
          type: "input",
          block_id: "text",
          label: plain("Name"),
          element: { type: "plain_text_input", action_id: "a" },
        },
        {
          type: "input",
          block_id: "select",
          label: plain("Team"),
          element: {
            type: "static_select",
            action_id: "a",
            options: [option("Alpha"), option("Bravo")],
          },
        },
        {
          type: "input",
          block_id: "date",
          label: plain("Due"),
          element: { type: "datepicker", action_id: "a" },
        },
        {
          type: "input",
          block_id: "time",
          label: plain("At"),
          element: { type: "timepicker", action_id: "a" },
        },
      ],
    };

    // Text fields show the ring on any focus; buttons only for keyboard focus, as Slack does. The
    // time picker's field is an input inside its box, so the box draws the ring.
    for (const [name, focused, ringed] of [
      ["text input", ".sbk-text-input", ".sbk-text-input"],
      ["select", ".sbk-select__input", ".sbk-select__control"],
      ["date picker", ".sbk-datepicker__input", ".sbk-datepicker__input"],
      ["time picker", ".sbk-timepicker__input", ".sbk-timepicker__control"],
    ] as const) {
      it(`${name}: shows a red focus ring`, async () => {
        const page = await harness.open(invalid);
        await tabTo(page, focused);
        await settle(page);
        expect((await style(page, ringed)).boxShadow.startsWith(`${RED} 0px 0px 0px 1px`)).toBe(
          true,
        );
      });
    }

    // Measured in Block Kit Builder's dark theme: the error ring stays #e01e5a, while the focus ring
    // turns #2ba5ce.
    it("keeps Slack's #e01e5a error ring in dark mode", async () => {
      const page = await harness.open({ ...invalid, theme: "dark" });
      await tabTo(page, ".sbk-text-input");
      await settle(page);
      expect(
        (await style(page, ".sbk-text-input")).boxShadow.startsWith(`${RED} 0px 0px 0px 1px`),
      ).toBe(true);
    });
  });

  // Slack counts the characters left inside the field while typing, below zero and red past
  // max_length, with the red ring; and puts a hint and the dispatch hint on one line.
  describe("text input limits", () => {
    const limited = (multiline = false): Mount => ({
      blocks: [
        {
          type: "input",
          label: plain("Title"),
          element: { type: "plain_text_input", action_id: "t", max_length: 5, multiline },
        },
      ],
    });
    const FIELD = ".sbk-text-input";
    const COUNT = ".sbk-text-input__count";

    /** The count's box relative to the field's, its colour and padding, and the field's room for it. */
    const count = (page: Page) =>
      page.evaluate(
        ([fieldSel, countSel]) => {
          const fieldEl = document.querySelector(fieldSel)!;
          const field = fieldEl.getBoundingClientRect();
          const el = document.querySelector(countSel)!;
          const box = el.getBoundingClientRect();
          const c = getComputedStyle(el);
          return {
            text: el.textContent,
            color: c.color,
            font: `${c.fontSize}/${c.lineHeight}`,
            padding: c.padding,
            right: Math.round(field.right - box.right) || 0,
            top: Math.round(box.top - field.top) || 0,
            // Within 2px: the room is measured in the field's font, the count is drawn in its own.
            room: Math.abs(parseFloat(getComputedStyle(fieldEl).paddingRight) - box.width) < 2,
          };
        },
        [FIELD, COUNT] as const,
      );

    // Measured in Block Kit Builder: `c-input_character_count__characters-remaining` sits at the
    // field's top-right corner with 8px 12px padding, 13px/16.25px in content-sec, and the field's
    // right padding grows to the count's room.
    it("counts the characters left at the field's top right, in Slack's grey", async () => {
      const page = await harness.open(limited());
      await page.click(FIELD);
      await page.keyboard.type("abc");
      expect(await count(page)).toEqual({
        text: "2",
        color: CONTENT_SEC,
        font: "13px/16.25px",
        padding: "8px 12px",
        right: 0,
        top: 0,
        room: true,
      });
    });

    it("counts below zero in red past the limit, with the red ring", async () => {
      const page = await harness.open(limited());
      await page.click(FIELD);
      await page.keyboard.type("abcdefg");
      await settle(page);
      const c = await count(page);
      expect([c.text, c.color, c.room]).toEqual(["-2", RED, true]);
      expect((await style(page, FIELD)).boxShadow.startsWith(`${RED} 0px 0px 0px 1px`)).toBe(true);
      // Typing isn't cut off at the limit.
      expect(await page.locator(FIELD).inputValue()).toBe("abcdefg");
    });

    // extra/modal/emoji-length@typed: four fields with text, and one count, in the last.
    it("shows the count only in the field with the focus, 13px from its edge", async () => {
      const page = await harness.open({
        view: (await fixture("extra/modal/emoji-length")) as Mount["view"],
      });
      const fields = page.locator(FIELD);
      const shown = () =>
        page.$$eval(COUNT, (els) =>
          els.filter((el) => el.getClientRects().length > 0).map((el) => el.textContent),
        );
      await fields.nth(0).click();
      await page.keyboard.insertText("🎉");
      expect(await shown()).toEqual(["8"]);
      await fields.nth(3).click();
      expect(await shown()).toEqual([]);
      await page.keyboard.type("abc");
      expect(await shown()).toEqual(["7"]);
      await fields.nth(0).click();
      expect(await shown()).toEqual(["8"]);
      const text = await page.evaluate(
        ([fieldSel, countSel]) => {
          const field = document.querySelector(fieldSel)!.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(document.querySelector(countSel)!);
          return Math.round(field.right - range.getBoundingClientRect().right);
        },
        [FIELD, COUNT] as const,
      );
      expect(text).toBe(13);
    });

    // extra/modal/emoji-length@count-* has the lengths. `limited` allows 5.
    for (const multiline of [false, true])
      it(`keeps an emoji whole at the limit of ${multiline ? "a text area" : "a field"}`, async () => {
        const page = await harness.open(limited(multiline));
        await page.click(FIELD);
        await page.keyboard.type("abcd");
        // As a key press on an emoji keyboard or a paste inserts it: at once.
        await page.keyboard.insertText("👍🏽");
        expect(await page.locator(FIELD).inputValue()).toBe("abcd👍🏽");
        expect((await count(page)).text).toBe("-3");
      });

    // In Slack's dark theme the count is #b9babd, and past the limit it keeps the light theme's
    // #e01e5a rather than the dark danger red.
    it("keeps Slack's count colours in dark mode", async () => {
      const page = await harness.open({ ...limited(), theme: "dark" });
      await page.click(FIELD);
      await page.keyboard.type("abc");
      const under = (await count(page)).color;
      await page.keyboard.type("defg");
      expect([under, (await count(page)).color]).toEqual(["rgb(185, 186, 189)", RED]);
    });

    // Slack describes the field with a hidden "N characters remaining", not a bare number.
    it("describes the field with the characters remaining", async () => {
      const page = await harness.open(limited());
      await page.click(FIELD);
      await page.keyboard.type("abcdefg");
      const described = await page.locator(FIELD).evaluate((el) =>
        (el.getAttribute("aria-describedby") ?? "")
          .split(" ")
          .map((id) => document.getElementById(id)?.textContent ?? "")
          .join(" | "),
      );
      expect(described).toContain("-2 characters remaining");
    });

    it("keeps focus in the field when the count first appears", async () => {
      const page = await harness.open(limited());
      await page.click(FIELD);
      await page.keyboard.type("ab");
      expect(await page.evaluate(() => document.activeElement?.className)).toContain(
        "sbk-text-input",
      );
    });

    it("counts at the top right of a multiline field too, as in Slack", async () => {
      const page = await harness.open(limited(true));
      await page.click(FIELD);
      await page.keyboard.type("abc");
      const c = await count(page);
      expect([c.right, c.top, c.room]).toEqual([0, 0, true]);
    });

    // extra/fidelity/plain-text-input/long-content: an untouched 380-character value under a
    // max_length of 400 shows no count, yet Slack's 15px textarea keeps 41.4px of right padding,
    // 12px either side of "20" in the field's own font, so "further" wraps onto line 4 at 320px.
    it("keeps the hidden count's room in an untouched field, measured in the field's font", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "input",
            label: plain("Notes"),
            element: {
              type: "plain_text_input",
              action_id: "n",
              multiline: true,
              max_length: 400,
              initial_value: "a".repeat(380),
            },
          },
        ],
      });
      const padding = await page.$eval(FIELD, (el) =>
        parseFloat(getComputedStyle(el).paddingRight),
      );
      expect(await page.locator(COUNT).count()).toBe(0);
      // 41.4px where glyphs keep their fractional advances (macOS, and compare.ts on Linux); Linux
      // Chromium's default hinting rounds "20" up to 18px, so within a pixel of it, past the 40px
      // fallback.
      expect(padding).toBeGreaterThan(40.5);
      expect(Math.abs(padding - 41.4)).toBeLessThan(1);
    });

    // extra/fidelity/plain-text-input/long-content: ten more lines make the text 225px taller.
    it("sets the lines of a multiline field 22.5px apart, as Slack does", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "input",
            label: plain("Notes"),
            element: {
              type: "plain_text_input",
              action_id: "n",
              multiline: true,
              initial_value: "line\n".repeat(9) + "line",
            },
          },
        ],
      });
      const added = await page.$eval(FIELD, (el) => {
        const field = el as HTMLTextAreaElement;
        const before = field.scrollHeight;
        field.value += "\nline".repeat(10);
        return field.scrollHeight - before;
      });
      expect(added).toBe(225);
    });

    it("puts the hint and \"Press 'enter' to submit\" on one line", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "input",
            label: plain("Search"),
            dispatch_action: true,
            hint: plain("A hint"),
            element: { type: "plain_text_input", action_id: "q" },
          },
        ],
      });
      const tops = await page.$$eval(".sbk-input__hint-text", (els) =>
        els.map((el) => Math.round(el.getBoundingClientRect().top)),
      );
      expect(tops.length).toBe(2);
      expect(tops[0]).toBe(tops[1]);
    });

    // In the recordings of `extra/home/common-blocks` and `catalog/input/dispatches-actions` the arrow
    // hangs an eighth of its text below the baseline. In a box of its own it was drawn on another
    // whole pixel than Slack's, depending on where the hint stood.
    it("stands the arrow of \"Press 'enter' to submit\" in the line, as Slack does", async () => {
      const page = await harness.open(await fixture("catalog/input/dispatches-actions"));
      const below = await page.$eval(".sbk-input__hint-text--dispatch", (hint) => {
        const baseline = document.createElement("i");
        baseline.style.cssText = "display: inline-block; width: 0; height: 0";
        hint.append(baseline);
        const icon = hint.querySelector("svg")!.getBoundingClientRect();
        return icon.bottom - baseline.getBoundingClientRect().bottom;
      });
      expect(below).toBeCloseTo(13 / 8, 1);
    });
  });

  // iOS Safari zooms the page on a quick second tap unless the control opts out with
  // `touch-action: manipulation`, which keeps pinch zoom. Every control a second tap can mean
  // something on (a stepper, an option, a toggle) opts out, in the blocks and in the layers
  // portalled to <body>; text fields keep double-tap to select a word.
  describe("double-tap zoom", () => {
    const controls: Mount = {
      blocks: [
        {
          type: "actions",
          elements: [
            { type: "button", action_id: "b", text: plain("Go") },
            { type: "overflow", action_id: "o", options: [option("Edit"), option("Share")] },
            { type: "datepicker", action_id: "d", initial_date: "1990-04-28" },
            { type: "checkboxes", action_id: "c", options: [option("Alpha")] },
            { type: "radio_buttons", action_id: "r", options: [option("Bravo")] },
          ],
        },
        {
          type: "input",
          label: plain("Note"),
          element: { type: "plain_text_input", action_id: "t" },
        },
      ],
    };
    const touchAction = (page: Page, selectors: string[]) =>
      page.evaluate(
        (list) =>
          Object.fromEntries(
            list.map((s) => [s, getComputedStyle(document.querySelector(s)!).touchAction]),
          ),
        selectors,
      );
    const manipulation = (selectors: string[]) =>
      Object.fromEntries(selectors.map((s) => [s, "manipulation"]));

    it("opts buttons, toggles and their labels out", async () => {
      const page = await harness.open(controls);
      const selectors = [
        ".sbk-button",
        ".sbk-overflow__button",
        ".sbk-checkboxes__option",
        ".sbk-checkboxes__input",
        ".sbk-radio-buttons__option",
        ".sbk-radio-buttons__input",
      ];
      expect(await touchAction(page, selectors)).toEqual(manipulation(selectors));
    });

    it("opts a popover's options and the calendar's steppers and days out", async () => {
      const page = await harness.open(controls);
      await page.click(".sbk-overflow__button");
      expect(await touchAction(page, [".sbk-overflow__option"])).toEqual(
        manipulation([".sbk-overflow__option"]),
      );
      await page.keyboard.press("Escape");
      await page.click(".sbk-datepicker__input");
      const calendar = [
        ".sbk-calendar__nav",
        ".sbk-calendar__cell:not(.sbk-calendar__cell--empty)",
      ];
      expect(await touchAction(page, calendar)).toEqual(manipulation(calendar));
    });

    it("opts a modal's and a confirm dialog's buttons out", async () => {
      const page = await harness.open({
        blocks: [
          {
            type: "actions",
            elements: [
              {
                type: "button",
                action_id: "open",
                text: plain("Open"),
                confirm: {
                  title: plain("Sure?"),
                  text: plain("Really."),
                  confirm: plain("Yes"),
                  deny: plain("No"),
                },
              },
            ],
          },
        ],
        opens: { type: "modal", title: plain("New entry"), submit: plain("Save"), blocks: [] },
      });
      await page.click(".sbk-button");
      await page.waitForSelector(".sbk-confirm");
      expect(await touchAction(page, [".sbk-confirm__button"])).toEqual(
        manipulation([".sbk-confirm__button"]),
      );
      await page.click(".sbk-confirm__button--primary, .sbk-confirm__button:last-child");
      await page.waitForSelector(".sbk-modal-layer .sbk-modal");
      const modal = [".sbk-modal__close", ".sbk-modal__button"];
      expect(await touchAction(page, modal)).toEqual(manipulation(modal));
    });

    it("leaves text fields alone, where a double tap selects a word", async () => {
      const page = await harness.open(controls);
      expect(await touchAction(page, [".sbk-text-input"])).toEqual({ ".sbk-text-input": "auto" });
    });
  });

  // iOS Safari zooms the page in when a field whose text is smaller than 16px takes focus. Slack's
  // fields are 13px (15px for multiline and rich text), so on a touch-only screen every text field
  // takes 16px text in the same box; a desktop keeps Slack's sizes.
  describe("field text on touch screens", () => {
    const field = (element: object) => ({ type: "input", label: plain("Field"), element });
    const fields: Mount = {
      blocks: [
        field({ type: "plain_text_input", action_id: "text" }),
        field({ type: "plain_text_input", action_id: "long", multiline: true }),
        field({ type: "number_input", action_id: "number", is_decimal_allowed: false }),
        field({ type: "email_text_input", action_id: "email" }),
        field({ type: "url_text_input", action_id: "url" }),
        field({ type: "rich_text_input", action_id: "rich" }),
        field({ type: "datepicker", action_id: "date" }),
        field({ type: "timepicker", action_id: "time" }),
        field({ type: "static_select", action_id: "one", options: [option("Alpha")] }),
        field({ type: "multi_static_select", action_id: "many", options: [option("Alpha")] }),
        field({ type: "datetimepicker", action_id: "when" }),
        field({ type: "plain_text_input", action_id: "short", max_length: 20 }),
      ],
    };
    const FIELDS =
      "input:not([type=checkbox], [type=radio], [type=file]), textarea, [contenteditable=true]";

    /** Each text field's font size and the height of the box it shows in (a select's or time
     * picker's frame, or the field itself), in document order. */
    const measure = (page: Page) =>
      page.evaluate(
        (selector) =>
          [...document.querySelectorAll<HTMLElement>(selector)].map((el) => ({
            field: `${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]}`,
            size: getComputedStyle(el).fontSize,
            height: Math.round(
              (
                el.closest(".sbk-select__control, .sbk-timepicker__control") ?? el
              ).getBoundingClientRect().height,
            ),
          })),
        FIELDS,
      );

    it("gives every text field 16px text on a touch screen, in the same box", async () => {
      const desktop = await measure(await harness.open(fields));
      const touch = await measure(await harness.open(fields, { touch: true }));
      expect(touch.map((f) => f.size)).toEqual(desktop.map(() => "16px"));
      expect(touch.map((f) => [f.field, f.height])).toEqual(
        desktop.map((f) => [f.field, f.height]),
      );
    });

    it("keeps Slack's 13px field text, and 15px for multiline and rich text, on a desktop", async () => {
      const desktop = await measure(await harness.open(fields));
      expect(new Set(desktop.map((f) => f.size))).toEqual(new Set(["13px", "15px"]));
      expect(desktop.length).toBeGreaterThanOrEqual(11);
    });

    it("gives a field in an open popover 16px text too", async () => {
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
              },
            },
          ],
        },
        { touch: true },
      );
      await page.tap(".sbk-section__accessory .sbk-select__control");
      await settle(page);
      const sizes = await measure(page);
      expect(sizes.length).toBeGreaterThan(0);
      expect(new Set(sizes.map((f) => f.size))).toEqual(new Set(["16px"]));
    });
  });

  describe("field placeholders", () => {
    const inModal = (element: object): Mount => ({
      view: {
        type: "modal",
        title: plain("Fields"),
        submit: plain("Submit"),
        blocks: [{ type: "input", label: plain("Label"), element }],
      },
    });
    const inMessage = (...elements: object[]): Mount => ({
      blocks: [{ type: "actions", elements }],
    });

    // Every placeholder colour the Builder references record (`[data-ref]::placeholder`, e.g.
    // `catalog/actions/all-selects@pick`, `extra/fidelity/number-input/long-content`) is Slack's
    // `content-ter`: #5e5d60 in light and #9a9b9e in dark.
    const FIELDS: { what: string; mount: Mount; selector: string }[] = [
      {
        what: "a users select",
        mount: inMessage({ type: "users_select", action_id: "u", placeholder: plain("Pick") }),
        selector: ".sbk-select__input",
      },
      {
        what: "a static select",
        mount: inMessage({
          type: "static_select",
          action_id: "s",
          options: [option("Alpha")],
        }),
        selector: ".sbk-select__input",
      },
      {
        what: "a text input",
        mount: inModal({ type: "url_text_input", action_id: "url" }),
        selector: ".sbk-text-input",
      },
      {
        what: "a time picker",
        mount: inMessage({ type: "timepicker", action_id: "t" }),
        selector: ".sbk-timepicker__input",
      },
      {
        what: "a date picker",
        mount: inMessage({ type: "datepicker", action_id: "d" }),
        selector: ".sbk-datepicker__input",
      },
    ];
    for (const [theme, expected] of [
      ["light", CONTENT_TER],
      ["dark", "rgb(154, 155, 158)"],
    ] as const) {
      for (const f of FIELDS) {
        it(`paints ${f.what}'s placeholder in Slack's content-ter in ${theme}`, async () => {
          const page = await harness.open({ ...f.mount, theme });
          const color = await page
            .locator(f.selector)
            .first()
            .evaluate((el) => getComputedStyle(el, "::placeholder").color);
          expect(color).toBe(expected);
        });
      }
    }

    // Block Kit Builder: an email or URL input's text starts 28px in, after its icon, in a modal
    // as in a message (`contexts/url_text_input/modal-input`, `contexts/email_text_input/modal-input`).
    for (const type of ["url_text_input", "email_text_input"]) {
      it(`starts a ${type}'s text 28px in, after its icon, in a modal`, async () => {
        const page = await harness.open(inModal({ type, action_id: "f" }));
        const padding = await page
          .locator(".sbk-text-input")
          .evaluate((el) => getComputedStyle(el).paddingLeft);
        expect(padding).toBe("28px");
      });
    }

    // Slack centers its envelope and link icons in a 24px box 4px into the field: 13px in a
    // message's 28px field (`extra/input/text-inputs`), 15px in a modal's 36px one
    // (`contexts/email_text_input/modal-input`). Ours are characters of our own font too, and svgs on
    // a page without it. The envelope's svg sits 1px and 0.5px lower than Slack's glyph box, where a
    // snapped svg paints the pixel rows Slack's glyph does. The link sits in the glyph's
    // own box, the fraction of a pixel in its transform. `INK` is the left, top, right and bottom of
    // the drawing's shapes relative to the field, without their strokes: the envelope's as tuned
    // against Slack's pixels, the link's as measured in Slack's glyph. A shape that moves, shrinks,
    // turns or flips inside the box fails too.
    const ICONS = {
      "a message": {
        mount: inMessage,
        // Slack's envelope is a little flatter than our drawing.
        email_text_input: [9.5, 8.495, 13, 12.61],
        url_text_input: [9.6, 7.45, 13, 13],
      },
      "a modal": {
        mount: inModal,
        email_text_input: [8.5, 11.37, 15, 14.7],
        url_text_input: [8.5, 10.75, 15, 15],
      },
    } as const;
    const INK = {
      "a message": {
        email_text_input: [10.17, 9.93, 20.92, 18.02],
        url_text_input: [11.39, 9.24, 20.81, 18.66],
      },
      "a modal": {
        email_text_input: [9.28, 13.04, 21.68, 22.47],
        url_text_input: [10.56, 12.81, 21.44, 23.69],
      },
    } as const;
    for (const where of ["a message", "a modal"] as const) {
      for (const type of ["email_text_input", "url_text_input"] as const) {
        it(`places a ${type}'s svg where Slack puts its icon, in ${where}`, async () => {
          const box = ICONS[where][type];
          const page = await harness.open(ICONS[where].mount({ type, action_id: "f" }));
          await replaceFont(
            page,
            type === "email_text_input" ? "sbk-envelope" : "sbk-link",
            "none",
          );
          const icon = await page.evaluate(() => {
            const field = document.querySelector(".sbk-text-input")!.getBoundingClientRect();
            const svg = document.querySelector<SVGSVGElement>(".sbk-text-input__icon svg")!;
            const r = svg.getBoundingClientRect();
            // Each shape's outline (without its stroke, which engines measure differently) taken
            // through its transforms to the screen.
            const corners = [...svg.querySelectorAll<SVGGraphicsElement>("rect, path")].flatMap(
              (shape) => {
                const b = shape.getBBox();
                const m = shape.getScreenCTM()!;
                return [
                  [b.x, b.y],
                  [b.x + b.width, b.y],
                  [b.x, b.y + b.height],
                  [b.x + b.width, b.y + b.height],
                ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
              },
            );
            const xs = corners.map((p) => p.x - field.x);
            const ys = corners.map((p) => p.y - field.y);
            return {
              box: [r.x - field.x, r.y - field.y, r.width, r.height],
              ink: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
            };
          });
          icon.box.forEach((v, i) => expect(Math.abs(v - box[i]!)).toBeLessThan(0.01));
          icon.ink.forEach((v, i) => expect(Math.abs(v - INK[where][type][i]!)).toBeLessThan(0.01));
        });
      }
    }

    // Slack's envelope has the same ink on a screen with one device pixel per CSS pixel and one with
    // two (`extra/input/text-inputs`: 32.2 and 32.1 pixels full of it, `contexts/email_text_input/
    // modal-input`: 42.7 and 42.5). A browser paints a line under 1px much lighter on the first.
    for (const [where, mount, slack] of [
      ["a message", inMessage, 32.1],
      ["a modal", inModal, 42.6],
    ] as const) {
      it(`paints the envelope as dark as Slack's on every screen, in ${where}`, async () => {
        const { PNG } = await import("pngjs");
        for (const scale of [1, 2]) {
          const page = await harness.open(mount({ type: "email_text_input", action_id: "f" }), {
            scale,
          });
          const { data } = PNG.sync.read(await page.locator(".sbk-text-input__icon").screenshot());
          let ink = 0;
          for (let i = 0; i < data.length; i += 4) {
            ink += 1 - (data[i]! * 0.3 + data[i + 1]! * 0.59 + data[i + 2]! * 0.11) / 255;
          }
          expect(Math.abs(ink / scale ** 2 / slack - 1)).toBeLessThan(0.08);
        }
      });
    }

    // The parts' strokes, corners and color, which the extents above don't see: the envelope's
    // frame and flap, and the link's two halves, in Slack's secondary content color.
    it("strokes and rounds the email and URL svgs' parts as tuned, in Slack's icon color", async () => {
      const parts = async (type: string, mount = inModal) => {
        const page = await harness.open(mount({ type, action_id: "f" }));
        return page.evaluate(() => {
          const svg = document.querySelector<SVGSVGElement>(".sbk-text-input__icon svg")!;
          return {
            color: getComputedStyle(svg).color,
            shapes: [...svg.querySelectorAll<SVGGraphicsElement>("rect, path")].map((shape) => [
              shape.tagName,
              getComputedStyle(shape).strokeWidth,
              shape instanceof SVGRectElement
                ? Math.round(shape.rx.baseVal.value * 1000) / 1000
                : null,
            ]),
          };
        });
      };
      expect(await parts("email_text_input")).toEqual({
        color: "rgb(69, 68, 71)",
        shapes: [
          ["rect", "1.2px", 1.95],
          ["path", "1.17px", null],
        ],
      });
      expect(await parts("url_text_input")).toEqual({
        color: "rgb(69, 68, 71)",
        shapes: [
          ["path", "1.5px", null],
          ["path", "1.5px", null],
        ],
      });
      // At least 1px on the screen in the 13px of a message, as a thinner line is painted lighter.
      expect((await parts("url_text_input", inMessage)).shapes).toEqual([
        ["path", "1.55px", null],
        ["path", "1.55px", null],
      ]);
    });

    // The icons are outlines: their lines paint and the space they enclose shows the field. The points
    // are on the middle of a line or well inside such a space, in CSS pixels from the middle of the
    // icon's ink, on a screen sharp enough that a line fills whole pixels there. Where that middle is
    // in the field, fontIcons.browser.ts tests for the character, and the tests above for the svg.
    const PARTS = {
      email_text_input: {
        family: "sbk-envelope",
        // The frame's four sides, then the flap's two halves and its point.
        painted: [
          [-6.2, 0],
          [6.2, 0],
          [0, -4.2],
          [0, 5.2],
          [-3.1, -1],
          [3.1, -1],
          [0, 1.2],
        ],
        // Above and below the flap, beside it, and outside the frame's rounded corner.
        clear: [
          [0, -1.5],
          [0, 3.5],
          [-4.5, 1],
          [4.5, 1],
          [-6.7, -4.7],
        ],
      },
      url_text_input: {
        family: "sbk-link",
        // The upper half's bend, side, long side and end, then the lower half's.
        painted: [
          [3, -5],
          [5.5, -2.5],
          [0, 2.1],
          [-1.4, 1.4],
          [-3, 5.7],
          [-5.5, 3.2],
          [0, -1.4],
          [1.4, -0.7],
        ],
        // The middle of each half, and between the two.
        clear: [
          [3, -2.8],
          [-3, 3.5],
          [0, 0.3],
        ],
      },
    } as const;
    for (const [type, { family, painted, clear }] of Object.entries(PARTS))
      for (const as of ["a character", "an svg"])
        it(`paints a ${type}'s icon and leaves the space in it clear, as ${as}, in a modal`, async () => {
          const page = await harness.open(inModal({ type, action_id: "f" }), { scale: 4 });
          if (as === "an svg") await replaceFont(page, family, "none");
          const field = page.locator(".sbk-text-input__wrap");
          const { across, down } = await middle(field, 4);
          const { PNG } = await import("pngjs");
          const png = PNG.sync.read(await field.screenshot());
          // Green, as in `middle`.
          const at = ([x, y]: readonly [number, number]) =>
            png.data[
              (Math.floor((down + y) * 4) * png.width + Math.floor((across + x) * 4)) * 4 + 1
            ]!;
          expect(painted.filter((point) => at(point) > 100)).toEqual([]);
          expect(clear.filter((point) => at(point) < 250)).toEqual([]);
        });

    /** How far in from the control's outer right edge the select's text has to stop. */
    const textInset = (page: Page) =>
      page.evaluate(() => {
        const control = document.querySelector(".sbk-select__control")!.getBoundingClientRect();
        const input = document.querySelector<HTMLInputElement>(".sbk-select__input")!;
        const contentRight =
          input.getBoundingClientRect().right - parseFloat(getComputedStyle(input).paddingRight);
        return Math.round(control.right - contentRight);
      });
    const conversations = inMessage({
      type: "conversations_select",
      action_id: "c",
      placeholder: plain("Select private conversation"),
    });

    // Slack's select field is the whole box, with the chevron laid over its right edge, so a long
    // placeholder runs under the chevron to the field's 8px padding (`catalog/actions/
    // filtered-conversations-select`: "Select private conversation" fits on one 154px line).
    it("lets a select's placeholder run under the chevron, as Slack's field does", async () => {
      const page = await harness.open(conversations);
      // The text ends at the field's 8px padding, past its 1px border.
      expect(await textInset(page)).toBe(9);
    });

    // extra/fidelity/static-select/long-content@open: focused, Slack's small field pads its input
    // 28px on the right instead of 8px, so the placeholder or query ends before the chevron.
    it("stops a focused select's text before the chevron, as Slack's field does", async () => {
      const page = await harness.open(conversations);
      await page.focus(".sbk-select__input");
      expect(await textInset(page)).toBe(29);
    });

    // contexts/static_select/modal-input@open: Slack's medium field pads its input 32px in every
    // state, so its text stops 33px in (past the 1px border), focused or not, before the chevron.
    it("stops a medium select's text 33px in, focused or not, as Slack's does", async () => {
      const page = await harness.open(
        inModal({ type: "static_select", action_id: "s", options: [option("Alpha")] }),
      );
      const rest = await textInset(page);
      await page.focus(".sbk-select__input");
      expect([rest, await textInset(page)]).toEqual([33, 33]);
    });
  });

  // Slack refuses a container in a modal; one drawn here still has to show the errors in it.
  describe("an error in a collapsed container", () => {
    const required = "Please complete this required field.";
    const collapsed = (title: string, child: object) => ({
      type: "container",
      title: { type: "plain_text", text: title },
      is_collapsible: true,
      default_collapsed: true,
      child_blocks: [child],
    });
    const view = {
      type: "modal",
      title: { type: "plain_text", text: "Errors" },
      submit: { type: "plain_text", text: "Save" },
      blocks: [
        collapsed(
          "Outer",
          collapsed("Inner", {
            type: "input",
            block_id: "name",
            label: { type: "plain_text", text: "Name" },
            element: { type: "plain_text_input", action_id: "text" },
          }),
        ),
      ],
    };

    it("shows when Submit opens the containers, also right after the person closes one", async () => {
      const page = await harness.open({ view });
      const field = page.getByRole("textbox", { name: "Name" });
      const message = page.getByText(required);
      const save = page.getByRole("button", { name: "Save" });
      expect(await page.locator(".sbk-input").isVisible()).toBe(false);

      await save.click();
      await message.waitFor();
      await settle(page);
      await field.focus();
      expect(await field.evaluate((el) => el === document.activeElement)).toBe(true);

      // Submit while the container still slides shut.
      await page.getByRole("button", { name: "Outer" }).click();
      await save.click();
      await settle(page);
      expect(await message.isVisible()).toBe(true);
      const height = (name: string) =>
        page.locator(name).evaluateAll((els) => els.map((el) => (el as HTMLElement).style.height));
      expect(await height(".sbk-collapse")).toEqual(["", ""]);

      const outer = page.getByRole("button", { name: "Outer" });
      await outer.click();
      expect(await outer.getAttribute("aria-expanded")).toBe("false");
      await message.waitFor({ state: "hidden" });
    });

    it("is hidden as soon as the container has slid shut, not drawn once more at full height", async () => {
      const page = await harness.open({ view });
      await page.getByRole("button", { name: "Save" }).click();
      await page.getByText(required).waitFor();
      await settle(page);
      const hiddenAtTheEnd = page
        .locator(".sbk-collapse")
        .first()
        .evaluate(
          (el) =>
            new Promise<boolean>((resolve) => {
              // On window, so it runs after React's own handler and before the next frame.
              window.addEventListener("transitionend", (e) => {
                if (e.target === el) resolve(el.matches("[hidden]"));
              });
            }),
        );
      await page.getByRole("button", { name: "Outer" }).click();
      expect(await hiddenAtTheEnd).toBe(true);
    });

    it("slides the outer container to the height it keeps, the inner one open in it", async () => {
      const page = await harness.open({ view });
      const outer = page.locator(".sbk-collapse").first();
      // Before React takes the height off again at the end of the slide.
      const slid = outer.evaluate(
        (el) =>
          new Promise<number>((resolve) => {
            document.addEventListener(
              "transitionend",
              (e) => {
                if (e.target === el) resolve(el.getBoundingClientRect().height);
              },
              true,
            );
          }),
      );
      await page.getByRole("button", { name: "Save" }).click();
      const atTheEnd = await slid;
      await settle(page);
      const kept = await outer.evaluate((el) => el.getBoundingClientRect().height);
      expect(atTheEnd).toBeGreaterThan(50);
      expect(Math.abs(atTheEnd - kept)).toBeLessThan(1);
    });
  });
});
