import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TaskRichText } from "./blocks/RichText";
import { BlockKitProvider } from "./context";
import { Message } from "./Message";

afterEach(cleanup);

type Part = Record<string, unknown>;
const text = (value: string, style?: object): Part => ({ type: "text", text: value, style });
const link = (value?: string): Part => ({
  type: "link",
  url: "https://example.com/a",
  text: value,
});
const section = (...elements: Part[]): Part => ({ type: "rich_text_section", elements });
const quote = (...elements: Part[]): Part => ({ type: "rich_text_quote", elements });
const code = (value: string, more: object = {}): Part => ({
  type: "rich_text_preformatted",
  elements: [text(value)],
  ...more,
});
const list = (items: string[], more: object = {}): Part => ({
  type: "rich_text_list",
  style: "bullet",
  elements: items.map((item) => section(text(item))),
  ...more,
});
const rich = (...elements: Part[]) => ({ type: "rich_text", elements });

/** As many characters as asked, without a space. */
const letters = (count: number) => "abcdefghij".repeat(Math.ceil(count / 10)).slice(0, count);
const lines = (count: number) =>
  Array.from({ length: count }, (_, i) => `Line ${i + 1}`).join("\n");

/** What a reader sees of an element: a line per section, item or break, without the button. */
const seen = (root: Element = document.querySelector(".sbk-task-rich-text")!) => {
  const copy = root.cloneNode(true) as HTMLElement;
  for (const el of copy.querySelectorAll("[hidden], button, .sbk-rich-text__br-copy")) el.remove();
  for (const br of copy.querySelectorAll("br, .sbk-rich-text__br")) br.replaceWith("\n");
  for (const block of copy.querySelectorAll("div, li, blockquote, pre")) block.append("\n");
  return copy.textContent.replace(/\n+/g, "\n").trim();
};
const button = () => screen.queryByRole("button", { name: /^Show/ })?.textContent;
const draw = (...parts: Part[]) => render(<TaskRichText value={rich(...parts)} />);

