import type { RichTextBlock, RichTextInput as RichTextInputElement } from "@slack/types";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlockKitProvider, type StateValues } from "../context";
import { cssRulesWith } from "../cssRule";
import { RichTextInput } from "./RichTextInput";

afterEach(cleanup);

// The glyphs as the composer draws them: each svg's box and size, then its shapes (see "draws each
// formatting and composer glyph from our own shapes").
const GLYPHS = {
  Bold: [
    "0 0 20 20 18x18 hidden=true",
    "path d=M5.22 2.83H10A3.59 3.59 0 0 1 10 10H5.22ZM5.22 10H11.57A3.48 3.48 0 0 1 11.57 16.96H5.22Z width=2.4 fill=none",
  ],
  Italic: [
    "0 0 20 20 18x18 hidden=true",
    "path d=M7.88 2.77H15.06M4.9 17.2H12.07M11.47 2.77L8.55 17.2 width=1.9 fill=none",
  ],
  Underline: [
    "0 0 20 20 18x18 hidden=true",
    "path d=M5.56 2.39V10.46A4.44 4.44 0 0 0 14.44 10.46V2.39M2.85 17.92H17.15 width=1.5 fill=none",
  ],
  Strikethrough: [
    "0 0 20 20 18x18 hidden=true",
    "path d=M13.3 4.23A3.92 3.94 0 0 0 6.7 9.42M13.94 12.97A4.4 2.93 0 1 1 5.71 14.96M2.76 10.3H17.24 width=1.5 fill=none",
  ],
  Link: [
    "0 0 20 20 18x18 hidden=true",
    "path d=M12.09 3.05A3.18 3.18 0 0 1 13.33 3.18H14.73A3.48 3.48 0 0 1 14.73 10.14H8.52A7.34 7.34 0 0 1 6.46 6.54 width=1.45 fill=none transform=rotate(-44.97 13.36 6.66)",
    "path d=M12.09 3.05A3.18 3.18 0 0 1 13.33 3.18H14.73A3.48 3.48 0 0 1 14.73 10.14H8.52A7.34 7.34 0 0 1 6.46 6.54 width=1.45 fill=none transform=rotate(180 10 10) rotate(-44.97 13.36 6.66)",
  ],
  "Ordered list": [
    "0 0 20 20 18x18 hidden=true",
    "path d=M7.83 4.3H17.73M7.83 10.8H17.73M7.83 17.21H17.73 width=1.45 fill=none",
    "path d=M2.08 2.81L3.58 2.78V6.48M2.26 6.48H4.65M2.07 13.92A1.34 1.34 0 1 1 4.26 15.28L2.07 17.65H4.88 width=1.14 fill=none",
  ],
  "Bulleted list": [
    "0 0 20 20 18x18 hidden=true",
    "path d=M7.75 3H17.75M7.75 10H17.75M7.75 17H17.75 width=1.5 fill=none",
    "circle cx=3 cy=3 r=1 width=1.5 fill=currentColor",
    "circle cx=3 cy=10 r=1 width=1.5 fill=currentColor",
    "circle cx=3 cy=17 r=1 width=1.5 fill=currentColor",
  ],
  Blockquote: [
    "0 0 20 20 18x18 hidden=true",
    "path d=M2.75 2.88V17.2M6.75 3.8H15.25M6.75 10.3H17.24M6.75 16.25H14.2 width=1.5 fill=none",
  ],
  Code: [
    "0 0 20 20 18x18 hidden=true",
    "path d=M4.89 6.84L1.7 10L4.89 13.16M15.11 6.84L18.3 10L15.11 13.16M11.78 3.83L8.21 16.17 width=1.43 fill=none",
  ],
  "Code block": [
    "0 0 20 20 18x18 hidden=true",
    "path d=M3.45 4.05L1.54 6.23L3.45 8.5M11 4.05L13.02 6.23L11 8.5M8.57 2.29L6.1 10.07M15.3 3.7H18.21V17.2H3.29V12.75 width=1.44 fill=none",
  ],
  "Show formatting": [
    "0 0 20 20 18x18 hidden=true",
    "path d=M0.71 17.06L5.5 2.04L10.54 17.06M2.54 13.05H8.84M12.65 9.64A2.47 2.17 0 0 1 19.33 10.66V17.06 width=1.53 fill=none",
    "path d=M19.33 11.96H15.38C11.78 11.96 11.78 16.98 15.03 16.98Q18.11 16.98 19.04 14.82 width=1.49 fill=none",
  ],
  Emoji: [
    "0 0 20 20 18x18 hidden=true",
    "circle cx=10 cy=10 r=8.25 width=1.5 fill=none",
    "path d=M6.68 12.15Q10 16.53 13.32 12.15 width=1.5 fill=none",
    "circle cx=7.57 cy=7.96 r=1.36 width=1.5 fill=currentColor",
    "circle cx=12.43 cy=7.96 r=1.36 width=1.5 fill=currentColor",
  ],
};

