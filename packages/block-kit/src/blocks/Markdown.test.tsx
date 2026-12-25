import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Blocks } from "../Blocks";
import { Markdown } from "./Markdown";

afterEach(cleanup);

function block(text: string) {
  return { type: "markdown", text } as never;
}

const listItems = (text: string) => {
  const { container } = render(<Markdown block={block(text)} blockId="b1" index={0} />);
  return [...container.querySelectorAll("li")];
};
const boxes = (item: Element | undefined) =>
  [...(item?.querySelectorAll(":scope > svg") ?? [])].map((box) => box.getAttribute("aria-label"));

describe("<Markdown>", () => {
  it("renders headings using the shared header levels (h3+ share level 3)", () => {
    const { container } = render(
      <Markdown
        block={block("# One\n\n## Two\n\n### Three\n\n#### Four")}
        blockId="b1"
        index={0}
      />,
    );
    expect(container.querySelector("h1")?.className).toBe("sbk-header sbk-header--level-1");
    expect(container.querySelector("h2")?.className).toBe("sbk-header sbk-header--level-2");
    expect(container.querySelector("h3")?.className).toBe("sbk-header sbk-header--level-3");
    // Depth 4 still renders at the level-3 visual tier despite being a distinct tag.
    const h4 = container.querySelector("h4");
    expect(h4?.className).toBe("sbk-header sbk-header--level-3");
  });

  it("renders a thematic break as the shared divider", () => {
    const { container } = render(
      <Markdown block={block("above\n\n---\n\nbelow")} blockId="b1" index={0} />,
    );
    expect(container.querySelector("hr.sbk-divider")).toBeTruthy();
  });

  it("renders inline styles", () => {
    render(
      <Markdown block={block("**bold** _italic_ ~~strike~~ `code`")} blockId="b1" index={0} />,
    );
    expect(screen.getByText("bold").tagName).toBe("B");
    expect(screen.getByText("italic").tagName).toBe("I");
    expect(screen.getByText("strike").tagName).toBe("S");
    expect(screen.getByText("code").className).toBe("sbk-mrkdwn__code");
  });

  it("renders a link", () => {
    render(<Markdown block={block("[Slack](https://slack.com)")} blockId="b1" index={0} />);
    expect(screen.getByRole("link", { name: "Slack" }).getAttribute("href")).toBe(
      "https://slack.com",
    );
  });

  it("renders a fenced code block with a language as code chrome", () => {
    const { container } = render(
      <Markdown block={block("```ts\nconst x = 1;\n```")} blockId="b1" index={0} />,
    );
    expect(container.querySelector(".sbk-code-block")).toBeTruthy();
    expect(screen.getByText("TypeScript")).toBeTruthy();
    expect(screen.getByText("const x = 1;")).toBeTruthy();
  });

  it("renders a fenced code block without a language as a plain pre", () => {
    const { container } = render(
      <Markdown block={block("```\nplain text\n```")} blockId="b1" index={0} />,
    );
    expect(container.querySelector(".sbk-code-block")).toBeNull();
    expect(container.querySelector("pre.sbk-rich-text__pre")?.textContent).toBe("plain text");
  });

  it("renders a blockquote, turning a lazy-continuation line into a visual break", () => {
    const { container } = render(
      <Markdown block={block("> Quoted line one\n> Quoted line two")} blockId="b1" index={0} />,
    );
    const quote = container.querySelector("blockquote.sbk-rich-text__quote");
    expect(quote?.querySelector("br")).toBeTruthy();
    expect(quote?.textContent).toBe("Quoted line oneQuoted line two");
  });

  it("renders an unordered list", () => {
    const { container } = render(<Markdown block={block("- one\n- two")} blockId="b1" index={0} />);
    const list = container.querySelector("ul.sbk-rich-list--bullet");
    expect(list?.querySelectorAll("li.sbk-rich-list__item")).toHaveLength(2);
  });

  it("renders an ordered list honoring a start value", () => {
    const { container } = render(
      <Markdown block={block("3. three\n4. four")} blockId="b1" index={0} />,
    );
    const list = container.querySelector("ol.sbk-rich-list--ordered");
    expect(list?.getAttribute("start")).toBe("3");
  });

  it("renders a nested list", () => {
    const { container } = render(
      <Markdown block={block("- top\n  - nested")} blockId="b1" index={0} />,
    );
    const outer = container.querySelector("ul.sbk-rich-list--bullet");
    const nested = outer?.querySelector("ul.sbk-rich-list--bullet");
    expect(nested?.textContent).toBe("nested");
    // The indent picks the bullet (dot, then ring) in RichText.css.
    expect(outer?.getAttribute("data-indent")).toBe("0");
    expect(nested?.getAttribute("data-indent")).toBe("1");
  });

  it("draws a checkbox for every item of a list with a task, and strikes a done one through", () => {
    const items = listItems("- [x] Run the tests\n- [ ] Write the notes\n- Plain");
    expect(items.map((item) => item.textContent)).toEqual([
      "Run the tests",
      "Write the notes",
      "Plain",
    ]);
    expect(items.map((item) => item.querySelector("s")?.textContent)).toEqual([
      "Run the tests",
      undefined,
      undefined,
    ]);
    expect(items.map(boxes)).toEqual([["Done"], ["To do"], ["To do"]]);
  });

  it("draws checkboxes instead of the numbers of a numbered list with a task", () => {
    const [item] = listItems("1. [x] Run the tests\n2. Tell the team");
    expect(item?.parentElement?.tagName).toBe("UL");
    expect(boxes(item)).toEqual(["Done"]);
  });

  it("leaves the bullets of a list without tasks inside one with them, and the other way round", () => {
    const items = listItems("- [x] Task\n  - Bullet\n    - [ ] Inner task");
    expect(items.map(boxes)).toEqual([["Done"], [], ["To do"]]);
    // Only the task's own text is struck through.
    expect(items[0]?.querySelectorAll("s")).toHaveLength(1);
  });

  it("strikes the bold text and the code of a done task through piece by piece", () => {
    const [item] = listItems("- [x] With **bold** and `code`");
    item?.querySelector("svg")?.remove();
    expect(item?.innerHTML).toBe(
      '<s>With </s><b><s>bold</s></b><s> and </s><code class="sbk-mrkdwn__code"><s>code</s></code>',
    );
  });

  it("shows a code block in a list item as plain text, with its indent and blank line", () => {
    const [publish, tell] = listItems(
      "1. Publish it:\n\n   ```\n   npm test\n     --all\n\n   npm publish\n   ```\n\n   Then wait\n2. Tell the team",
    );
    for (const gap of publish!.querySelectorAll(".sbk-rich-text__br")) gap.replaceWith("[gap]");
    expect(publish?.innerHTML).toBe(
      "Publish it:<br>npm test<br>&nbsp;&nbsp;--all[gap]npm publish<br>Then wait",
    );
    expect(tell?.innerHTML).toBe("Tell the team");
  });

  it("shows only the text of a quote, heading, divider or table in a list item", () => {
    const items = listItems(
      "- Quote\n\n  > Quoted\n- ## Heading\n- Divider\n\n  ---\n- Table\n\n  | A | *B* |\n  | - | - |\n  | 1 | 2 |",
    );
    expect(items.map((item) => item.innerHTML)).toEqual([
      "Quote<br>Quoted",
      "Heading",
      "Divider",
      "Table<br>| A | *B* |<br>| - | - |<br>| 1 | 2 |",
    ]);
  });

  it.each([
    [
      "an HTML block",
      "- a\n\n  <div>\n  text\n  </div>",
      "a<br>&lt;div&gt;<br>text<br>&lt;/div&gt;",
    ],
    ["words after a comment", "- a\n\n  <!-- c --> after comment", "a<br>after comment"],
    ["tags after a comment", "- <!-- c --><b>bold</b> tail", "&lt;b&gt;bold&lt;/b&gt; tail"],
    ["HTML tags", "- a <kbd>Ctrl</kbd>", "a &lt;kbd&gt;Ctrl&lt;/kbd&gt;"],
    ["a footnote", "- a[^1]\n\n  [^1]: The note", "a[^1]<br>[^1]: The note"],
  ])("keeps the text of %s in a list item", (_, text, html) => {
    expect(listItems(text).map((item) => item.innerHTML)).toEqual([html]);
  });

  // extra/fidelity/markdown/quote-in-item: a note of one word is the address of a link.
  it("has no footnotes in a list item, as Slack doesn't", () => {
    const items = listItems("- Item[^1]\n\n  [^1]: Note\n\n      - In the note\n- Next");
    expect(items.map((item) => item.textContent)).toEqual(["Item^1- In the note", "Next"]);
  });

  it("keeps the text around a list in a quote in a list item", () => {
    const [item] = listItems("- Item\n\n  > Before\n  >\n  > - Dropped\n  >\n  > After");
    expect(item?.innerHTML).toBe("Item<br>Before<br>After");
  });

  // extra/fidelity/markdown/after-nested, as are the lists in a quote below.
  it("moves text after a nested list up to the item's other text, as Slack does", () => {
    const [item] = listItems("- Before\n  - Nested\n\n  After\n\n  Last");
    expect(item?.innerHTML.replace(/<ul.*<\/ul>/, "<ul>")).toBe("Before<br>After<br>Last<ul>");
  });

  it("leaves out a list in a quote in a list item, as Slack does", () => {
    const items = listItems("- Quote:\n\n  > - q1\n  > - q2\n- > 1. one\n- Next");
    expect(items.map((item) => item.textContent)).toEqual(["Quote:", "\u00a0", "Next"]);
  });

  const quotes = (text: string) => {
    const { container } = render(<Markdown block={block(text)} blockId="b1" index={0} />);
    return [...container.querySelectorAll("blockquote")];
  };

  it("draws each paragraph of a quote as a quote, a nested quote's too, and a heading in bold", () => {
    const parts = quotes("> ## Heading\n>\n> Text\n>\n> > Inner\n>\n> Outer again");
    expect(parts.map((quote) => quote.innerHTML)).toEqual([
      "<b>Heading</b>",
      "Text",
      "Inner",
      "Outer again",
    ]);
  });

  it("keeps a list, its numbers and checkboxes and a code block in one quote with the text around", () => {
    const [quote, ...more] = quotes(
      "> Before\n>\n> - One\n>   - Nested\n>\n> 1. Numbered\n>\n> - [x] Done\n>\n> ```\n> npm test\n> ```\n>\n> After",
    );
    expect(more).toEqual([]);
    expect([...quote!.children].map((part) => `${part.tagName} ${part.textContent}`)).toEqual([
      "DIV Before",
      "UL OneNested",
      "OL Numbered",
      "UL Done",
      "PRE npm test",
      "DIV After",
    ]);
    expect(quote?.querySelectorAll("li li")).toHaveLength(1);
    expect(boxes(quote?.querySelectorAll("li")[3])).toEqual(["Done"]);
  });

  it("shows the rows of a table in a quote as typed", () => {
    const [quote] = quotes("> | A | B |\n> | - | - |\n> | 1 | 2 |");
    expect(quote?.innerHTML).toBe("| A | B |<br>| - | - |<br>| 1 | 2 |");
  });

  it("keeps the text of HTML and a footnote in a quote", () => {
    const parts = quotes("> <div>\n> text\n> </div>\n>\n> a[^1]\n>\n> [^1]: The note");
    expect(parts.map((quote) => quote.innerHTML)).toEqual([
      "&lt;div&gt;<br>text<br>&lt;/div&gt;",
      "a[^1]",
      "[^1]: The note",
    ]);
  });

  it("draws a quote nested thousands deep without overflowing the stack", () => {
    const { container } = render(
      <Markdown block={block(`${"> ".repeat(3000)}deep`)} blockId="b1" index={0} />,
    );
    expect(container.textContent).toContain("deep");
  });

  const chips = (text: string) => {
    const { container } = render(<Markdown block={block(text)} blockId="b1" index={0} />);
    return [...container.querySelectorAll(".sbk-rich-text__slug")].map(
      (chip) => `${chip.textContent} ${chip.querySelector("a")?.getAttribute("href")}`,
    );
  };

  it("draws a bare address, or a link whose text is its address, as a chip with a short label", () => {
    expect(
      chips(
        "https://example.com/ <http://example.com/a#b> www.example.com/c [https://example.com/d](https://example.com/d)",
      ),
    ).toEqual([
      "example.com https://example.com/",
      "example.com/a#… http://example.com/a#b",
      "example.com/c http://www.example.com/c",
      "example.com/d https://example.com/d",
    ]);
  });

  it("draws chips in a list item, a quote and a table cell, struck through in a done task", () => {
    const url = "https://example.com/docs";
    const chip = `example.com/docs ${url}`;
    expect(chips(`- ${url}\n\n> ${url}\n\n| A |\n| - |\n| ${url} |`)).toEqual([chip, chip, chip]);
    expect(listItems(`- [x] ${url}`)[0]?.querySelector("s")?.textContent).toBe("example.com/docs");
  });

  // extra/fidelity/markdown/links: Slack's line is in the color of the link.
  it("strikes an address through inside its chip, so the line takes the chip's color", () => {
    const { container } = render(
      <Markdown
        block={block("~~a https://example.com/docs **b https://example.com/e**~~")}
        blockId="b1"
        index={0}
      />,
    );
    const chips = [...container.querySelectorAll(".sbk-rich-text__slug")];
    expect(chips.map((chip) => chip.querySelector("s")?.textContent)).toEqual([
      "example.com/docs",
      "example.com/e",
    ]);
    expect(container.querySelector("s .sbk-rich-text__slug")).toBeNull();
    const struck = [...container.querySelectorAll("s")].map((s) => s.textContent).join("");
    expect(struck).toBe(container.textContent);
  });

  // Recorded in a done task (extra/fidelity/markdown/list-items), whose line is the same.
  it("strikes inline code and bold text through inside them, so the line takes their color", () => {
    const { container } = render(
      <Markdown block={block("~~a `code` **bold**~~")} blockId="b1" index={0} />,
    );
    expect(container.querySelector("code > s")?.textContent).toBe("code");
    expect(container.querySelector("b > s")?.textContent).toBe("bold");
    expect(container.querySelector("s code, s b")).toBeNull();
    const struck = [...container.querySelectorAll("s")].map((s) => s.textContent).join("");
    expect(struck).toBe("a code bold");
  });

  // extra/fidelity/markdown/struck-links
  it.each([
    ["between ~~", "~~a [b](https://example.com/b)~~"],
    ["in a done task", "- [x] a [b](https://example.com/b)"],
  ])("draws the line through a link with its own text in the text's color, %s", (_, text) => {
    const { container } = render(<Markdown block={block(text)} blockId="b1" index={0} />);
    expect(container.querySelector("s a")?.textContent).toBe("b");
    expect(container.querySelector("a s")).toBeNull();
  });

  // extra/fidelity/markdown/struck-links
  it.each(["**docs**", "`docs`", "~~docs~~", "~~**docs**~~", "~~`docs`~~"])(
    "leaves out the marks in a link's text, as in [%s](url)",
    (text) => {
      const { container } = render(
        <Markdown block={block(`[${text}](https://example.com)`)} blockId="b1" index={0} />,
      );
      expect(container.querySelector("a")?.innerHTML).toBe("docs");
      expect(container.querySelector("s")).toBeNull();
    },
  );

  // extra/fidelity/markdown/marked-links
  it.each([
    "*read the docs*",
    "read **the** docs",
    "read *the* docs",
    "read `the` docs",
    "read ~~the~~ docs",
  ])("makes one plain text of a link's text with marks, as in [%s](url)", (text) => {
    const { container } = render(
      <Markdown block={block(`[${text}](https://example.com)`)} blockId="b1" index={0} />,
    );
    expect(container.querySelector("a")?.innerHTML).toBe("read the docs");
  });

  // extra/fidelity/markdown/marked-links
  it("keeps the marks around a link", () => {
    const { container } = render(
      <Markdown
        block={block("**[bold](https://example.com)** *[italic](https://example.com)*")}
        blockId="b1"
        index={0}
      />,
    );
    expect(container.querySelector("b a")?.textContent).toBe("bold");
    expect(container.querySelector("i a")?.textContent).toBe("italic");
  });

  it("leaves an address with a user name in it as text", () => {
    const { container } = render(
      <Markdown block={block("See https://ada@example.com/docs now")} blockId="b1" index={0} />,
    );
    expect(container.innerHTML).toContain("See https://ada@example.com/docs now");
    expect(container.querySelector("a")).toBeNull();
  });

  it("keeps a link with its own text and a mail address as links, and an address in a heading as text", () => {
    expect(
      chips("[example.com/docs](https://example.com/docs) ada@example.com <ada@example.com>"),
    ).toEqual([]);
    const { container } = render(
      <Markdown block={block("# See https://example.com/docs")} blockId="b1" index={0} />,
    );
    expect(container.querySelector("h1")?.textContent).toBe("See https://example.com/docs");
    expect(container.querySelector("h1 a")).toBeNull();
  });

  const links = (text: string) => {
    const { container } = render(<Markdown block={block(text)} blockId="b1" index={0} />);
    return [...container.querySelectorAll("a")].map(
      (link) => `${link.textContent} ${link.getAttribute("href")}`,
    );
  };

  it("draws an image as a link with its description, and one without as a chip", () => {
    const image = "https://example.com/a.png";
    expect(links(`![Alt](${image} "Title")`)).toEqual([`Alt ${image}`]);
    expect(
      links(`- ![Alt](${image})\n\n> ![Alt](${image})\n\n| ![Alt](${image}) |\n| - |`),
    ).toEqual([`Alt ${image}`, `Alt ${image}`, `Alt ${image}`]);
    expect(chips(`![](${image})`)).toEqual([`example.com/a.png ${image}`]);
  });

  it("keeps the link around an image, and an image in a heading as text", () => {
    expect(links("[![Badge](https://example.com/badge.png)](https://example.com/build)")).toEqual([
      "Badge https://example.com/build",
    ]);
    const { container } = render(
      <Markdown block={block("# ![Alt](https://example.com/a.png)")} blockId="b1" index={0} />,
    );
    expect(container.querySelector("h1")?.innerHTML).toBe(
      '<span class="sbk-plain-text" dir="auto">Alt</span>',
    );
  });

  it("finds the address of a link or image by reference, wherever it is defined", () => {
    expect(
      links(
        "![Ref][img], [text][IMG], [img] and [none][missing]\n\n> [img]: https://example.com/a.png\n> [img]: https://example.com/second.png",
      ),
    ).toEqual([
      "Ref https://example.com/a.png",
      "text https://example.com/a.png",
      "img https://example.com/a.png",
    ]);
  });

  // extra/fidelity/markdown/link-addresses, one-word-addresses and relative-in-blocks
  it("keeps a relative address as typed, also by reference and of an image", () => {
    expect(
      links("[a](/docs) [b](docs) [c](#d) [e][1] ![f](g.png)\n\n- h[^1]\n\n[1]: ?i=j\n[^1]: Note"),
    ).toEqual(["a /docs", "b docs", "c #d", "e ?i=j", "f g.png", "^1 Note"]);
  });

  it("shows a link with an empty address as text", () => {
    const { container } = render(<Markdown block={block("[a]() b")} blockId="b1" index={0} />);
    expect(container.textContent).toBe("a b");
    expect(container.querySelector("a")).toBeNull();
  });

  it("shows a link in a heading as text", () => {
    const { container } = render(
      <Markdown
        block={block("# A [*link*](docs) and [another](https://example.com)")}
        blockId="b1"
        index={0}
      />,
    );
    expect(container.querySelector("h1")?.textContent).toBe("A link and another");
    expect(container.querySelector("h1 a")).toBeNull();
  });

  // extra/fidelity/markdown/heading-marks
  describe("a heading", () => {
    const html = (text: string) =>
      render(<Markdown block={block(text)} blockId="b1" index={0} />).container;

    it.each([
      ["marks", "**a** *b* ~~c~~ ***d*** `e  f`", "a b c d e f"],
      ["marks in marks and links", "**a `b` *c*** [**d**](https://example.com)", "a b c d"],
      ["escaped marks", "\\*a\\* \\_b\\_ \\`c\\`", "*a* _b_ `c`"],
      ["mentions", "<@U0123456789> <!here> @here", "&lt;@U0123456789&gt; &lt;!here&gt; @here"],
      ["HTML", "<b>a</b><!-- b --> &copy;", "&lt;b&gt;a&lt;/b&gt; ©"],
      ["images", '![](https://example.com/a.png)![a](b.png) <img src="c.png">', "a image"],
    ])("has only the text of %s", (_, text, out) => {
      for (const level of [1, 2, 3, 4])
        expect(html(`${"#".repeat(level)} ${text}`).querySelector(`h${level}`)?.innerHTML).toBe(
          `<span class="sbk-plain-text" dir="auto">${out}</span>`,
        );
      expect(html(`- # ${text}`).querySelector("li")?.innerHTML).toBe(out);
    });

    it("draws every emoji, also in code, a link and after a backslash", () => {
      const heading = html("# :tada: `:tada:` \\:tada\\: [:tada:](https://example.com)");
      expect(heading.querySelectorAll("h1 img")).toHaveLength(4);
      expect(heading.querySelector("h1 code, h1 a")).toBeNull();
    });

    it("keeps its line breaks", () => {
      expect(html("a\nb  \nc\n===").querySelector("h1 > span")?.innerHTML).toBe("a<br>b<br>c");
    });

    it("keeps spaces next to each other, but not in code", () => {
      expect(html("# a  b `c  d`").querySelector("h1 > span")?.innerHTML).toBe(
        "a &nbsp;<wbr>b c d",
      );
    });

    it("isn't drawn without text", () => {
      expect(html("#").querySelector("h1")).toBeNull();
      expect(html("# ![](a.png)").querySelector("h1")).toBeNull();
    });

    it("is only text with both a list and a quote around it", () => {
      for (const start of ["> - #", "- > #"]) {
        const item = html(`${start} a **b** [c](docs) ![](d.png)`).querySelector("li");
        expect(item?.textContent?.trim()).toBe("a b c");
        expect(item?.querySelector("b, a")).toBeNull();
      }
    });

    it("keeps its marks and links in a quote", () => {
      const quote = html("> # *a* `b` [c](/docs) ![d](/e.png)").querySelector("blockquote");
      expect(quote?.querySelector("b > i")?.textContent).toBe("a");
      expect(quote?.querySelector("b > code")?.textContent).toBe("b");
      expect([...(quote?.querySelectorAll("b a") ?? [])].map((a) => a.textContent)).toEqual([
        "c",
        "d",
      ]);
    });
  });

  // extra/fidelity/markdown/one-word-alone, one-word-section, one-word-hash and relative-two-blocks
  describe("a link to a single word", () => {
    const linked = (...blocks: object[]) =>
      [...render(<Blocks blocks={blocks as never} />).container.querySelectorAll("a.sbk-link")].map(
        (a) => a.textContent,
      );
    const markdown = (text: string) => ({ type: "markdown", text });

    it.each([
      ["a word", "[a](docs), v1.2, note: #5, me@home"],
      ["a file name", "[a](notes.html)"],
      ["a reference", "[a][1] and [^1]\n\n[1]: docs\n[^1]: Note"],
      ["an image", "![a](diagram.png)"],
      [
        "one in a list, a quote and a table",
        "- [a](docs)\n\n> [a](docs)\n\n| A |\n| - |\n| [a](docs) |",
      ],
    ])("is text without a slash in the message: %s", (_, text) => {
      expect(linked(markdown(text))).toEqual([]);
    });

    it("keeps its marks", () => {
      const { container } = render(<Blocks blocks={[markdown("See [the *a*](b) now")] as never} />);
      expect(container.querySelector(".sbk-markdown__section")?.innerHTML).toBe(
        "See <span>the <i>a</i></span> now",
      );
    });

    it.each([
      ["its own text", [markdown("[a](docs) is 1/2")]],
      ["code", [markdown("[a](docs) `1/2`")]],
      ["a comment", [markdown("[a](docs) <!-- 1/2 -->")]],
      ["a title", [markdown('[a](docs "1/2")')]],
      ["another markdown block", [markdown("[a](docs)"), markdown("1/2")]],
      [
        "a section",
        [markdown("[a](docs)"), { type: "section", text: { type: "mrkdwn", text: "1/2" } }],
      ],
      [
        "a block inside another",
        [{ type: "container", child_blocks: [markdown("[a](docs)")] }, markdown("1/2")],
      ],
    ])("is a link with a slash in %s", (_, blocks) => {
      expect(linked(...blocks)).toEqual(["a"]);
    });

    it.each(["#note", "?a=b", "docs/"])("leaves an address with a mark, %s, a link", (address) => {
      expect(linked(markdown(`[a](docs) and [b](${address})`))).toContain("b");
    });
  });

  // extra/fidelity/markdown/hidden-html, definitions, definitions-after-comment, notes-with-blocks and blank-lines
  describe("a blank line", () => {
    /** The text of a block with `~` for each paragraph break and `/` for each line break. */
    const drawn = (text: string) => {
      const { container } = render(<Markdown block={block(text)} blockId="b1" index={0} />);
      for (const br of container.querySelectorAll(".sbk-rich-text__br")) br.replaceWith("~");
      for (const br of container.querySelectorAll("br")) br.replaceWith("/");
      return container.textContent;
    };
    const D = "[1]: https://example.com/docs";
    const DETAILS = "<details>\n<summary>S</summary>\n\nHidden\n\n</details>";

    it.each([
      ["between paragraphs", "A\n\nB", "A~B"],
      ["and two more", "A\n\n\n\nB", "A~~~B"],
      ["with spaces in it, on Windows", "A\r\n  \r\n\r\nB", "A~~B"],
      ["around a comment", "A\n\n<!-- c -->\n\nB", "A~~B"],
      ["only above a comment", "A\n\n<!-- c -->\nB", "A~/B"],
      ["only below a comment", "A\n<!-- c -->\n\nB", "A/~B"],
      ["around two comments", "A\n\n<!-- c -->\n<!-- d -->\n\nB", "A~/~B"],
      ["above a last comment", "A\n\n<!-- c -->", "A~"],
      ["around a comment below a list", "- A\n\n<!-- c -->\n\nB", "A~~B"],
      ["around a definition", `[A][1]\n\n${D}\n\nB`, "A~~B"],
      ["around two definitions", `[A][1]\n\n${D}\n[2]: b\n\nB`, "A~~B"],
      ["between two definitions", `[A][1]\n\n${D}\n\n[2]: b\n\nB`, "A~~~B"],
      ["only above a definition", `[A][1]\n\n${D}\nB`, "A~B"],
      ["above a last definition", `[A][1]\n\n${D}`, "A~"],
      ["around a definition and a comment", `A\n\n${D}\n<!-- c -->\n\n[B][1]`, "A~~B"],
      ["around a definition in a list item", `- [A][1]\n\n  ${D}\n\n  B`, "A/B"],
      ["around details", `A\n\n${DETAILS}\n\nB`, "A~~S~Hidden~~~B"],
      ["between details", `${DETAILS}\n\n${DETAILS}`, "S~Hidden~~~~S~Hidden~"],
      ["after details", `${DETAILS}\n${DETAILS}`, "S~Hidden~~~S~Hidden~"],
    ])("draws a break, %s", (_, text, expected) => {
      expect(drawn(text)).toBe(expected);
    });

    it.each([
      ["without one around a comment", "A\n<!-- c -->\nB", "A//B"],
      ["at the start", `<!-- c -->\n\n${D}\n\n[B][1]`, "B"],
      ["below a heading", `# A\n\n<!-- c -->\n\n${D}\n\n[B][1]`, "AB"],
      ["below a divider", "---\n\n<!-- c -->\n\nB", "B"],
    ])("draws none, %s", (_, text, expected) => {
      expect(drawn(text)).toBe(expected);
    });

    it.each([
      ["above a heading, none below", "A\n\n\n\n# B\n\n\n\nC", "A~~~BC"],
      ["above a divider, none below", "A\n\n\n\n---\n\n\n\nC", "A~~~C"],
      ["around a list", "A\n\n\n\n- B\n\n\n\nC", "A~~~B~~~C"],
      ["around a quote", "A\n\n\n\n> B\n\n\n\nC", "A~~~B~~~C"],
      ["around code", "A\n\n\n\n```\nB\n```\n\n\n\nC", "A~~~B~~~C"],
      ["between a list and a heading", "- A\n\n\n\n# B", "A~~~B"],
      ["below the text, none above", "\n\n\nA\n\n\n\n", "A~~~"],
    ])("draws a break for each of several, %s", (_, text, expected) => {
      expect(drawn(text)).toBe(expected);
    });

    it("draws none for the line end after the text", () => {
      expect(drawn("A\n")).toBe("A");
    });

    it.each(["<!-- c --><!-- d -->", "<!-- c --> <!-- d -->"])(
      "draws none below a start with two comments on a line: %s",
      (comments) => {
        expect(drawn(`${comments}\n\nB`)).toBe("B");
        expect(drawn(`# A\n\n${comments}\n\nB`)).toBe("AB");
      },
    );

    describe("a comment right next to another block is an empty line of text", () => {
      const drawnHtml = (text: string) =>
        render(<Markdown block={block(text)} blockId="b1" index={0} />).container;

      it("so a divider below it is the underline of a heading", () => {
        expect(drawnHtml("A\n<!-- c -->\n---\n\nB").querySelector("h2")?.textContent).toMatch(/^A/);
        expect(drawnHtml("A\n<!-- c -->\n===\n\nB").querySelector("h1")?.textContent).toMatch(/^A/);
      });

      it("so a divider below only a comment is gone, and leaves an empty paragraph", () => {
        const text = "A\n\n<!-- c -->\n---\n\nB";
        expect(drawn(text)).toBe("A~~B");
        expect(drawnHtml(text).querySelector("hr, h2")).toBeNull();
      });

      it("so a list that starts at 2 and indented code below it are text", () => {
        expect(drawn("<!-- c -->\n2. a\n3. b")).toBe("2. a/3. b");
        expect(drawnHtml("<!-- c -->\n    a").querySelector("pre")).toBeNull();
      });

      it("so it goes on with a list item or quote above it", () => {
        const item = (text: string) => drawnHtml(text).querySelector("li")?.textContent;
        expect(item("- a\n<!-- c -->\nb")).toMatch(/^a\s*b$/);
        expect(item("- a\n\n  | b |\n  | - |\n  | c |\n  <!-- d -->\n  e")).toBe(
          "a| b || - || c |e",
        );
        expect(drawnHtml("> a\n<!-- c -->\nb").querySelector("blockquote")?.textContent).toMatch(
          /^a\s*b$/,
        );
        expect(drawn("- a\n<!-- c -->\n- b")).toBe("a/b");
      });

      it.each([
        ["above it", "<!-- c -->\nA\n---"],
        ["above it, below a paragraph", "B\n\n<!-- c -->\nA\n==="],
        ["two on a line above it", "<!-- c --> <!-- d -->\nA\n---"],
        ["below it", "A\n<!-- c -->\n---"],
        ["two below it", "A\n<!-- c -->\n<!-- d -->\n---"],
        ["in a quote", "> <!-- c -->\n> A\n> <!-- d -->\n> <!-- e -->\n> ---"],
      ])("but adds no line to an underlined title: %s", (_, text) => {
        const { container } = render(<Markdown block={block(text)} blockId="b1" index={0} />);
        const title = container.querySelector("h1, h2") ?? container.querySelector("blockquote");
        expect(title?.textContent).toBe("A");
        expect(title?.querySelector("br, .sbk-rich-text__br")).toBeNull();
      });

      // extra/fidelity/markdown/table-after-comment
      it.each([
        ["- a", "li"],
        ["> a", "blockquote"],
      ])("so a table below it is text of the block above: %s", (above, tag) => {
        const container = drawnHtml(`${above}\n<!-- c -->\n| e |\n| - |\n| f |`);
        expect(container.querySelector("table")).toBeNull();
        expect(container.querySelector(tag)?.textContent).toMatch(
          /^a\s*\| e \|\s*\| - \|\s*\| f \|$/,
        );
      });

      it("also below a table with a blank line between them", () => {
        const table = "| a |\n| - |\n| b |\n\n<!-- c -->\n";
        expect(drawnHtml(`${table}---\n\nd`).querySelector("hr")).toBeNull();
        expect(drawnHtml(`${table}2. d`).querySelector("li")).toBeNull();
      });

      it("while a heading with only a no-break space draws nothing", () => {
        expect(drawn("A\n\n# &nbsp;\n\nB")).toBe("A~B");
      });

      // Not recorded in Slack.
      it("but it is no row of a table above it", () => {
        const { container } = render(
          <Markdown block={block("| a |\n| - |\n| b |\n<!-- c -->\nd")} blockId="b1" index={0} />,
        );
        expect(container.querySelectorAll("tr")).toHaveLength(2);
      });
    });

    it("keeps a definition right below a comment as text", () => {
      expect(drawn(`<!-- c -->\n${D}\n\n[A][1]`)).toBe("[1]: example.com/docs~[A][1]");
    });

    it("draws an indented line right below a definition as code", () => {
      const { container } = render(
        <Markdown block={block(`[A][1]\n\n${D}\n    **code**`)} blockId="b1" index={0} />,
      );
      expect(container.querySelector("pre")?.textContent).toBe("**code**");
    });
  });

  // extra/fidelity/markdown/html-edges
  it("decodes entities in the description and address of an image, and keeps one in a summary", () => {
    const image = 'src="https://example.com/a.png?b&amp;c"';
    expect(links(`<img ${image} alt="A &quot;b&quot; &copy;">`)).toEqual([
      'A "b" © https://example.com/a.png?b&c',
    ]);
    const { container } = render(
      <Markdown
        block={block(`<details>\n<summary>a <img ${image} alt="b"> c</summary>\n</details>`)}
        blockId="b1"
        index={0}
      />,
    );
    expect(container.querySelector("b")?.textContent).toBe("a b c");
    expect(container.querySelector("b a")?.textContent).toBe("b");
  });

  it("finds an address defined after an open comment, and leaves one in code alone", () => {
    expect(links("[a][1]\n\n<!-- b\n\n[1]: https://example.com/a")).toEqual([
      "a https://example.com/a",
    ]);
    const { container } = render(
      <Markdown block={block("```\n<!-- a\n\nb\n```")} blockId="b1" index={0} />,
    );
    expect(container.querySelector("pre")?.textContent).toContain("<!-- a\n\nb");
    for (const code of ["    <!-- a\n    b\n\nc", "> ```\n> <!-- a\n> b\n>\n> c\n> ```"])
      expect(
        render(<Markdown block={block(code)} blockId="b1" index={0} />).container.textContent,
      ).toContain("<!-- a\nb");
  });

  it("ends an open comment at a blank line with Windows line endings, also in a quote", () => {
    const shown = (text: string) =>
      render(<Markdown block={block(text)} blockId="b1" index={0} />).container.textContent;
    expect(shown("Before\r\n\r\n<!-- a\r\n\r\nafter\r\n\r\nlast")).toBe("Before\n\nafter\nlast");
    expect(shown("> Before\r\n>\r\n> <!-- a\r\n>\r\n> after\r\n\r\nlast")).toBe(
      "Beforeafter\nlast",
    );
  });

  it.each([
    ["a fence on the line of a list marker", "1. ```js\n   run()\n   ```\n2. b"],
    ["a fence that its quote ends", "> ```\n> x"],
    ["a fence that its list item ends", "- ```\n  x\n\ny"],
    ["a fence in a comment", "<!--\n```\n-->\n\nmid"],
    ["a fence in an open comment", "<!-- a\n```\nx"],
  ])("ends a comment at a blank line after %s", (_, before) => {
    const { container } = render(
      <Markdown block={block(`${before}\n\n<!-- note\n\nafter\n\nmore`)} blockId="b1" index={0} />,
    );
    expect(container.textContent).toMatch(/after\nmore$/);
    expect(container.textContent).not.toContain("note");
    expect(container.querySelector("pre")?.textContent ?? "").not.toContain("after");
  });

  it("caps the list markers before a comment as on any line", () => {
    const { container } = render(
      <Markdown block={block(`${"- ".repeat(5950)}<!-- a\n\nb`)} blockId="b1" index={0} />,
    );
    expect(container.querySelectorAll("ul").length).toBeLessThanOrEqual(32);
    expect(container.textContent).toMatch(/b$/);
  });

  it("ends a comment where its list item or quote ends", () => {
    // extra/fidelity/markdown/comments
    expect(
      listItems("- a\n\n  <!-- b\n\n  c\n- <!-- d\n\n  e").map((item) => item.innerHTML),
    ).toEqual(["a<br>c", "e"]);
    expect(listItems("- <!-- a\n- b\n\n  <!-- c\n- d").map((item) => item.textContent)).toEqual([
      "\u00a0",
      "b",
      "d",
    ]);
    const { container } = render(
      <Markdown block={block("> <!-- a\n>b\n>\n>c\n\nd")} blockId="b1" index={0} />,
    );
    expect(container.textContent).toBe("c\nd");
  });

  it.each([
    ["paragraphs", (i: number) => `<!-- c${i}.\n\ntext *${i}*.`],
    ["quotes", (i: number) => `> <!-- c${i}.\n>\n> text *${i}*.\n\nBetween.`],
    ["list items", (i: number) => `- <!-- c${i}.\n\n  text *${i}*.`],
  ])("ends every comment at a blank line, however many %s have one", (_, part) => {
    const all = Array.from({ length: 50 }, (__, i) => i);
    const { container } = render(
      <Markdown block={block(all.map(part).join("\n\n"))} blockId="b1" index={0} />,
    );
    expect(all.filter((i) => !container.textContent?.includes(`text ${i}.`))).toEqual([]);
    expect(container.textContent).not.toMatch(/c\d/);
  });

  it("gives an image no unsafe address", () => {
    const { container } = render(
      <Markdown block={block("![Alt](javascript:alert(1))")} blockId="b1" index={0} />,
    );
    expect(container.querySelector("a")?.hasAttribute("href")).toBe(false);
  });

  // extra/fidelity/markdown/html
  describe("HTML", () => {
    const sections = (text: string) => {
      const { container } = render(<Markdown block={block(text)} blockId="b1" index={0} />);
      for (const gap of container.querySelectorAll(".sbk-rich-text__br")) gap.replaceWith("|");
      return [...container.querySelectorAll(".sbk-markdown__section")]
        .map((section) => section.innerHTML)
        .join("");
    };

    it.each([
      ["shows tags as typed", "a <b>b</b><br>c", "a &lt;b&gt;b&lt;/b&gt;&lt;br&gt;c"],
      ["leaves a comment out", "a<!-- comment -->b", "ab"],
      [
        "shows a block of HTML as typed, a line each",
        "<div>\ntext\n</div>\n\nafter",
        "&lt;div&gt;<br>text<br>&lt;/div&gt;|after",
      ],
      ["leaves a block with only a comment out", "<!-- comment -->\n\nafter", "after"],
      [
        "shows a summary in bold above its details, which are always open",
        "<details>\n<summary>Sum</summary>\n\nHidden **text**\n\n</details>",
        "<b>Sum</b>|Hidden <b>text</b>|",
      ],
      [
        "keeps details written without blank lines in one paragraph",
        "<details open><summary>Sum</summary>\nHidden\n</details>",
        "<b>Sum</b><br>Hidden",
      ],
      [
        "shows tags whose names only start like one with a meaning as typed",
        '<img-x src="https://example.com/a.png">\n\n<details-menu>\nhello\n</details-menu>\n\n<div><summary-x>a</summary-x></div>',
        '&lt;img-x src="https://example.com/a.png"&gt;|&lt;details-menu&gt;<br>hello<br>&lt;/details-menu&gt;|&lt;div&gt;&lt;summary-x&gt;a&lt;/summary-x&gt;&lt;/div&gt;',
      ],
      ["ends a comment at its first `-->`", "<!--> kept? -->\n\nafter", "after"],
      // extra/fidelity/markdown/comments
      [
        "ends a comment that is closed later at a blank line too",
        "a\n\n<!-- b\n\nc\n\nd --> e",
        "a||c|d --&gt; e",
      ],
      ["leaves out a comment over two lines", "a <!-- b\nc --> d", "a  d"],
      ["goes on after a comment that closes on the next line", "<!-- a\nb --> c\n\nd", "c|d"],
      ["ends a comment right below a line", "a\n<!-- b\n\nc", "a<br>|c"],
      ["ends a comment below a table", "| a |\n| - |\n<!-- b\n\nc", "c"],
      ["ends an open comment at a blank line", "a\n\n<!-- b\nc\n\n*d*", "a||<i>d</i>"],
      [
        "ends each open comment at its own blank line",
        "a\n\n<!-- b\n\nc\n\n<!-- d\n\ne",
        "a||c||e",
      ],
      [
        "decodes entities in a block of HTML",
        "<div>\n&lt;in&gt; a &copy; &#x26; &nope;\n</div>",
        "&lt;div&gt;<br>&lt;in&gt; a © &amp; &amp;nope;<br>&lt;/div&gt;",
      ],
      [
        "leaves a comment in an attribute out",
        '<kbd title="<!-- a -->">b</kbd>',
        '&lt;kbd title=""&gt;b&lt;/kbd&gt;',
      ],
      [
        "shows a summary with blank lines in it between asterisks",
        "<details>\n<summary>\n\nSum\n\n</summary>\n\nHidden\n\n</details>",
        "**|Sum|**|Hidden|",
      ],
      ["decodes entities", "&lt;tag&gt; &amp; &copy;", "&lt;tag&gt; &amp; ©"],
      [
        "has no footnotes, and shows them as typed",
        "a[^1]\n\n[^1]: The *note*",
        "a[^1]|[^1]: The <i>note</i>",
      ],
    ])("%s", (_, text, out) => {
      expect(sections(text)).toBe(out);
    });

    it("draws an image tag as a link that reads its description, or else 'image'", () => {
      const src = "https://example.com/a.png";
      expect(links(`See <img src="${src}">`)).toEqual([`image ${src}`]);
      expect(links(`<img data-src="no" width=10 src='${src}?a=1&amp;b=2' alt="A > B"/>`)).toEqual([
        `A > B ${src}?a=1&b=2`,
      ]);
      expect(links(`[<img src="${src}">](https://example.com/build)`)).toEqual([
        "image https://example.com/build",
      ]);
      expect(links(`# <img src="${src}">`)).toEqual([]);
      expect(links(`<img alt="no src=x" hidden src="${src}">`)).toEqual([`no src=x ${src}`]);
      expect(sections("an <img> tag")).toBe("an &lt;img&gt; tag");
    });

    it("draws tags and the words around them as one text, which a browser spaces as a whole", () => {
      const { container } = render(
        <Markdown block={block("a <b>b</b> c")} blockId="b1" index={0} />,
      );
      expect(container.querySelector(".sbk-markdown__section")?.childNodes).toHaveLength(1);
    });

    it("gives an image tag no unsafe address", () => {
      const { container } = render(
        <Markdown block={block('<img src="javascript:alert(1)">')} blockId="b1" index={0} />,
      );
      expect(container.querySelector("a")?.hasAttribute("href")).toBe(false);
    });

    it("shows tags as typed in a heading and a table cell", () => {
      const { container } = render(
        <Markdown
          block={block("# A <Item>\n\n| List<Item> |\n| - |\n| a<br>b |")}
          blockId="b1"
          index={0}
        />,
      );
      expect(
        [...container.querySelectorAll("h1, th, td")].map((element) => element.textContent),
      ).toEqual(["A <Item>", "List<Item>", "a<br>b"]);
    });
  });

  it("renders a GFM table with header and body rows", () => {
    const { container } = render(
      <Markdown block={block("| A | B |\n| --- | --- |\n| 1 | 2 |")} blockId="b1" index={0} />,
    );
    const table = container.querySelector("table.sbk-markdown__table");
    expect(table?.querySelectorAll("th")).toHaveLength(2);
    expect(table?.querySelectorAll("td")).toHaveLength(2);
    expect(screen.getByText("1")).toBeTruthy();
  });

  it("joins a run of consecutive paragraphs into one section with spacers between them", () => {
    const { container } = render(
      <Markdown block={block("first\n\nsecond")} blockId="b1" index={0} />,
    );
    const sections = container.querySelectorAll(".sbk-markdown__section");
    expect(sections).toHaveLength(1);
    expect(sections[0]?.querySelectorAll(".sbk-rich-text__br")).toHaveLength(1);
  });

  it("puts a paragraph break after a paragraph unless it comes last", () => {
    const breaks = (text: string) => {
      const { container } = render(<Markdown block={block(text)} blockId="b1" index={0} />);
      return container.querySelectorAll(".sbk-rich-text__br").length;
    };
    expect(breaks("One")).toBe(0);
    expect(breaks("One\n\nTwo")).toBe(1);
    expect(breaks("One\n\n# Two")).toBe(1);
  });

  it("puts a paragraph break after a list, quote or code snippet unless it comes last", () => {
    const { container } = render(
      <Markdown block={block("- a\n\n1. b\n\n> c\n\n```\nd\n```\n\n> e")} blockId="b1" index={0} />,
    );
    const kinds = [...(container.firstElementChild?.children ?? [])].map((el) =>
      el.classList.contains("sbk-markdown__section") ? "br" : el.tagName.toLowerCase(),
    );
    expect(kinds).toEqual(["ul", "br", "ol", "br", "blockquote", "br", "pre", "br", "blockquote"]);
  });

  it("renders emoji shortcodes in plain text", () => {
    const { container } = render(<Markdown block={block("Nice :tada:")} blockId="b1" index={0} />);
    expect(container.querySelector(".sbk-emoji, img, svg")).toBeTruthy();
  });
});

