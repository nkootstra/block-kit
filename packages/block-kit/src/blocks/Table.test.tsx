import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BlockKitProvider } from "../context";
import type { Json } from "../types";
import { Table } from "./Table";

/** Table's block prop is narrowed beyond `Json`; tests build plain JSON fixtures and cast in. */
function asTableBlock(value: object): ComponentProps<typeof Table>["block"] {
  return value as ComponentProps<typeof Table>["block"];
}

function richText(text: string, bold = false): Json {
  return {
    type: "rich_text",
    elements: [
      {
        type: "rich_text_section",
        elements: [{ type: "text", text, ...(bold ? { style: { bold: true } } : {}) }],
      },
    ],
  };
}

afterEach(cleanup);

describe("<Table>", () => {
  it("renders the first row as a header and the rest as body rows", () => {
    const block = {
      type: "table",
      rows: [
        [richText("Header 1", true), richText("Header 2", true)],
        [richText("Datum 1"), richText("Datum 2")],
      ],
    };
    render(<Table block={asTableBlock(block)} blockId="b1" index={0} />);
    const headerCell = screen.getByText("Header 1");
    expect(headerCell.closest("th")).toBeTruthy();
    const bodyCell = screen.getByText("Datum 1");
    expect(bodyCell.closest("td")).toBeTruthy();
  });

  it("applies column_settings alignment and wrapping per column", () => {
    const block = {
      type: "table",
      rows: [[richText("Header 1"), richText("Header 2")]],
      column_settings: [{ align: "right" }, { is_wrapped: true }],
    };
    render(<Table block={asTableBlock(block)} blockId="b1" index={0} />);
    const first = screen.getByText("Header 1").closest("th");
    const second = screen.getByText("Header 2").closest("th");
    expect(first?.style.textAlign).toBe("right");
    expect(second?.style.whiteSpace).toBe("normal");
  });

  it("draws the emoji, @here, date and channel of a rich text cell, its sections on one line", () => {
    const cell = (...sections: Json[][]): Json => ({
      type: "rich_text",
      elements: sections.map((elements) => ({ type: "rich_text_section", elements })),
    });
    const block = {
      type: "table",
      rows: [
        [{ type: "raw_text", text: "Notes" }],
        [
          cell([
            { type: "emoji", name: "warning" },
            { type: "text", text: " Slow" },
          ]),
        ],
        [
          cell([
            { type: "broadcast", range: "here" },
            { type: "text", text: " due " },
            { type: "date", timestamp: 1767261600, format: "{date_short}", fallback: "no date" },
          ]),
        ],
        [cell([{ type: "channel", channel_id: "C0123456789" }])],
        [cell([{ type: "text", text: "First line" }], [{ type: "text", text: "Second line" }])],
      ],
    };
    const { container } = render(
      <BlockKitProvider timeZone="UTC">
        <Table block={asTableBlock(block)} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    expect(screen.getByRole("img", { name: "warning emoji" })).toBeTruthy();
    expect(Array.from(container.querySelectorAll("td"), (td) => td.textContent)).toEqual([
      " Slow",
      "@here due Jan 1, 2026",
      "Private channel",
      "First lineSecond line",
    ]);
  });

  // extra/fidelity/table/rows-8-very-tall
  it("draws a line break in a rich text cell as a new line, and copies it", () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    try {
      const rows = [[richText("Task")], [richText("Line 1\nLine 2", true)]];
      const block = asTableBlock({ type: "table", rows });
      const { container } = render(<Table block={block} blockId="b1" index={0} />);
      const cell = container.querySelector("td")!;
      expect(cell.innerHTML).toContain("Line 1<br>Line 2");
      fireEvent.click(screen.getByRole("button", { name: "Copy table" }));
      expect(writeText).toHaveBeenCalledWith("Task\nLine 1 Line 2");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each([
    ["one line break", "a\nb"],
    ["two line breaks in a row", "a\n\nb"],
    ["three line breaks in a row", "a\n\n\nb"],
  ])("keeps %s in the downloaded table", async (_count, text) => {
    const raw = { type: "raw_text", text };
    const files: Blob[] = [];
    vi.stubGlobal(
      "URL",
      class extends URL {
        static override createObjectURL = (file: Blob) => (files.push(file), "blob:table");
        static override revokeObjectURL = () => {};
      },
    );
    const press = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    try {
      const block = asTableBlock({
        type: "table",
        rows: [[richText("Task")], [richText(text)], [raw]],
      });
      render(<Table block={block} blockId="b1" index={0} />);
      fireEvent.click(screen.getByRole("button", { name: "Download table" }));
      expect(files).toHaveLength(1);
      const saved = await new Promise((done) => {
        const reader = new FileReader();
        reader.onload = () => done(reader.result);
        reader.readAsText(files[0]!);
      });
      expect(saved).toBe(`Task\n"${text}"\n"${text}"`);
    } finally {
      press.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  // extra/fidelity/table/cell-breaks, cell-breaks-edges, cell-breaks-elements
  describe("line breaks in a cell", () => {
    /** What a cell draws: a `<br>` as `/`, a gap of 8px as `_`. */
    const drawn = (cell: Json) => {
      const block = asTableBlock({ type: "table", rows: [[richText("Task")], [cell]] });
      const { container } = render(<Table block={block} blockId="b1" index={0} />);
      const td = container.querySelector("td")!;
      for (const br of td.querySelectorAll("br")) br.replaceWith("/");
      for (const gap of td.querySelectorAll(".sbk-rich-text__br")) gap.replaceWith("_");
      return td.textContent;
    };
    const raw = (text: string): Json => ({ type: "raw_text", text });

    it.each([
      ["one", "a\nb", "a/b", "a/b"],
      ["two", "a\n\nb", "a_b", "a_b"],
      ["three", "a\n\n\nb", "a__b", "a__b"],
      ["four", "a\n\n\n\nb", "a___b", "a___b"],
      ["one at the start", "\na", "a", "/a"],
      ["two at the start", "\n\na", "a", "_a"],
      ["one at the end", "a\n", "a/", "a/"],
      ["two at the end", "a\n\n", "a_", "a_"],
    ])("draws %s as Slack does", (_which, text, rich, plain) => {
      expect(drawn(richText(text))).toBe(rich);
      expect(drawn(richText(text, true))).toBe(rich);
      expect(drawn(raw(text))).toBe(plain);
    });

    it("leaves a gap for one at the start of a later section", () => {
      const section = (text: string) => ({
        type: "rich_text_section",
        elements: [{ type: "text", text }],
      });
      expect(drawn({ type: "rich_text", elements: [section("a\n"), section("\nb")] })).toBe("a/_b");
    });
  });

  it("renders nothing when there are no rows", () => {
    const block = { type: "table", rows: [] };
    const { container } = render(<Table block={asTableBlock(block)} blockId="b1" index={0} />);
    expect(container.querySelector("thead")).toBeNull();
    expect(container.querySelectorAll("tbody tr").length).toBe(0);
  });
});

// extra/fidelity/table/styled-links
describe("<Table> links with a style", () => {
  it.each([
    ["bold", "B"],
    ["italic", "I"],
    ["code", "CODE"],
    ["underline", "U"],
    ["strike", "S"],
  ])("draws a %s link in a <%s>", (style, tag) => {
    const link: Json = { type: "link", url: "https://example.com/docs", text: "The notes" };
    const cell: Json = {
      type: "rich_text",
      elements: [{ type: "rich_text_section", elements: [{ ...link, style: { [style]: true } }] }],
    };
    const rows = [[{ type: "raw_text", text: "Link" }], [cell]];
    render(<Table block={asTableBlock({ type: "table", rows })} blockId="b1" index={0} />);
    const drawn = screen.getByRole("link", { name: "The notes" });
    expect(drawn.getAttribute("href")).toBe("https://example.com/docs");
    expect(drawn.closest(tag)).not.toBeNull();
  });
});

// extra/fidelity/table/header-links@hover-link-1
it("shows the card with the address when the pointer rests on a link in a table", () => {
  const cell = (text: string): Json => ({
    type: "rich_text",
    elements: [
      {
        type: "rich_text_section",
        elements: [{ type: "link", url: `https://example.com/${text}`, text }],
      },
    ],
  });
  const block = asTableBlock({ type: "table", rows: [[cell("header")], [cell("body")]] });
  vi.useFakeTimers();
  try {
    render(<Table block={block} blockId="b1" index={0} />);
    const address = () => document.querySelector(".sbk-link-card__url")?.textContent;
    for (const name of ["header", "body"]) {
      const link = screen.getByRole("link", { name });
      fireEvent.mouseEnter(link);
      act(() => void vi.advanceTimersByTime(1000));
      expect(address()).toBe(`https://example.com/${name}`);
      fireEvent.click(link);
      expect(address()).toBeUndefined();
    }
  } finally {
    vi.useRealTimers();
  }
});

// extra/fidelity/table/rows-9, rows-10, rows-11, rows-12, rows-30
describe("<Table> with more than ten rows", () => {
  const raw = (text: string): Json => ({ type: "raw_text", text });
  /** A header and `count - 1` rows below it: "Row 1", "Row 2", … */
  const numbered = (count: number, extra: object = {}) =>
    asTableBlock({
      type: "table",
      rows: Array.from({ length: count }, (_, i) => [raw(i === 0 ? "Name" : `Row ${i}`)]),
      ...extra,
    });
  const show = (block: ComponentProps<typeof Table>["block"]) =>
    render(<Table block={block} blockId="b1" index={0} />).container;
  const texts = (root: Element) => Array.from(root.querySelectorAll("tr"), (tr) => tr.textContent);
  const openButton = () => screen.getByRole("button", { name: "Open full table" });
  const FIRST_TEN = ["Name", ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `Row ${n}`)];

  it("draws all ten rows of a table of ten, without a button", () => {
    const container = show(numbered(10));
    expect(texts(container)).toEqual(FIRST_TEN);
    expect(screen.queryByRole("button", { name: "Open full table" })).toBeNull();
  });

  it("draws the first ten rows of a table of eleven, header included, and a button", () => {
    const container = show(numbered(11));
    expect(texts(container)).toEqual(FIRST_TEN);
    expect(openButton()).toBeTruthy();
  });

  it("gives a server render the same cut", () => {
    const html = renderToString(<Table block={numbered(12)} blockId="b1" index={0} />);
    const page = document.createElement("div");
    page.innerHTML = html;
    expect(texts(page)).toEqual(FIRST_TEN);
    expect(page.querySelector("button")?.textContent).toBe("Open full table");
  });

  it("opens every row in a dialog called Table, which takes the focus", () => {
    show(numbered(12));
    fireEvent.click(openButton());
    const dialog = screen.getByRole("dialog", { name: "Table" });
    expect(texts(dialog)).toEqual([...FIRST_TEN, "Row 10", "Row 11"]);
    expect(document.activeElement).toBe(dialog);
    expect(within(dialog).queryByRole("heading")).toBeNull();
  });

  it("opens the dialog on a click anywhere on the table", () => {
    const container = show(numbered(12));
    fireEvent.click(container.querySelector(".sbk-table__open-layer")!);
    expect(screen.getByRole("dialog", { name: "Table" })).toBeTruthy();
  });

  it("keeps the alignment, wrapping and rich text of the cells in the dialog", () => {
    const block = numbered(11, { column_settings: [{ align: "right", is_wrapped: true }] });
    block.rows[10] = [richText("Last", true)];
    show(block);
    fireEvent.click(openButton());
    const cell = within(screen.getByRole("dialog")).getByText("Last");
    expect(cell.closest("b")).toBeTruthy();
    expect(cell.closest("td")?.style.textAlign).toBe("right");
    expect(cell.closest("td")?.style.whiteSpace).toBe("normal");
  });

  it.each([
    ["Escape", () => fireEvent.keyDown(document.activeElement!, { key: "Escape" })],
    ["the close button", () => fireEvent.click(screen.getByRole("button", { name: "Close" }))],
    [
      "a click outside it",
      () => fireEvent.click(document.querySelector(".sbk-chart-table-layer")!),
    ],
  ])("closes with %s and gives the focus back to the button", (_, close) => {
    show(numbered(12));
    fireEvent.click(openButton());
    close();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(openButton());
  });

  it("gives the focus to the button after a click elsewhere on the table opened the dialog", () => {
    const container = show(numbered(12));
    fireEvent.click(container.querySelector(".sbk-table__open-layer")!);
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(document.activeElement).toBe(openButton());
  });

  it("opens on a press that moves a little, and not on a drag over the table", () => {
    const layer = show(numbered(12)).querySelector(".sbk-table__open-layer")!;
    const drag = (to: number) => {
      fireEvent.mouseDown(layer, { clientX: 100, clientY: 40 });
      fireEvent.click(layer, { clientX: to, clientY: 40, detail: 1 });
    };
    drag(160);
    expect(screen.queryByRole("dialog")).toBeNull();
    drag(102);
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  it("tells a screen reader how many rows a cut table has", () => {
    const count = (block: ReturnType<typeof numbered>) =>
      show(block).querySelector("table")!.getAttribute("aria-rowcount");
    expect(count(numbered(12))).toBe("12");
    expect(count(numbered(10))).toBeNull();
  });

  it("moves Tab from the rows through their links to the close button, and around", () => {
    const block = numbered(12);
    const link = { type: "link", url: "https://example.com/notes", text: "Notes" };
    block.rows[11] = [
      { type: "rich_text", elements: [{ type: "rich_text_section", elements: [link] }] },
    ];
    show(block);
    fireEvent.click(openButton());
    const dialog = screen.getByRole("dialog");
    const stops = [
      within(dialog).getByRole("region", { name: "Table" }),
      within(dialog).getByRole("link", { name: "Notes" }),
      within(dialog).getByRole("button", { name: "Close" }),
    ];
    for (const stop of [...stops, stops[0]!]) {
      fireEvent.keyDown(document.activeElement!, { key: "Tab" });
      expect(document.activeElement).toBe(stop);
    }
    fireEvent.keyDown(document.activeElement!, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(stops[2]);
  });

  // extra/fidelity/table/rows-30@full-table
  it("draws a line at the edges of the dialog where more rows are out of view", () => {
    const heights = { scrollHeight: 848, clientHeight: 787 };
    for (const [name, value] of Object.entries(heights))
      vi.spyOn(HTMLElement.prototype, name as "scrollHeight", "get").mockReturnValue(value);
    try {
      show(numbered(30));
      fireEvent.click(openButton());
      const content = document.querySelector(".sbk-chart-table__content")!;
      const edges = () =>
        Object.keys(
          (document.querySelector(".sbk-chart-table__edges") as HTMLElement).dataset,
        ).sort();
      expect(edges()).toEqual(["below"]);
      fireEvent.scroll(content, { target: { scrollTop: 30 } });
      expect(edges()).toEqual(["above", "below"]);
      fireEvent.scroll(content, { target: { scrollTop: 61 } });
      expect(edges()).toEqual(["above"]);
    } finally {
      vi.restoreAllMocks();
    }
  });

  it("copies every row, also those it doesn't draw", () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    try {
      const block = numbered(11);
      block.rows[10] = [
        {
          type: "rich_text",
          elements: [
            {
              type: "rich_text_section",
              elements: [
                { type: "emoji", name: "warning" },
                { type: "text", text: " Late" },
              ],
            },
          ],
        },
      ];
      show(block);
      fireEvent.click(screen.getByRole("button", { name: "Copy table" }));
      expect(writeText).toHaveBeenCalledWith([...FIRST_TEN, ":warning: Late"].join("\n"));
      expect(document.querySelectorAll("table")).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  // extra/modal/long-table, extra/home/long-table
  it.each([
    ["modal", 12, 0],
    ["home", 10, 1],
  ] as const)("on a %s draws %i of twelve rows", (surface, drawn, buttons) => {
    const { container } = render(
      <BlockKitProvider surface={surface}>
        <Table block={numbered(12)} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    expect(texts(container)).toHaveLength(drawn);
    expect(screen.queryAllByRole("button", { name: "Open full table" })).toHaveLength(buttons);
  });
});