function renderComposer(placeholder?: string) {
  render(
    <BlockKitProvider>
      <RichTextInput
        element={
          {
            type: "rich_text_input",
            action_id: "a1",
            placeholder: placeholder ? { type: "plain_text", text: placeholder } : undefined,
          } as unknown as RichTextInputElement
        }
        blockId="b1"
      />
    </BlockKitProvider>,
  );
}

function richText(text: string): RichTextBlock {
  return {
    type: "rich_text",
    elements: [{ type: "rich_text_section", elements: [{ type: "text", text }] }],
  } as unknown as RichTextBlock;
}

// fixtures/extra/fidelity/rich-text-input/mixed
const mixed = {
  type: "rich_text",
  elements: [
    {
      type: "rich_text_section",
      elements: [
        { type: "text", text: "Bold", style: { bold: true } },
        { type: "text", text: ", " },
        { type: "text", text: "italic", style: { italic: true } },
        { type: "text", text: ", " },
        { type: "text", text: "code", style: { code: true } },
        { type: "text", text: " and " },
        { type: "link", url: "https://example.com", text: "a link" },
      ],
    },
    {
      type: "rich_text_list",
      style: "bullet",
      indent: 0,
      elements: ["A bullet", "Another bullet"].map((text) => ({
        type: "rich_text_section",
        elements: [{ type: "text", text }],
      })),
    },
  ],
} as unknown as RichTextBlock;

/** A rich text input with an initial value; returns its editor. */
function renderValue(initial_value: RichTextBlock, onStateChange?: (s: StateValues) => void) {
  render(
    <BlockKitProvider onStateChange={onStateChange}>
      <RichTextInput
        element={{ type: "rich_text_input", action_id: "a1", initial_value }}
        blockId="b1"
      />
    </BlockKitProvider>,
  );
  return screen.getByRole("textbox");
}