describe("long details and output of a task", () => {
  it("shows 250 characters, and all of it after a press on Show more", () => {
    draw(section(text(letters(320))));
    expect(seen()).toBe(`${letters(250)}…`);

    const more = screen.getByRole("button", { name: "Show more" });
    expect(more.getAttribute("aria-expanded")).toBe("false");
    more.focus();
    fireEvent.click(more);
    expect(seen()).toBe(letters(320));
    expect(more.textContent).toBe("Show less");
    expect(more.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(more);

    fireEvent.click(more);
    expect(seen()).toBe(`${letters(250)}…`);
  });

  it.each<[string, Part[], string, string | undefined]>([
    ["250 characters whole", [section(text(letters(250)))], letters(250), undefined],
    [
      "no space before the dots",
      [section(text(`${letters(249)} and more`))],
      `${letters(249)}…`,
      "Show more",
    ],
    ["three lines whole", [section(text(lines(3)))], lines(3), undefined],
    [
      "a button for a break after the third line",
      [section(text(`${lines(3)}\n`))],
      lines(3),
      "Show more",
    ],
    [
      "empty lines as lines",
      [section(text(lines(5).replaceAll("\n", "\n\n")))],
      "Line 1\nLine 2",
      "Show more",
    ],
    [
      "no period before the dots",
      [section(text(`${letters(249)}..`))],
      `${letters(249)}…`,
      "Show more",
    ],
    ["three lines of four, without dots", [section(text(lines(4)))], lines(3), "Show more"],
    [
      "three sections of four",
      [1, 2, 3, 4].map((i) => section(text(`Line ${i}`))),
      lines(3),
      "Show more",
    ],
    [
      "250 characters of two sections",
      [section(text(letters(150))), section(text(letters(150)))],
      `${letters(150)}\n${letters(100)}…`,
      "Show more",
    ],
    [
      "three items of a list",
      [list(["Line 1", "Line 2", "Line 3", "Line 4"])],
      lines(3),
      "Show more",
    ],
    [
      "a section and two items",
      [section(text("Line 1")), list(["Line 2", "Line 3", "Line 4"])],
      lines(3),
      "Show more",
    ],
    ["three lines of code", [code(lines(5))], lines(3), "Show more"],
    ["three lines of a quote", [quote(text(lines(5)))], lines(3), "Show more"],
  ])("shows %s", (_, parts, expected, name) => {
    draw(...parts);
    expect(seen()).toBe(expected);
    expect(button()).toBe(name);
  });

  it("keeps the style and the link of a text it cuts", () => {
    const { container } = draw(section(text(letters(240)), text(letters(20), { bold: true })));
    expect(seen()).toBe(`${letters(240)}${letters(10)}…`);
    expect(seen(container.querySelector("b")!)).toBe(letters(10));
    cleanup();
    draw(section(text(letters(240)), link(letters(20))));
    const cut = screen.getByRole("link");
    expect(seen()).toBe(`${letters(240)}${letters(10)}…`);
    expect(cut.textContent).toBe(letters(10));
    expect(cut.getAttribute("href")).toBe("https://example.com/a");
  });

  it("counts an emoji as one character, one that is typed as its length, and shows a mention whole", () => {
    const tada = Array.from({ length: 5 }, () => ({ type: "emoji", name: "tada" }));
    draw(section(text(letters(100)), ...tada, text(letters(200))));
    expect(seen()).toBe(`${letters(100)}${letters(145)}…`);
    cleanup();
    draw(section(text(`${letters(100)}🚀🚀🚀🚀🚀${letters(200)}`)));
    expect(seen()).toBe(`${letters(100)}🚀🚀🚀🚀🚀${letters(140)}…`);
    cleanup();
    draw(section(text(`${letters(243)}👩‍💻👩‍💻`)));
    expect(seen()).toBe(`${letters(243)}👩‍💻…`);
    cleanup();

    const mention = (before: number) =>
      render(
        <BlockKitProvider resolvers={{ user: () => "Ada Lovelace" }}>
          <TaskRichText
            value={rich(
              section(
                text(letters(before)),
                { type: "user", user_id: "U0123456789" },
                text(" did"),
              ),
            )}
          />
        </BlockKitProvider>,
      );
    // "@Ada Lovelace" has 13 characters.
    mention(235);
    expect(seen()).toBe(`${letters(235)}@Ada Lovelace d…`);
    cleanup();
    mention(245);
    expect(seen()).toBe(`${letters(245)}@Ada Lovelace…`);
    cleanup();
    mention(250);
    expect(seen()).toBe(`${letters(250)}…`);
  });

  // extra/fidelity/task-card/long-exact
  it.each<[string, Part[], string]>([
    ["a line with only dots for a section", [section(text("After"))], "\n…"],
    ["one bullet with only dots for a list", [list(["Item 1", "Item 2"])], "\n…"],
    [
      "the dots below an emoji alone",
      [section({ type: "emoji", name: "tada" }), section(text("After"))],
      "\n…",
    ],
  ])("shows %s after exactly 250 characters", (_, after, end) => {
    const { container } = draw(section(text(letters(250))), ...after);
    expect(seen()).toBe(`${letters(250)}${end}`);
    const visible = (selector: string) =>
      [...container.querySelectorAll(selector)].filter((el) => !el.closest("[hidden]")).length;
    expect(visible("li")).toBe(after[0]!.type === "rich_text_list" ? 1 : 0);
    expect(visible("img")).toBe(after.length - 1);
    expect(button()).toBe("Show more");
  });

  it("draws an emoji alone at its usual size, as Slack does in a task", () => {
    const { container } = draw(section({ type: "emoji", name: "tada" }));
    expect(container.querySelector("img")).not.toBeNull();
    expect(container.querySelector(".sbk-rich-text__jumbo-emoji")).toBeNull();
  });

  it("cuts between a letter and the accent typed after it, as Slack does", () => {
    draw(section(text(`${letters(249)}e\u0301${letters(20)}`)));
    expect(seen()).toBe(`${letters(249)}e…`);
  });

  it("puts the dots right after the text before a mention that doesn't fit", () => {
    draw(section(text(`${letters(249)} `), { type: "user", user_id: "U0123456789" }));
    expect(seen()).toBe(`${letters(249)}…`);
  });

  it("counts a section of only emoji, and never cuts it", () => {
    const tada = (count: number) =>
      Array.from({ length: count }, () => ({ type: "emoji", name: "tada" }));
    const { container } = draw(section(...tada(260)), section(text("After")));
    const images = [...container.querySelectorAll("img")];
    expect(images.filter((image) => !image.closest("[hidden]"))).toHaveLength(260);
    expect(seen()).not.toContain("After");
    cleanup();
    draw(section(...tada(10)), section(text(letters(300))));
    expect(seen()).toBe(`${letters(240)}…`);
  });

  it("leaves no empty lines above the button", () => {
    draw(section(text(`${lines(2)}\n\n${lines(3)}`)));
    expect(document.querySelector(".sbk-rest-shown")!.lastChild!.textContent).toBe("Line 2");
  });

  it("counts a link without a text as its address", () => {
    draw(section(text(letters(240)), link()));
    expect(seen()).toBe(`${letters(240)}${"https://example.com/a".slice(0, 10)}…`);
  });

  it("cuts code with a language, and holds all of it for paper", () => {
    const { container } = draw(code(lines(5), { language: "js" }));
    expect(seen()).toContain("Line 3");
    expect(seen()).not.toContain("Line 4");
    expect(container.querySelector(".sbk-rest")?.textContent).toContain("Line 5");
  });

  it("hides a list of which nothing shows, with its place in the one before it", () => {
    const { container } = draw(
      list(["1", "2", "3"]),
      list(["4"], { indent: 1 }),
      list(["5"]),
      section(text("After")),
    );
    expect(seen()).toBe("1\n2\n3");
    const nested = container.querySelector("ul ul")!;
    expect(nested.textContent).toBe("4");
    expect((nested as HTMLElement).hidden).toBe(true);
    // The list after it goes on in the first one.
    expect(container.querySelectorAll("ul")).toHaveLength(2);
  });

  it("shows a part that an app adds to the same details object", () => {
    const value = rich(section(text("One")));
    const { rerender } = render(<TaskRichText value={value} />);
    value.elements.push(section(text("Two")));
    rerender(<TaskRichText value={value} />);
    expect(seen()).toBe("One\nTwo");
    value.elements.push(section(text(lines(2))));
    rerender(<TaskRichText value={value} />);
    expect(seen()).toBe("One\nTwo\nLine 1");
    expect(button()).toBe("Show more");
  });

  it("numbers on in the hidden items of a list, which stay in it", () => {
    const { container } = draw(
      list(["1", "2"], { style: "ordered" }),
      list(["3", "4"], { style: "ordered" }),
      section(text("After")),
    );
    expect(container.querySelectorAll("ol")).toHaveLength(1);
    expect([...container.querySelectorAll("li")].map((li) => li.hidden)).toEqual([
      false,
      false,
      false,
      true,
    ]);
    expect(seen()).toBe("1\n2\n3");
  });

  it("opens the details and the output of a card each on their own", () => {
    const long = rich(section(text(lines(4))));
    render(
      <Message
        ts={43_200}
        timeZone="UTC"
        blocks={
          [
            {
              type: "task_card",
              task_id: "1",
              title: "T",
              status: "complete",
              details: long,
              output: long,
            },
          ] as never
        }
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "T" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Show more" })[1]!);
    const [details, output] = document.querySelectorAll(".sbk-task-rich-text");
    expect(seen(details)).toBe(lines(3));
    expect(seen(output)).toBe(lines(4));
  });

  it("cuts a task's details in a plan too", () => {
    const tasks = [
      { task_id: "1", title: "T", status: "complete", details: rich(section(text(lines(4)))) },
    ];
    render(
      <Message
        ts={43_200}
        timeZone="UTC"
        blocks={[{ type: "plan", plan_id: "p", title: "P", tasks }] as never}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "P" }));
    expect(seen()).toBe(lines(3));
    fireEvent.click(screen.getByRole("button", { name: "Show more" }));
    expect(seen()).toBe(lines(4));
  });

  it("holds all of the text in a server's HTML, and hydrates without an error", async () => {
    const element = (
      <TaskRichText value={rich(section(text(letters(260))), code("last", { language: "js" }))} />
    );
    const host = document.createElement("div");
    host.innerHTML = renderToString(element);
    expect(host.textContent).toContain("last");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const root = await act(() => hydrateRoot(host, element));
    expect(error).not.toHaveBeenCalled();
    act(() => root.unmount());
    error.mockRestore();
  });

  it("keeps the card of a citation that shows, cut and in full", () => {
    vi.useFakeTimers();
    try {
      const citation = (index: number): Part => ({
        type: "citation",
        url: "https://example.com/source",
        text: "Source",
        index,
        details: {
          citation_type: "web",
          display_name: "example.com",
          title: `Page ${index}`,
          snippet: "A snippet of the page",
        },
      });
      const title = (name: RegExp) => {
        const anchor = screen.getByRole("link", { name }).parentElement!;
        fireEvent.mouseEnter(anchor);
        act(() => void vi.advanceTimersByTime(350));
        const shown = document.querySelector(".sbk-citation-card__title")?.textContent;
        fireEvent.mouseLeave(anchor);
        act(() => void vi.advanceTimersByTime(250));
        return shown;
      };
      draw(section(citation(1), text(` ${letters(320)} `), citation(2)));
      expect(title(/^1/)).toBe("Page 1");
      fireEvent.click(screen.getByRole("button", { name: "Show more" }));
      expect(title(/^1/)).toBe("Page 1");
      expect(title(/^2/)).toBe("Page 2");
    } finally {
      vi.useRealTimers();
    }
  });
});
