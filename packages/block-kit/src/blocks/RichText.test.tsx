import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BlockKitProvider } from "../context";
import { RichText } from "./RichText";

afterEach(cleanup);

describe("<RichText>", () => {
  it("renders a section with styled text leaves", () => {
    const block = {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_section",
          elements: [
            { type: "text", text: "bold", style: { bold: true } },
            { type: "text", text: " and " },
            { type: "text", text: "italic", style: { italic: true } },
          ],
        },
      ],
    };
    render(<RichText block={block as never} blockId="b1" index={0} />);
    expect(screen.getByText("bold").tagName).toBe("B");
    expect(screen.getByText("italic").tagName).toBe("I");
  });

  it("shows an unresolved channel's locked pill only for an id long enough to be one", () => {
    const block = {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_section",
          elements: [
            { type: "channel", channel_id: "C0123456789" },
            { type: "text", text: " " },
            { type: "channel", channel_id: "C123" },
          ],
        },
      ],
    };
    const { container } = render(<RichText block={block as never} blockId="b1" index={0} />);
    expect(screen.getAllByText("Private channel")).toHaveLength(1);
    expect(container.querySelector(".sbk-mention--raw")?.textContent).toBe("#C123");
  });

  it("renders a tag as a pill holding its text", () => {
    const block = {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_section",
          elements: [
            { type: "text", text: "See " },
            { type: "tag", text: "In progress", color: "blue" },
          ],
        },
      ],
    };
    render(<RichText block={block as never} blockId="b1" index={0} />);
    const tag = screen.getByText("In progress");
    expect(tag.tagName).toBe("SPAN");
    expect(tag.className).toBe("sbk-rich-text__tag sbk-rich-text__tag--blue");
  });

  // extra/rich-text/tag-colors
  describe("a tag", () => {
    const tag = (fields: object) => {
      const block = {
        type: "rich_text",
        elements: [
          { type: "rich_text_section", elements: [{ type: "tag", text: "Late", ...fields }] },
        ],
      };
      const { container } = render(<RichText block={block as never} blockId="b1" index={0} />);
      return container.querySelector(".sbk-rich-text__tag")!;
    };

    it.each(["gray", "brown", "purple", "indigo", "blue", "green", "yellow", "orange", "red"])(
      "has a look of its own in %s",
      (color) => {
        expect(tag({ color }).className).toBe(`sbk-rich-text__tag sbk-rich-text__tag--${color}`);
      },
    );

    it.each([undefined, "pink", "constructor", 3, { name: "red" }])(
      "is plain with the color %j",
      (color) => {
        expect(tag({ color }).className).toBe("sbk-rich-text__tag");
      },
    );

    // Around the pill, a line through the text would stop at it.
    it("holds the styles of its text inside the pill", () => {
      expect(tag({ style: { bold: true, strike: true } }).innerHTML).toBe("<b><s>Late</s></b>");
    });
  });

  it("renders a Salesforce data field as Slack's pill for a record it can't reach", () => {
    const block = {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_section",
          elements: [
            { type: "text", text: "See " },
            {
              type: "salesforce_data_field",
              salesforce_record_id: "001000000000001",
              salesforce_field_label: "Amount",
              salesforce_include_field_label: true,
            },
          ],
        },
      ],
    };
    render(<RichText block={block as never} blockId="b1" index={0} />);
    const field = screen.getByText("Record was deleted");
    expect(field.className).toBe("sbk-rich-text__salesforce sbk-rich-text__salesforce--disabled");
    expect(field.getAttribute("data-id")).toBe("001000000000001");
    expect(field.querySelector("svg")?.getAttribute("aria-hidden")).toBe("true");
  });

  // Our own cloud, tuned against Slack's pixels (the browser tests in tools/visual, "salesforce
  // cloud drawing", pin its edges and paint; the visual comparison checks it against Slack's
  // screenshots).
  it("draws Salesforce's cloud from six of our own circles, filled in the text color", () => {
    const block = {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_section",
          elements: [{ type: "salesforce_data_field", salesforce_record_id: "001000000000001" }],
        },
      ],
    };
    render(<RichText block={block as never} blockId="b1" index={0} />);
    const svg = screen.getByText("Record was deleted").querySelector("svg")!;
    const group = svg.querySelector("g")!;
    expect({
      viewBox: svg.getAttribute("viewBox"),
      hidden: svg.getAttribute("aria-hidden"),
      shapes: [...svg.querySelectorAll("path, circle, rect, polygon, ellipse")].map((s) =>
        s.tagName.toLowerCase(),
      ),
      fill: group.getAttribute("fill"),
      circles: [...group.querySelectorAll("circle")].map((c) =>
        ["cx", "cy", "r"].map((name) => Number(c.getAttribute(name))),
      ),
    }).toEqual({
      viewBox: "0 0 20 20",
      hidden: "true",
      shapes: ["circle", "circle", "circle", "circle", "circle", "circle"],
      fill: "currentColor",
      circles: [
        [4.66, 10.85, 3.72],
        [7.39, 6.61, 3.77],
        [14.29, 8.39, 4.55],
        [14.54, 12.11, 3.33],
        [8.37, 13, 3.66],
        [10.02, 9.87, 3.5],
      ],
    });
  });

  it("renders a link leaf", () => {
    const block = {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_section",
          elements: [{ type: "link", url: "https://slack.com", text: "Slack" }],
        },
      ],
    };
    render(<RichText block={block as never} blockId="b1" index={0} />);
    expect(screen.getByRole("link", { name: "Slack" }).getAttribute("href")).toBe(
      "https://slack.com",
    );
  });

  // extra/rich-text/more-styles
  it("draws a truncated link as a chip, with only its text linked", () => {
    const draw = (truncated: unknown) => {
      const link = { type: "link", url: "https://example.com/page", text: "A page", truncated };
      const block = {
        type: "rich_text",
        elements: [{ type: "rich_text_section", elements: [link] }],
      };
      return render(<RichText block={block as never} blockId="b1" index={0} />).container;
    };
    const container = draw(true);
    const chip = container.querySelector(".sbk-rich-text__slug--url")!;
    expect(chip.firstElementChild!.tagName).toBe("svg");
    const link = screen.getByRole("link", { name: "A page" });
    expect(chip.contains(link)).toBe(true);
    expect(link.getAttribute("href")).toBe("https://example.com/page");
    expect(draw(false).querySelector(".sbk-rich-text__slug--url")).toBeNull();
  });

  it("renders a plain preformatted block without a language, relying on native pre-wrap for blank lines", () => {
    const block = {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_preformatted",
          elements: [{ type: "text", text: "line one\n\nline two" }],
        },
      ],
    };
    const { container } = render(<RichText block={block as never} blockId="b1" index={0} />);
    const pre = container.querySelector(".sbk-rich-text__pre");
    expect(pre).toBeTruthy();
    // Plain preformatted text is passed through as-is: `white-space: pre-wrap` on the <pre> renders
    // each literal `\n` as a real line natively, with no custom spacer spans needed.
    expect(pre?.querySelectorAll(".sbk-rich-text__br")).toHaveLength(0);
    expect(pre?.textContent).toBe("line one\n\nline two");
    // A copy-button overlay is always present on a plain preformatted block.
    expect(container.querySelector(".sbk-rich-text__pre-copy")).toBeTruthy();
  });

  // catalog/rich-text/kitchen-sink@focus-copy-1: Slack's copy control is a button the keyboard
  // reaches, with the focus ring; @poke-copy-1: it's named "Copy".
  it("lets the keyboard reach a plain preformatted block's copy button", () => {
    const block = {
      type: "rich_text",
      elements: [{ type: "rich_text_preformatted", elements: [{ type: "text", text: "x" }] }],
    };
    render(<RichText block={block as never} blockId="b1" index={0} />);
    const copy = screen.getByRole("button", { name: "Copy" });
    copy.focus();
    expect(document.activeElement).toBe(copy);
  });

  // catalog/rich-text/kitchen-sink@hover-copy-1: Slack names the button in a tooltip, "Copy".
  it("names a preformatted block's copy button in a tooltip on hover", () => {
    vi.useFakeTimers();
    try {
      const block = {
        type: "rich_text",
        elements: [{ type: "rich_text_preformatted", elements: [{ type: "text", text: "x" }] }],
      };
      render(<RichText block={block as never} blockId="b1" index={0} />);
      fireEvent.mouseEnter(screen.getByRole("button", { name: "Copy" }));
      act(() => vi.advanceTimersByTime(500));
      expect(screen.getByRole("tooltip").textContent).toBe("Copy");
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders a preformatted block with a Builder-only language as code chrome", () => {
    const block = {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_preformatted",
          language: "typescript",
          elements: [{ type: "text", text: "const x = 1;" }],
        },
      ],
    };
    const { container } = render(<RichText block={block as never} blockId="b1" index={0} />);
    expect(container.querySelector(".sbk-code-block")).toBeTruthy();
    expect(screen.getByText("TypeScript")).toBeTruthy();
    expect(screen.getByText("const x = 1;")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy" })).toBeTruthy();
  });

  it("renders a quote block", () => {
    const block = {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_quote",
          elements: [{ type: "text", text: "A quote" }],
        },
      ],
    };
    const { container } = render(<RichText block={block as never} blockId="b1" index={0} />);
    expect(container.querySelector(".sbk-rich-text__quote")?.textContent).toBe("A quote");
  });

  // extra/rich-text/more-styles
  describe("a quote with a border", () => {
    const quote = (text: string, border?: number) => ({
      type: "rich_text_quote",
      border,
      elements: [{ type: "text", text }],
    });
    const list = (text: string, border: number) => ({
      type: "rich_text_list",
      style: "bullet",
      border,
      elements: [{ type: "rich_text_section", elements: [{ type: "text", text }] }],
    });
    const draw = (elements: object[]) =>
      render(
        <RichText block={{ type: "rich_text", elements } as never} blockId="b1" index={0} />,
      ).container.querySelector(".sbk-rich-text")!;
    const outer = (root: Element) => [...root.children].map((el) => [el.tagName, el.textContent]);

    it("stands in a second one, which the quotes beside it join", () => {
      const root = draw([quote("a "), quote("b ", 1), quote("c", 0), list("d", 0)]);
      expect(outer(root)).toEqual([
        ["BLOCKQUOTE", "a b c"],
        ["UL", "d"],
      ]);
      const inner = [...root.querySelectorAll("blockquote blockquote")];
      expect(inner.map((el) => el.textContent)).toEqual(["b "]);
    });

    it("shares that one with the bordered lists around it", () => {
      const root = draw([quote("a ", 1), list("b ", 1), quote("c", 1)]);
      expect(outer(root)).toEqual([["BLOCKQUOTE", "a b c"]]);
      expect(root.querySelectorAll("blockquote blockquote")).toHaveLength(2);
    });

    // extra/rich-text/bordered-quote-between-lists
    it("joins the bordered lists before and after it", () => {
      const root = draw([list("a ", 1), quote("b ", 1), list("c ", 1), quote("d"), list("e", 0)]);
      expect(outer(root)).toEqual([
        ["BLOCKQUOTE", "a b c d"],
        ["UL", "e"],
      ]);
      const inner = [...root.querySelectorAll("blockquote blockquote")];
      expect(inner.map((el) => el.textContent)).toEqual(["b "]);
    });

    it("stays apart from text", () => {
      const text = { type: "rich_text_section", elements: [{ type: "text", text: "b" }] };
      expect(outer(draw([quote("a", 1), text, quote("c")]))).toEqual([
        ["BLOCKQUOTE", "a"],
        ["DIV", "b"],
        ["BLOCKQUOTE", "c"],
      ]);
    });
  });

  // extra/fidelity/rich-text/line-breaks
  it("draws a gap for each line break after the first in a row", () => {
    const drawn = (...texts: string[]) => {
      const elements = texts.map((text) => ({
        type: "rich_text_section",
        elements: [{ type: "text", text }],
      }));
      const block = { type: "rich_text", elements };
      const { container } = render(<RichText block={block as never} blockId="b1" index={0} />);
      for (const br of container.querySelectorAll("br")) br.replaceWith("/");
      for (const gap of container.querySelectorAll(".sbk-rich-text__br")) gap.replaceWith("_");
      return container.textContent;
    };
    expect(drawn("a\nb")).toBe("a/b");
    expect(drawn("a\n\nb")).toBe("a_b");
    expect(drawn("a\n\n\n\nb")).toBe("a___b");
    // At the start of the block none is drawn; at the start of a later section one leaves a gap.
    expect(drawn("\n\na\n\n\n")).toBe("a__");
    expect(drawn("a", "\nb")).toBe("a_b");
  });

  it("nests rich_text_list runs into a single tree by indent", () => {
    const block = {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_list",
          style: "bullet",
          indent: 0,
          elements: [{ type: "rich_text_section", elements: [{ type: "text", text: "Top" }] }],
        },
        {
          type: "rich_text_list",
          style: "bullet",
          indent: 1,
          elements: [{ type: "rich_text_section", elements: [{ type: "text", text: "Nested" }] }],
        },
      ],
    };
    const { container } = render(<RichText block={block as never} blockId="b1" index={0} />);
    const outerList = container.querySelector(".sbk-rich-list");
    expect(outerList?.tagName).toBe("UL");
    const nestedList = outerList?.querySelector(".sbk-rich-list");
    expect(nestedList).toBeTruthy();
    expect(nestedList?.textContent).toBe("Nested");
  });

  it("tags each bullet list with its indent, which picks Slack's dot, ring or square", () => {
    const list = (indent: number, text: string) => ({
      type: "rich_text_list",
      style: "bullet",
      indent,
      elements: [{ type: "rich_text_section", elements: [{ type: "text", text }] }],
    });
    const block = {
      type: "rich_text",
      elements: [list(0, "Top"), list(1, "Nested"), list(2, "Deeper")],
    };
    const { container } = render(<RichText block={block as never} blockId="b1" index={0} />);
    const indents = [...container.querySelectorAll("ul.sbk-rich-list")].map((ul) =>
      ul.getAttribute("data-indent"),
    );
    expect(indents).toEqual(["0", "1", "2"]);
  });

  it("renders an ordered list honoring an offset", () => {
    const block = {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_list",
          style: "ordered",
          indent: 0,
          offset: 2,
          elements: [
            { type: "rich_text_section", elements: [{ type: "text", text: "Third" }] },
            { type: "rich_text_section", elements: [{ type: "text", text: "Fourth" }] },
          ],
        },
      ],
    };
    const { container } = render(<RichText block={block as never} blockId="b1" index={0} />);
    expect(container.querySelector(".sbk-rich-list")?.getAttribute("start")).toBe("3");
  });

  // extra/fidelity/rich-text-rich-text-list/many-items: after ten items, a list with offset 2 that
  // continues them is numbered 11, not 3.
  it("keeps counting a list that continues the one before it, whatever its offset", () => {
    const item = (text: string) => ({
      type: "rich_text_section",
      elements: [{ type: "text", text }],
    });
    const block = {
      type: "rich_text",
      elements: [
        { type: "rich_text_list", style: "ordered", indent: 0, elements: [item("1"), item("2")] },
        { type: "rich_text_list", style: "bullet", indent: 1, elements: [item("Nested")] },
        {
          type: "rich_text_list",
          style: "ordered",
          indent: 0,
          offset: 7,
          elements: [item("Continued")],
        },
      ],
    };
    const { container } = render(<RichText block={block as never} blockId="b1" index={0} />);
    const lists = container.querySelectorAll("ol.sbk-rich-list");
    expect(lists).toHaveLength(1);
    expect(screen.getByText("Continued").closest("li")?.hasAttribute("value")).toBe(false);
  });

  // extra/fidelity/rich-text-rich-text-preformatted/mixed: like a bordered list, Slack draws a
  // preformatted block with `border: 1` inside a quote.
  it("draws a preformatted block with a border inside a quote", () => {
    const pre = (border?: number) => ({
      type: "rich_text_preformatted",
      ...(border !== undefined && { border }),
      elements: [{ type: "text", text: border ? "Bordered" : "Plain" }],
    });
    const block = { type: "rich_text", elements: [pre(1), pre()] };
    render(<RichText block={block as never} blockId="b1" index={0} />);
    expect(screen.getByText("Bordered").closest("blockquote")).toBeTruthy();
    expect(screen.getByText("Plain").closest("blockquote")).toBeNull();
  });

  it("draws a user mention as Slack's loading skeleton while there's no user resolver", () => {
    const block = {
      type: "rich_text",
      elements: [{ type: "rich_text_section", elements: [{ type: "user", user_id: "U999" }] }],
    };
    const { container } = render(<RichText block={block as never} blockId="b1" index={0} />);
    const pending = container.querySelector(".sbk-mention--unresolved");
    expect(pending?.textContent).toBe("");
    expect(pending?.getAttribute("aria-label")).toBe("@U999");
    expect(container.querySelector(".sbk-mention--missing")).toBeNull();
  });

  it("draws nothing for a team mention, as Slack does for a workspace it can't look up", () => {
    // extra/fidelity/rich-text-team/default: Slack's section holds only "See ", with no element
    // after it, in both themes.
    const block = {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_section",
          elements: [
            { type: "text", text: "See " },
            { type: "team", team_id: "T0123456789" },
          ],
        },
      ],
    };
    const { container } = render(<RichText block={block as never} blockId="b1" index={0} />);
    const section = container.querySelector(".sbk-rich-text__section");
    expect(section?.textContent).toBe("See ");
    expect(section?.children).toHaveLength(0);
  });

  it("draws a user the resolver doesn't know as Slack's missing-user outline, and a known one as text", () => {
    // Once Slack's lookup settles on a user that doesn't exist, it swaps the grey skeleton for an
    // empty outline (c-missing_text--non-existent in extra/fidelity/rich-text-rich-text-list).
    const block = {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_section",
          elements: [
            { type: "user", user_id: "U999" },
            { type: "text", text: " " },
            { type: "user", user_id: "U123" },
          ],
        },
      ],
    };
    const { container } = render(
      <BlockKitProvider resolvers={{ user: (id) => (id === "U123" ? "Ada" : undefined) }}>
        <RichText block={block as never} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    const missing = container.querySelector(".sbk-mention--missing");
    expect(missing?.textContent).toBe("");
    expect(missing?.getAttribute("aria-label")).toBe("@U999");
    expect(container.querySelector(".sbk-mention--unresolved")).toBeNull();
    expect(screen.getByText("@Ada")).toBeTruthy();
  });

  // extra/rich-text/more-styles
  it("reads 'user not found' for a user from an LLM whom the resolver doesn't know", () => {
    const user = { type: "user", user_id: "U0123456789", from_llm: true };
    const block = {
      type: "rich_text",
      elements: [{ type: "rich_text_section", elements: [user] }],
    };
    const draw = (resolvers?: object) =>
      render(
        <BlockKitProvider resolvers={resolvers}>
          <RichText block={block as never} blockId="b1" index={0} />
        </BlockKitProvider>,
      ).container;
    const chip = draw({ user: () => undefined }).querySelector(".sbk-mention--not-found")!;
    expect(chip.textContent!.trim()).toBe("user not found");
    expect(chip.querySelector("svg")).toBeTruthy();
    // One it knows is an ordinary mention, and without a resolver nothing says who exists.
    expect(draw({ user: () => "Ada Lovelace" }).textContent).toBe("@Ada Lovelace");
    expect(draw().querySelector(".sbk-mention--unresolved")).toBeTruthy();
  });

  it("draws a canvas user mention as a user mention", () => {
    // extra/fidelity/rich-text-canvas-user-mention: Slack draws the same missing-user outline
    // (c-missing_text--non-existent) for a canvas user mention of someone who doesn't exist.
    const block = {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_section",
          elements: [
            { type: "canvas_user_mention", user_id: "U999" },
            { type: "text", text: " " },
            { type: "canvas_user_mention", user_id: "U123" },
          ],
        },
      ],
    };
    const { container } = render(
      <BlockKitProvider resolvers={{ user: (id) => (id === "U123" ? "Ada" : undefined) }}>
        <RichText block={block as never} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    expect(container.querySelector(".sbk-mention--missing")?.getAttribute("aria-label")).toBe(
      "@U999",
    );
    expect(screen.getByText("@Ada")).toBeTruthy();
  });

  it("renders a date leaf formatted for the given time zone", () => {
    const block = {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_section",
          elements: [{ type: "date", timestamp: 1392734382, format: "{date_short} at {time}" }],
        },
      ],
    };
    render(
      <BlockKitProvider timeZone="UTC">
        <RichText block={block as never} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    expect(screen.getByText(/Feb 18, 2014/)).toBeTruthy();
  });

  // extra/rich-text/more-styles
  it.each([
    ["America/New_York", "2026-01-01 5:00 AM"],
    [undefined, "2026-01-01 10:00 AM"],
    ["Nowhere/Known", "2026-01-01 10:00 AM"],
    [5, "2026-01-01 10:00 AM"],
  ])("shows a date with the timezone %j as %s", (timezone, shown) => {
    const date = { type: "date", timestamp: 1767261600, format: "{date_num} {time}", timezone };
    const block = {
      type: "rich_text",
      elements: [{ type: "rich_text_section", elements: [date] }],
    };
    const { container } = render(
      <BlockKitProvider timeZone="UTC">
        <RichText block={block as never} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    // The time's space is a narrow one in some versions of the browser's data.
    expect(container.textContent!.replace(/\s/g, " ")).toBe(shown);
  });

  it("links a date with a url as Slack's plain date link, not an underlined one", () => {
    // extra/fidelity/rich-text-date/mixed: Slack's `mrkdwn_date` link has no underline.
    const block = {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_section",
          elements: [
            {
              type: "date",
              timestamp: 1392734382,
              format: "{date_short}",
              url: "https://example.com",
            },
            { type: "link", url: "https://example.org", text: "Docs" },
          ],
        },
      ],
    };
    render(
      <BlockKitProvider timeZone="UTC">
        <RichText block={block as never} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    const link = screen.getByRole("link", { name: "Feb 18, 2014" });
    expect(link.classList.contains("sbk-link--date")).toBe(true);
    // A link element stays an ordinary, underlined link.
    expect(screen.getByRole("link", { name: "Docs" }).className).toBe("sbk-link");
  });

  it("renders jumbo emoji when a section consists only of emoji", () => {
    const block = {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_section",
          elements: [{ type: "emoji", name: "tada" }],
        },
      ],
    };
    const { container } = render(<RichText block={block as never} blockId="b1" index={0} />);
    expect(container.querySelector(".sbk-rich-text__jumbo-emoji")).toBeTruthy();
  });

  it("takes an emoji's skin tone from its unicode, as Slack does", () => {
    const block = {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_section",
          elements: [
            { type: "emoji", name: "wave", unicode: "1f44b-1f3fd" },
            { type: "text", text: " hi" },
          ],
        },
      ],
    };
    render(<RichText block={block as never} blockId="b1" index={0} />);
    const wave = screen.getByAltText(":wave::skin-tone-4:") as HTMLImageElement;
    expect(wave.src).toContain("1f44b-1f3fd.png");
  });

  describe("a list with a border", () => {
    const text = (value: string) => ({ type: "text", text: value });
    const section = (value: string) => ({ type: "rich_text_section", elements: [text(value)] });
    const bordered = {
      type: "rich_text_list",
      style: "ordered",
      indent: 0,
      border: 1,
      elements: [section("First"), section("Second")],
    };

    it("shares one quote with the quote that follows it, as Slack groups them", () => {
      const block = {
        type: "rich_text",
        elements: [bordered, { type: "rich_text_quote", elements: [text("Quoted text")] }],
      };
      render(<RichText block={block as never} blockId="b1" index={0} />);
      const quote = screen.getByText("Quoted text").closest("blockquote");
      expect(quote).toBeTruthy();
      expect(screen.getByText("First").closest("blockquote")).toBe(quote);
    });

    // extra/fidelity/rich-text-rich-text-quote/in-a-row
    it("shares one quote with the quotes before and after it, and not with one before a plain list", () => {
      const quote = (value: string) => ({ type: "rich_text_quote", elements: [text(value)] });
      const block = {
        type: "rich_text",
        elements: [
          quote("One"),
          quote("Two"),
          bordered,
          quote("Three"),
          { type: "rich_text_section", elements: [text("Between")] },
          quote("Four"),
          { ...bordered, border: 0 },
        ],
      };
      const { container } = render(<RichText block={block as never} blockId="b1" index={0} />);
      expect(
        [...container.querySelectorAll("blockquote")].map((element) => element.textContent),
      ).toEqual(["OneTwoFirstSecondThree", "Four"]);
    });

    it("sits in a quote of its own when nothing quoted follows", () => {
      const block = { type: "rich_text", elements: [bordered, section("After")] };
      render(<RichText block={block as never} blockId="b1" index={0} />);
      expect(screen.getByText("First").closest("blockquote")).toBeTruthy();
      expect(screen.getByText("After").closest("blockquote")).toBeNull();
    });

    it("leaves a list without a border outside any quote", () => {
      const block = {
        type: "rich_text",
        elements: [
          { ...bordered, border: 0 },
          { type: "rich_text_quote", elements: [text("Quoted text")] },
        ],
      };
      render(<RichText block={block as never} blockId="b1" index={0} />);
      expect(screen.getByText("First").closest("blockquote")).toBeNull();
    });

    const list = (value: string, props: Record<string, unknown> = {}) => ({
      type: "rich_text_list",
      style: "ordered",
      indent: 0,
      elements: [section(value)],
      ...props,
    });
    const renderElements = (...elements: unknown[]) =>
      render(<RichText block={{ type: "rich_text", elements } as never} blockId="b1" index={0} />);
    const listOf = (value: string) => screen.getByText(value).closest("ol, ul");
    const quoteOf = (value: string) => screen.getByText(value).closest("blockquote");

    // extra/fidelity/rich-text-rich-text-list/many-items.
    it("isn't continued by a list without one, which counts from its own offset", () => {
      renderElements(
        bordered,
        list("Nested", { style: "bullet", indent: 1 }),
        list("Third", { offset: 2 }),
        { type: "rich_text_quote", elements: [text("Quoted text")] },
      );
      expect(quoteOf("Nested")).toBe(quoteOf("First"));
      expect(quoteOf("First")).not.toBeNull();
      expect(quoteOf("Third")).toBeNull();
      expect(listOf("Third")?.getAttribute("start")).toBe("3");
      expect(quoteOf("Quoted text")).not.toBeNull();
      expect(quoteOf("Quoted text")).not.toBe(quoteOf("First"));
    });

    it("doesn't continue a list without one", () => {
      renderElements(list("Plain"), list("Bordered", { border: 1, offset: 4 }));
      expect(quoteOf("Plain")).toBeNull();
      expect(quoteOf("Bordered")).not.toBeNull();
      expect(listOf("Bordered")?.getAttribute("start")).toBe("5");
    });

    it("shares one quote with a bordered list of another style", () => {
      renderElements(bordered, list("Bullet", { style: "bullet", border: 1 }));
      expect(quoteOf("Bullet")).not.toBeNull();
      expect(quoteOf("Bullet")).toBe(quoteOf("First"));
    });

    it("leaves a list of another style without a border outside its quote", () => {
      renderElements(bordered, list("Bullet", { style: "bullet" }));
      expect(quoteOf("Bullet")).toBeNull();
    });

    it("makes no difference to a nested list, which still continues", () => {
      renderElements(
        bordered,
        list("Nested", { style: "bullet", indent: 1, border: 1 }),
        list("Nested too", { style: "bullet", indent: 1 }),
      );
      expect(listOf("Nested too")).toBe(listOf("Nested"));
    });
  });

  // extra/fidelity/rich-text-{workflow-mention,message-mention,file,canvas,work-object-mention,
  // attachment-mention}/default: what Slack shows for each when it can't look the entity up.
  describe("an entity a renderer outside Slack can't look up", () => {
    const renderEntity = (leaf: Record<string, unknown>) =>
      render(
        <RichText
          block={
            {
              type: "rich_text",
              elements: [
                { type: "rich_text_section", elements: [{ type: "text", text: "See " }, leaf] },
              ],
            } as never
          }
          blockId="b1"
          index={0}
        />,
      );

    it.each([
      [
        "a workflow as deleted",
        { type: "workflow_mention", workflow_id: "Wf0123456789", text: "Run the workflow" },
        "Deleted workflow",
      ],
      [
        "a message as private",
        { type: "message_mention", channel_id: "C0123456789", message_ts: "1767261600.000100" },
        "Private message",
      ],
      ["a file as hidden", { type: "file", file_id: "F0123456789", text: "A file" }, "Hidden file"],
    ])("shows %s, greyed out", (_, leaf, label) => {
      renderEntity(leaf);
      const slug = screen.getByText(label).closest(".sbk-rich-text__slug");
      expect(slug?.classList.contains("sbk-rich-text__slug--disabled")).toBe(true);
    });

    it("shows Slack's label in place of the payload's text", () => {
      renderEntity({ type: "workflow_mention", workflow_id: "Wf0123456789", text: "Run it" });
      expect(screen.queryByText("Run it")).toBeNull();
    });

    it.each([
      ["a canvas", { type: "canvas", file_id: "F0123456789", text: "A canvas" }, "Private canvas"],
      [
        "a list",
        { type: "list_record", file_id: "F0123456789", text: "A list record" },
        "Private list",
      ],
    ] as const)("shows %s as private, in the link colour", (_, leaf, label) => {
      renderEntity(leaf);
      const slug = screen.getByText(label).closest(".sbk-rich-text__slug");
      expect(slug).toBeTruthy();
      expect(slug?.classList.contains("sbk-rich-text__slug--disabled")).toBe(false);
    });

    // extra/fidelity/rich-text-citation/default: "1 · 🔗 example.com", linked to the source.
    it("links a citation to its source, as its index and the source's name", () => {
      renderEntity({
        type: "citation",
        url: "https://example.com/source",
        text: "Source",
        index: 1,
        details: { citation_type: "web", display_name: "example.com", title: "A cited page" },
      });
      const link = screen.getByRole("link");
      expect(link.getAttribute("href")).toBe("https://example.com/source");
      expect(link.textContent).toBe("1·example.com");
      expect(link.querySelector("b")?.textContent).toBe("1");
      expect(link.querySelector("svg")).toBeTruthy();
    });

    it("names a citation's source by its text when it has no display name", () => {
      renderEntity({
        type: "citation",
        url: "https://example.com/source",
        text: "Source",
        index: 2,
      });
      expect(screen.getByRole("link").textContent).toBe("2·Source");
    });

    // extra/fidelity/rich-text-citation/known-types and not-found
    describe("a citation of another kind of source", () => {
      const citation = (details: object, fields?: object) =>
        renderEntity({
          type: "citation",
          url: "https://example.com/source",
          text: "Source",
          index: 2,
          details,
          ...fields,
        });
      const app = {
        citation_type: "external",
        app_name: "Example Tracker",
        app_icon_url: "https://example.com/icon.png",
      };
      const message = { citation_type: "message", channel: "C0123456789", message_ts: "1.2" };
      const link = () => screen.getByRole("link");
      const card = () => document.querySelector(".sbk-hover-card");
      const rest = () => {
        fireEvent.mouseEnter(link().parentElement!);
        act(() => vi.advanceTimersByTime(1000));
      };
      beforeEach(() => vi.useFakeTimers());
      afterEach(() => vi.useRealTimers());

      it("shows an app's icon in place of the link icon, and names the source for screen readers", () => {
        citation(app);
        expect(link().getAttribute("href")).toBe("https://example.com/source");
        expect(link().querySelector("svg")).toBeNull();
        const icon = link().querySelector("img")!;
        expect([icon.getAttribute("src"), icon.alt]).toEqual([app.app_icon_url, app.app_name]);
        expect(link().querySelector(".sbk-visually-hidden")!.textContent).toBe(
          "Source example.com",
        );
      });

      it("keeps the link icon and the source's name when the app's icon can't be loaded", () => {
        citation({ ...app, app_icon_url: "javascript:alert(1)" });
        expect(link().querySelector("img")).toBeNull();
        expect(link().querySelector("svg")).toBeTruthy();
        expect(link().textContent).toBe("2·Source");
      });

      it("shows the source and its host in the card of an app's, without a snippet", () => {
        citation(app);
        rest();
        expect(Array.from(card()!.children, (line) => line.textContent)).toEqual([
          "Source",
          "example.com",
        ]);
      });

      it("shows only the number of a message, and that it can't be opened once the pointer was on it", () => {
        citation(message);
        expect(link().textContent).toBe("2");
        expect(link().querySelector("svg")).toBeNull();
        rest();
        expect(card()!.textContent).toContain("You don’t have access to this message");
        expect(screen.getByRole("img", { name: "Deleted message" })).toBeTruthy();
        fireEvent.mouseLeave(link().parentElement!);
        act(() => vi.advanceTimersByTime(1000));
        expect(card()).toBeNull();
        expect(screen.getByRole("img", { name: "Deleted message" })).toBeTruthy();
      });

      it.each([undefined, "", " ", {}])(
        "shows the text of a message whose index is %j",
        (index) => {
          citation(message, { index });
          expect(link().textContent!.trim()).toBe("·Source");
          expect(link().querySelector("svg")).toBeTruthy();
          rest();
          expect(screen.queryByRole("img", { name: "Deleted message" })).toBeNull();
        },
      );

      it("calls a memory that, whatever its text", () => {
        citation({ citation_type: "memory", memory_id: "M0123456789" });
        expect(link().textContent).toBe("2· Memory");
        expect(link().querySelector("svg")).toBeNull();
        rest();
        expect(card()).toBeNull();
      });
    });

    // extra/fidelity/rich-text-citation/default@hover-link-1
    describe("the card of a citation", () => {
      const citation = (details?: object, url = "https://example.com/source") =>
        renderEntity({
          type: "citation",
          url,
          text: "Source",
          index: 1,
          details: details && { citation_type: "web", ...details },
        });
      const details = {
        display_name: "example.com",
        title: "A cited page",
        snippet: "A snippet of the page",
      };
      const anchor = () => screen.getByRole("link").parentElement!;
      const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));
      const card = () => document.querySelector(".sbk-citation-card");
      beforeEach(() => vi.useFakeTimers());
      afterEach(() => vi.useRealTimers());

      // extra/fidelity/rich-text-citation/cards@hover-link-6 and @hover-link-7
      it("shows the title, the link's host and the snippet, as they were typed", () => {
        citation({ ...details, display_name: "A source", title: "A *cited* page :wave:" });
        fireEvent.mouseEnter(anchor());
        pass(500);
        expect(Array.from(card()!.children, (line) => line.textContent)).toEqual([
          "A *cited* page :wave:",
          "example.com",
          "A snippet of the page",
        ]);
      });

      it("shows the source's name when its link has no host", () => {
        citation({ ...details, display_name: "A source" }, "/source");
        fireEvent.mouseEnter(anchor());
        pass(500);
        expect(card()!.children[1]!.textContent).toBe("A source");
      });

      it("opens after 350 ms under the pointer and closes 250 ms after it left", () => {
        citation(details);
        fireEvent.mouseEnter(anchor());
        pass(349);
        expect(card()).toBeNull();
        pass(1);
        expect(card()).not.toBeNull();
        fireEvent.mouseLeave(anchor());
        pass(249);
        expect(card()).not.toBeNull();
        pass(1);
        expect(card()).toBeNull();
      });

      it("describes the link, not the span around it, while it is open", () => {
        citation(details);
        const link = screen.getByRole("link");
        const span = anchor();
        expect(link.hasAttribute("aria-describedby")).toBe(false);
        fireEvent.mouseEnter(span);
        pass(350);
        expect(link.getAttribute("aria-describedby")).toBe(card()!.id);
        expect(span.hasAttribute("aria-describedby")).toBe(false);
      });

      // extra/fidelity/rich-text-citation/cards@hover-link-3, @hover-link-4 and @hover-link-5
      it.each([
        ["without a snippet", { ...details, snippet: undefined }],
        ["without a title", { ...details, title: undefined }],
        ["with only a name", { display_name: "example.com" }],
        ["with an empty snippet", { ...details, snippet: "" }],
        ["with a title that isn't text", { ...details, title: { a: 1 } }],
        ["without details", undefined],
      ])("has none %s", (_, given) => {
        citation(given);
        fireEvent.mouseEnter(anchor());
        pass(1000);
        expect(card()).toBeNull();
      });
    });

    it("links a work object to its URL under its text", () => {
      renderEntity({
        type: "work_object_mention",
        entity_id: "E0123456789",
        app_id: "A0123456789",
        text: "A work object",
        url: "https://example.com/work-object",
      });
      const link = screen.getByRole("link", { name: "A work object" });
      expect(link.getAttribute("href")).toBe("https://example.com/work-object");
      expect(link.querySelector(".sbk-rich-text__slug")).toBeTruthy();
    });

    it("shows a work object's app icon from resolvers.app, and a placeholder without one", () => {
      const leaf = {
        type: "work_object_mention",
        entity_id: "E0123456789",
        app_id: "A0123456789",
        text: "A work object",
        url: "https://example.com/work-object",
      };
      const block = {
        type: "rich_text",
        elements: [{ type: "rich_text_section", elements: [leaf] }],
      };
      const { container, unmount } = render(
        <BlockKitProvider
          resolvers={{
            app: (id) =>
              id === "A0123456789" ? { iconUrl: "https://example.com/app.png" } : undefined,
          }}
        >
          <RichText block={block as never} blockId="b1" index={0} />
        </BlockKitProvider>,
      );
      expect(container.querySelector("img.sbk-rich-text__slug-app")?.getAttribute("src")).toBe(
        "https://example.com/app.png",
      );
      unmount();

      const { container: unresolved } = render(
        <RichText block={block as never} blockId="b1" index={0} />,
      );
      expect(unresolved.querySelector("img")).toBeNull();
      expect(unresolved.querySelector("span.sbk-rich-text__slug-app")).toBeTruthy();
    });

    it("links an attachment to its URL under its text", () => {
      renderEntity({
        type: "attachment_mention",
        url: "https://example.com/attachment",
        text: "An attachment",
      });
      const link = screen.getByRole("link", { name: "An attachment" });
      expect(link.getAttribute("href")).toBe("https://example.com/attachment");
      expect(link.querySelector(".sbk-rich-text__slug")).toBeNull();
    });

    // extra/rich-text/mention-details
    it("shows the icon a work object or an attachment brings, before that of its app", () => {
      const mention = { url: "https://example.com/item", app_id: "A0123456789", text: "An item" };
      const icons = (type: string, icon_url: unknown) => {
        const block = {
          type: "rich_text",
          elements: [
            {
              type: "rich_text_section",
              elements: [{ type, ...mention, entity_id: "E", icon_url }],
            },
          ],
        };
        const { container } = render(
          <BlockKitProvider resolvers={{ app: () => ({ iconUrl: "https://example.com/app.png" }) }}>
            <RichText block={block as never} blockId="b1" index={0} />
          </BlockKitProvider>,
        );
        expect(container.querySelector("a")!.textContent).toBe("An item");
        return [...container.querySelectorAll("a > .sbk-rich-text__slug > img")].map((img) =>
          img.getAttribute("src"),
        );
      };
      const own = "https://example.com/own.png";
      const app = "https://example.com/app.png";
      expect(icons("work_object_mention", own)).toEqual([own]);
      expect(icons("attachment_mention", own)).toEqual([own]);
      for (const unsafe of ["javascript:alert(1)", "", 5]) {
        expect(icons("work_object_mention", unsafe)).toEqual([app]);
        expect(icons("attachment_mention", unsafe)).toEqual([]);
      }
    });
  });
});