describe("<RichTextInput>", () => {
  it("reports initial_value as rich_text_value state on mount", () => {
    let state: StateValues = {};
    render(
      <BlockKitProvider onStateChange={(s) => (state = s)}>
        <RichTextInput
          element={
            {
              type: "rich_text_input",
              action_id: "a1",
              initial_value: richText("hello"),
            } as unknown as RichTextInputElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(state.b1?.a1).toEqual({ type: "rich_text_input", rich_text_value: richText("hello") });
    expect(screen.getByRole("textbox").textContent).toBe("hello");
  });

  it("shows each section of initial_value on its own line", () => {
    const value = {
      type: "rich_text",
      elements: ["Line 1", "Line 2"].map((text) => ({
        type: "rich_text_section",
        elements: [{ type: "text", text }],
      })),
    } as unknown as RichTextBlock;
    render(
      <BlockKitProvider>
        <RichTextInput
          element={{
            type: "rich_text_input",
            action_id: "a1",
            initial_value: value,
          }}
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    const lines = [...screen.getByRole("textbox").children].map((line) => line.textContent);
    expect(lines).toEqual(["Line 1", "Line 2"]);
  });

  // Slack's HTML has the card's mark on every link in a message, but not on one in the field
  // (extra/fidelity/rich-text-input/mixed).
  it("shows no card when the pointer rests on a link in the field", () => {
    vi.useFakeTimers();
    try {
      renderValue({
        type: "rich_text",
        elements: [
          {
            type: "rich_text_section",
            elements: [{ type: "link", url: "https://example.com/docs", text: "the docs" }],
          },
        ],
      });
      const link = screen.getByRole("link", { name: "the docs" });
      fireEvent.mouseEnter(link);
      act(() => void vi.advanceTimersByTime(1000));
      expect(document.querySelector(".sbk-link-card")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows no card when the pointer rests on a citation in the field", () => {
    vi.useFakeTimers();
    try {
      renderValue({
        type: "rich_text",
        elements: [
          {
            type: "rich_text_section",
            elements: [
              {
                type: "citation",
                url: "https://example.com/source",
                text: "Source",
                index: 1,
                details: {
                  citation_type: "web",
                  display_name: "example.com",
                  title: "A cited page",
                  snippet: "A snippet of the page",
                },
              },
            ],
          },
        ],
      });
      const link = screen.getByRole("link");
      fireEvent.mouseEnter(link);
      fireEvent.mouseEnter(link.parentElement!);
      act(() => void vi.advanceTimersByTime(1000));
      expect(document.querySelector(".sbk-hover-card")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("draws initial_value with its formatting and lists, as Slack's editor does", () => {
    const box = renderValue(mixed);
    expect(box.querySelector("b")?.textContent).toBe("Bold");
    expect(box.querySelector("i")?.textContent).toBe("italic");
    expect(box.querySelector("code")?.textContent).toBe("code");
    expect(box.querySelector("a")?.getAttribute("href")).toBe("https://example.com");
    expect([...box.querySelectorAll("ul > li")].map((li) => li.textContent)).toEqual([
      "A bullet",
      "Another bullet",
    ]);
  });

  it("reports an edited value with its formatting kept", () => {
    let state: StateValues = {};
    const box = renderValue(mixed, (s) => (state = s));
    fireEvent.input(box);
    expect(state.b1?.a1).toEqual({ type: "rich_text_input", rich_text_value: mixed });
  });

  const list = (style: string, indent: number, ...texts: string[]) => ({
    type: "rich_text_list",
    style,
    indent,
    elements: texts.map((text) => ({
      type: "rich_text_section",
      elements: [{ type: "text", text }],
    })),
  });

  it("draws lists of one style as one list, and reports them as they came", () => {
    const value = {
      type: "rich_text",
      elements: [
        list("ordered", 0, "One"),
        list("ordered", 1, "One, a", "One, b"),
        list("ordered", 0, "Two"),
        list("bullet", 2, "Deep"),
      ],
    } as unknown as RichTextBlock;
    let state: StateValues = {};
    const box = renderValue(value, (s) => (state = s));
    expect([...box.children].map((el) => [el.tagName, el.children.length])).toEqual([
      ["OL", 4],
      ["UL", 1],
    ]);
    fireEvent.input(box);
    expect(state.b1?.a1).toEqual({ type: "rich_text_input", rich_text_value: value });
  });

  it("reports the items of a pasted nested list in the order they stand", () => {
    let state: StateValues = {};
    const box = renderValue(richText("x"), (s) => (state = s));
    box.innerHTML =
      "<ul><li>A<ol><li>B</li></ol></li><li>C</li><ul><li>D<ul><li>E</li></ul></li></ul></ul>";
    fireEvent.input(box);
    expect(state.b1?.a1).toEqual({
      type: "rich_text_input",
      rich_text_value: {
        type: "rich_text",
        elements: [
          list("bullet", 0, "A"),
          list("ordered", 1, "B"),
          list("bullet", 0, "C"),
          list("bullet", 1, "D"),
          list("bullet", 2, "E"),
        ],
      },
    });
  });

  it("joins the editor's lines into one section", () => {
    let state: StateValues = {};
    const box = renderValue(richText("first"), (s) => (state = s));
    const line = document.createElement("div");
    line.textContent = "second";
    box.append(line);
    fireEvent.input(box);
    expect(state.b1?.a1).toEqual({
      type: "rich_text_input",
      rich_text_value: richText("first\nsecond"),
    });
  });

  it("presses the formats at the caret, at the start of the value before it's used", () => {
    renderValue(mixed);
    expect(screen.getByRole("button", { name: "Bold" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Italic" }).getAttribute("aria-pressed")).toBe(
      "false",
    );
  });

  it.each([
    [{}, "", "196px"],
    [{ min_lines: 3, max_lines: 5 }, "83.5px", "128.5px"],
  ])("sizes the editor from min_lines and max_lines %j, padding included", (lines, min, max) => {
    render(
      <BlockKitProvider>
        <RichTextInput
          element={
            {
              type: "rich_text_input",
              action_id: "a1",
              ...lines,
            } as RichTextInputElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    const editor = screen.getByRole("textbox");
    expect(editor.style.minHeight).toBe(min);
    expect(editor.style.maxHeight).toBe(max);
  });

  /** A rich text input that may dispatch (as in an input block with dispatch_action), typed into. */
  function typed(
    onAction: NonNullable<Parameters<typeof BlockKitProvider>[0]["onAction"]>,
    text: string,
    triggers?: ("on_enter_pressed" | "on_character_entered")[],
  ) {
    render(
      <BlockKitProvider onAction={onAction}>
        <RichTextInput
          element={
            {
              type: "rich_text_input",
              action_id: "a1",
              __dispatchAction: true,
              ...(triggers ? { dispatch_action_config: { trigger_actions_on: triggers } } : {}),
            } as unknown as RichTextInputElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    const box = screen.getByRole("textbox") as HTMLElement;
    // jsdom doesn't compute layout, so `innerText` isn't populated from `textContent`
    // automatically; the component reads `innerText`, so set it directly for the test.
    Object.defineProperty(box, "innerText", { value: text, configurable: true });
    box.textContent = text;
    fireEvent.input(box);
    return box;
  }

  const action = (text: string) =>
    expect.objectContaining({
      type: "rich_text_input",
      action_id: "a1",
      block_id: "b1",
      rich_text_value: richText(text),
    });

  // Slack's dispatch_action_config defaults to on_enter_pressed: typing alone sends nothing.
  it("sends its action on Enter by default, not while typing", async () => {
    const onAction = vi.fn();
    const box = typed(onAction, "typed text");
    expect(onAction).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter" });
    await Promise.resolve();
    expect(onAction).toHaveBeenCalledWith(action("typed text"), expect.anything());
  });

  it("keeps Shift+Enter for a new line", async () => {
    const onAction = vi.fn();
    const box = typed(onAction, "line");
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    await Promise.resolve();
    expect(onAction).not.toHaveBeenCalled();
  });

  it("sends one action once typing pauses, for on_character_entered", async () => {
    vi.useFakeTimers();
    try {
      const onAction = vi.fn();
      typed(onAction, "hi", ["on_character_entered"]);
      expect(onAction).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(300);
      expect(onAction).toHaveBeenCalledTimes(1);
      expect(onAction).toHaveBeenCalledWith(action("hi"), expect.anything());
    } finally {
      vi.useRealTimers();
    }
  });

  it("uses the placeholder text as the accessible label when no action_id-derived label is set", () => {
    render(
      <BlockKitProvider>
        <RichTextInput
          element={
            {
              type: "rich_text_input",
              action_id: "a1",
              placeholder: { type: "plain_text", text: "Write a message" },
            } as unknown as RichTextInputElement
          }
          blockId="b1"
        />
      </BlockKitProvider>,
    );
    expect(screen.getByRole("textbox", { name: "Write a message" })).toBeTruthy();
  });

  describe("composer", () => {
    // fixtures/extra/modal/dispatch-rich-text and contexts/rich_text_input/modal-input@focus-richtext-1+dark
    it("darkens its border on focus instead of drawing the fields' focus ring, as Slack does", () => {
      const focus = cssRulesWith("base.css", ".sbk-rich-text-input:focus-within").join("");
      expect(focus).not.toContain("var(--sbk-focus-shadow)");
      expect(focus).toContain("border-color: var(--sbk-composer-border-focus)");
    });

    it("shows the formatting bar until Aa hides it, and brings it back", () => {
      renderComposer();
      const aa = screen.getByRole("button", { name: "Show formatting" });
      expect(aa.getAttribute("aria-pressed")).toBe("true");
      expect(screen.getByRole("toolbar", { name: "Formatting" })).toBeTruthy();

      fireEvent.click(aa);
      expect(aa.getAttribute("aria-pressed")).toBe("false");
      expect(screen.queryByRole("toolbar", { name: "Formatting" })).toBeNull();

      fireEvent.click(aa);
      expect(aa.getAttribute("aria-pressed")).toBe("true");
      expect(screen.getByRole("toolbar", { name: "Formatting" })).toBeTruthy();
    });

    it("puts Aa and Emoji in Slack's composer actions row", () => {
      renderComposer();
      const row = screen.getByRole("toolbar", { name: "Composer actions" });
      expect(row.contains(screen.getByRole("button", { name: "Show formatting" }))).toBe(true);
      expect(row.contains(screen.getByRole("button", { name: "Emoji" }))).toBe(true);
    });

    // Our own glyphs, tuned against Slack's pixels (the browser tests in tools/visual, "rich text
    // toolbar drawings", probe their strokes and paint; the visual comparison checks them against
    // Slack's screenshots). Each shape as its tag, its geometry, the stroke width it draws with
    // and any rotation around it.
    it("draws each formatting and composer glyph from our own shapes", () => {
      renderComposer();
      const drawing = (name: string) => {
        const svg = screen.getByRole("button", { name }).querySelector("svg")!;
        const shapes = [...svg.querySelectorAll("path, circle, ellipse, rect, line, polygon")];
        return [
          `${svg.getAttribute("viewBox")} ${svg.getAttribute("width")}x${svg.getAttribute("height")} hidden=${svg.getAttribute("aria-hidden")}`,
          ...shapes.map((shape) => {
            const geometry = ["d", "cx", "cy", "r", "rx", "ry"]
              .filter((name) => shape.hasAttribute(name))
              .map((name) => `${name}=${shape.getAttribute(name)}`);
            const width = shape.closest("[stroke-width]")?.getAttribute("stroke-width");
            const turns: (string | null)[] = [];
            for (let e: Element | null = shape.parentElement; e && e !== svg; e = e.parentElement) {
              if (e.hasAttribute("transform")) turns.unshift(e.getAttribute("transform"));
            }
            const paint = shape.closest("[fill]")?.getAttribute("fill");
            return [shape.tagName.toLowerCase(), ...geometry, `width=${width}`, `fill=${paint}`]
              .concat(turns.length ? [`transform=${turns.join(" ")}`] : [])
              .join(" ");
          }),
        ];
      };
      const names = [
        "Bold",
        "Italic",
        "Underline",
        "Strikethrough",
        "Link",
        "Ordered list",
        "Bulleted list",
        "Blockquote",
        "Code",
        "Code block",
        "Show formatting",
        "Emoji",
      ];
      expect(Object.fromEntries(names.map((name) => [name, drawing(name)]))).toEqual(GLYPHS);
    });

    it("marks Emoji unavailable, since there's no picker yet", () => {
      renderComposer();
      expect(screen.getByRole("button", { name: "Emoji" }).getAttribute("aria-disabled")).toBe(
        "true",
      );
    });

    it("shows the placeholder as text until something is typed", () => {
      renderComposer("Write something");
      expect(screen.getByText("Write something")).toBeTruthy();

      const box = screen.getByRole("textbox") as HTMLElement;
      Object.defineProperty(box, "innerText", { value: "hi", configurable: true });
      box.textContent = "hi";
      fireEvent.input(box);
      expect(screen.queryByText("Write something")).toBeNull();
    });

    // fixtures/contexts/rich_text_input/modal-input
    it("shows Slack's own placeholder when the payload sets none", () => {
      renderComposer();
      expect(screen.getByText("Write something")).toBeTruthy();
    });
  });
});