describe("<Markdown> deep nesting", () => {
  const html = (text: string) =>
    renderToStaticMarkup(<Markdown block={block(text)} blockId="b1" index={0} />);

  it("renders deeply nested bullet lists, the deepest as plain text", () => {
    const out = html(`${"- ".repeat(200)}x`);
    expect(out).toContain("x");
    expect(out.match(/<ul/g)?.length).toBeLessThanOrEqual(32);
  });

  it("renders deeply nested ordered lists, the deepest as plain text", () => {
    const out = html(`${"1. ".repeat(200)}x`);
    expect(out).toContain("x");
    expect(out.match(/<ol/g)?.length).toBeLessThanOrEqual(32);
  });

  it("renders deeply nested emphasis, the deepest as plain text", () => {
    const out = html(`${"*".repeat(500)}a${"*".repeat(500)}`);
    expect(out).toContain("a");
    expect(out.match(/<[bi]>/g)?.length).toBeLessThanOrEqual(32);
  });
});

// Slack's HTML marks every link in a markdown block that has the card (`mrkdwn-link-url-hover-card`).
describe("<Markdown> card on a link", () => {
  it.each([
    [
      "with a text of its own",
      "[Guide](https://example.com/guide)",
      "Guide",
      "https://example.com/guide",
    ],
    [
      "for an image",
      "![Chart](https://example.com/chart.png)",
      "Chart",
      "https://example.com/chart.png",
    ],
    [
      "in a table",
      "| [Cell](https://example.com/cell) |\n| - |",
      "Cell",
      "https://example.com/cell",
    ],
    [
      "in a quote in a list",
      "- > [Item](https://example.com/item)",
      "Item",
      "https://example.com/item",
    ],
  ])("shows the address of a link %s", (_, text, name, address) => {
    vi.useFakeTimers();
    try {
      render(<Markdown block={block(text)} blockId="b1" index={0} />);
      fireEvent.mouseEnter(screen.getByRole("link", { name }));
      act(() => void vi.advanceTimersByTime(1000));
      expect(document.querySelector(".sbk-link-card__url")?.textContent).toBe(address);
    } finally {
      vi.useRealTimers();
    }
  });

  // Slack draws the card on every link, also one a browser doesn't follow
  // (extra/fidelity/markdown/link-addresses@hover-link-8).
  describe("whose address isn't followed", () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());

    const pointAt = (address: string) => {
      render(<Markdown block={block(`[Link text](${address})`)} blockId="b1" index={0} />);
      fireEvent.mouseEnter(screen.getByText("Link text"));
      act(() => void vi.advanceTimersByTime(1000));
      return document.querySelector(".sbk-link-card__url")?.textContent;
    };

    it.each(["localhost:3000", "localhost:3000/x", "example.com:80/x", "127.0.0.1:8080?a=b"])(
      "shows %s",
      (address) => {
        expect(pointAt(address)).toBe(address);
      },
    );

    it("opens nothing for a name with a port, from the link or the card", () => {
      const open = vi.spyOn(window, "open").mockImplementation(() => null);
      pointAt("localhost:3000/x");
      expect(screen.getByText("Link text").hasAttribute("href")).toBe(false);
      fireEvent.click(screen.getByRole("button", { name: "Open in new tab" }));
      expect(open).not.toHaveBeenCalled();
      open.mockRestore();
    });

    it.each(["javascript:1", "javascript:alert(1)", "data:80", "data:text/html,x", "a:b", "a:80"])(
      "shows no card for %s, which only looks like one",
      (address) => {
        expect(pointAt(address)).toBeUndefined();
      },
    );

    it.each(["ftp://example.com/a", "foo://bar"])("shows %s, as in mrkdwn", (address) => {
      expect(pointAt(address)).toBe(address);
      expect(screen.getByText("Link text").hasAttribute("href")).toBe(false);
    });

    it.each([
      "javascript://example.com/",
      "JAVASCRIPT://example.com/",
      "java&#115;cript://example.com/",
      "javascript&colon;//example.com/",
      "data://text/html,x",
      "vbscript://example.com/",
    ])("shows no card for %s", (address) => {
      expect(pointAt(address)).toBeUndefined();
    });

    it.each(["tel:123", "mailto:name@example.com"])("still follows %s", (address) => {
      expect(pointAt(address)).toBe(address);
      expect(screen.getByText("Link text").getAttribute("href")).toBe(address);
    });
  });
});