describe("text nodes, as Slack writes them", () => {
  const textNodes = (el: Element) =>
    [...el.querySelectorAll("*"), el].flatMap((n) =>
      [...n.childNodes].filter((c) => c.nodeType === 3 && c.textContent).map((c) => c.textContent),
    );
  const block = (elements: unknown[]) => ({
    type: "rich_text",
    elements: [{ type: "rich_text_section", elements }],
  });

  // extra/rich-text/more-styles
  it("highlights a text, a link, an emoji or a mention with client_highlight, and nothing else", () => {
    const elements = [
      { type: "text", text: "text", style: { client_highlight: true } },
      { type: "link", url: "https://example.com", text: "link", style: { client_highlight: true } },
      { type: "emoji", name: "wave", style: { client_highlight: true } },
      { type: "user", user_id: "U0123456789", style: { client_highlight: true, bold: true } },
      { type: "text", text: "not this", style: { highlight: true, unlink: true } },
    ];
    const block = { type: "rich_text", elements: [{ type: "rich_text_section", elements }] };
    const { container } = render(
      <BlockKitProvider resolvers={{ user: () => "Ada Lovelace" }}>
        <RichText block={block as never} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    const highlighted = [...container.querySelectorAll(".sbk-rich-text__highlight")];
    expect(highlighted.map((el) => el.textContent || el.querySelector("img")?.alt)).toEqual([
      "text",
      "link",
      ":wave:",
      "@Ada Lovelace",
    ]);
  });

  it.each(["bold", 1, true, null, []])(
    "draws an element whose style is %j without a style",
    (style) => {
      const elements = [{ type: "text", text: "text", style }];
      const section = { type: "rich_text_section", elements };
      const block = { type: "rich_text", elements: [section] };
      const { container } = render(<RichText block={block as never} blockId="b1" index={0} />);
      expect(container.textContent).toBe("text");
      expect(container.querySelector("b, s, i, u, code, .sbk-rich-text__highlight")).toBeNull();
    },
  );

  it("joins consecutive text elements with the same style into one text node", () => {
    const { container } = render(
      <RichText
        block={
          block([
            { type: "text", text: "item 2: " },
            { type: "text", text: "this is a list item" },
            { type: "text", text: " bold", style: { bold: true } },
            { type: "text", text: " also bold", style: { bold: true } },
          ]) as never
        }
        blockId="b1"
        index={0}
      />,
    );
    expect(textNodes(container)).toEqual(["item 2: this is a list item", " bold also bold"]);
  });

  it("writes broadcast, usergroup and channel mentions as single text nodes", () => {
    const { container } = render(
      <BlockKitProvider resolvers={{ usergroup: () => "eng", channel: () => "general" }}>
        <RichText
          block={
            block([
              { type: "broadcast", range: "here" },
              { type: "usergroup", usergroup_id: "S1" },
              { type: "channel", channel_id: "C1" },
            ]) as never
          }
          blockId="b1"
          index={0}
        />
      </BlockKitProvider>,
    );
    const nodes = textNodes(container);
    for (const text of ["@here", "@eng", "#general"]) expect(nodes).toContain(text);
  });

  it("renders the rest of a section when a color element's value isn't a string", () => {
    const block = {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_section",
          elements: [
            { type: "text", text: "before " },
            { type: "color", value: { hex: "#fff" } },
            { type: "text", text: " after" },
          ],
        },
      ],
    };
    const { container } = render(<RichText block={block as never} blockId="b1" index={0} />);
    expect(container.textContent).toBe("before  after");
    expect(container.querySelector(".sbk-rich-text__color-swatch")).toBeNull();
  });

  it("caps how deep a staircase of list indents nests", () => {
    const elements = Array.from({ length: 1000 }, (_, indent) => ({
      type: "rich_text_list",
      style: "bullet",
      indent,
      elements: [{ type: "rich_text_section", elements: [{ type: "text", text: "x" }] }],
    }));
    const { container } = render(
      <RichText block={{ type: "rich_text", elements } as never} blockId="b1" index={0} />,
    );
    const items = container.querySelectorAll("li");
    expect(items).toHaveLength(1000);
    let depth = 0;
    for (let at: Element | null = items[items.length - 1] ?? null; at; at = at.parentElement)
      if (at.tagName === "UL") depth++;
    expect(depth).toBe(32);
  });
});