// extra/fidelity/markdown/long-table
it("cuts a table of more than ten rows, and opens and copies all of it", () => {
  const writeText = vi.fn(async () => {});
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  try {
    const rows = Array.from({ length: 11 }, (_, i) => `| **Row ${i + 1}** | :tada: |`);
    const text = ["| Name | Mood |", "|---|--:|", ...rows].join("\n");
    const { container } = render(<Markdown block={block(text)} blockId="b1" index={0} />);
    expect(container.querySelectorAll("tr")).toHaveLength(10);

    fireEvent.click(screen.getByRole("button", { name: "Copy table" }));
    const copied = Array.from({ length: 11 }, (_, i) => `Row ${i + 1}\t:tada:`);
    expect(writeText).toHaveBeenCalledWith(["Name\tMood", ...copied].join("\n"));

    fireEvent.click(screen.getByRole("button", { name: "Open full table" }));
    const drawn = [...screen.getByRole("dialog", { name: "Table" }).querySelectorAll("tr")];
    expect(drawn).toHaveLength(12);
    expect(drawn[11]!.querySelector("b")?.textContent).toBe("Row 11");
    expect(drawn[11]!.querySelectorAll("td")[1]!.style.textAlign).toBe("right");
  } finally {
    vi.unstubAllGlobals();
  }
});
