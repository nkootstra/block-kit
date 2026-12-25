import { readFileSync } from "node:fs";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentProps } from "react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BlockKitProvider } from "../context";
import { cssRule } from "../cssRule";
import type { Json } from "../types";
import { DataTable } from "./DataTable";

/** DataTable's block prop is narrowed beyond `Json`; tests build plain JSON fixtures and cast in. */
function asDataTableBlock(value: object): ComponentProps<typeof DataTable>["block"] {
  return value as ComponentProps<typeof DataTable>["block"];
}

function rawText(text: string): Json {
  return { type: "raw_text", text };
}
function rawNumber(value: number): Json {
  return { type: "raw_number", value, text: String(value) };
}

function bodyRowsText(container: HTMLElement): string[][] {
  const rows = container.querySelectorAll(".sbk-data-table__row");
  return Array.from(rows).map((row) =>
    Array.from(row.querySelectorAll(".sbk-data-table__truncate")).map((c) => c.textContent ?? ""),
  );
}

const numericBlock = {
  type: "data_table",
  caption: "Data table",
  rows: [
    [rawText("Name"), rawText("Amount")],
    [rawText("Alpha"), rawNumber(10)],
    [rawText("Bravo"), rawNumber(2)],
    [rawText("Charlie"), rawNumber(100)],
    [rawText("Delta"), rawNumber(5)],
  ],
};

const richCell = (...sections: Json[][]): Json => ({
  type: "rich_text",
  elements: sections.map((elements) => ({ type: "rich_text_section", elements })),
});
/** The cells of extra/fidelity/data-table/rich-cells. */
const richCells = {
  type: "data_table",
  rows: [
    [rawText("Status"), rawText("Notes")],
    [
      richCell([
        { type: "emoji", name: "white_check_mark" },
        { type: "text", text: " Healthy" },
      ]),
      richCell([
        { type: "broadcast", range: "here" },
        { type: "text", text: " due " },
        { type: "date", timestamp: 1767261600, format: "{date_short}", fallback: "no date" },
      ]),
    ],
    [
      richCell([{ type: "text", text: "First line" }], [{ type: "text", text: "Second line" }]),
      richCell([{ type: "channel", channel_id: "C0123456789" }]),
    ],
  ],
};

afterEach(cleanup);

/** Opens a column's sort menu and picks one of its items, as a user would. */
function sortBy(column: string, item: "Ascending" | "Descending" | "Clear Sort") {
  fireEvent.click(screen.getByRole("button", { name: column }));
  fireEvent.click(
    screen.getByRole(item === "Clear Sort" ? "menuitem" : "menuitemradio", { name: item }),
  );
}

describe("<DataTable> Sort menu against Slack's", () => {
  const file = (path: string) => readFileSync(join(__dirname, "../../../../fixtures", path));
  /** The items of the menu open in `root`, from top to bottom: role, text and whether it's checked. */
  const itemsOf = (root: ParentNode) =>
    [...root.querySelectorAll('[role="menu"] [role^="menuitem"]')].map((item) =>
      [item.getAttribute("role"), item.textContent, item.getAttribute("aria-checked")].join(" "),
    );

  // The replayed behavior compares the menu's name, which holds Slack's items but not ours.
  it.each([
    ["sort-open", undefined, 2],
    ["sorted-open", "Descending", 3],
  ] as const)("has the items of @%s", (state, sorted, count) => {
    const name = "catalog/table/basic-data-table";
    const slack = document.implementation.createHTMLDocument("");
    slack.body.innerHTML = brotliDecompressSync(
      file(`${name}@${state}.reference.html.br`),
    ).toString();
    const { blocks } = JSON.parse(file(`${name}.json`).toString());
    render(<DataTable block={asDataTableBlock(blocks[0])} blockId="b1" index={0} />);
    const column = screen.getAllByRole("columnheader")[0]!.textContent!;
    if (sorted) sortBy(column, sorted);
    fireEvent.click(screen.getByRole("button", { name: column }));
    expect(itemsOf(slack)).toHaveLength(count);
    expect(itemsOf(document)).toEqual(itemsOf(slack));
  });
});

describe("<DataTable> sorting", () => {
  it("renders rows in their original order before any sort", () => {
    const { container } = render(
      <DataTable block={asDataTableBlock(numericBlock)} blockId="b1" index={0} />,
    );
    expect(bodyRowsText(container).map((r) => r[0])).toEqual([
      "Alpha",
      "Bravo",
      "Charlie",
      "Delta",
    ]);
  });

  it("opens a Sort menu from a column header instead of sorting on the click, like Slack", () => {
    const { container } = render(
      <DataTable block={asDataTableBlock(numericBlock)} blockId="b1" index={0} />,
    );
    const header = screen.getByRole("button", { name: "Amount" });
    expect(header.getAttribute("aria-haspopup")).toBe("menu");
    fireEvent.click(header);

    const menu = screen.getByRole("menu");
    expect(menu.textContent).toContain("Sort");
    expect(
      screen.getAllByRole("menuitemradio").map((item) => item.getAttribute("aria-checked")),
    ).toEqual(["false", "false"]);
    expect(screen.queryByRole("menuitem", { name: "Clear Sort" })).toBeNull();
    expect(bodyRowsText(container).map((r) => r[0])).toEqual([
      "Alpha",
      "Bravo",
      "Charlie",
      "Delta",
    ]);
  });

  it("sorts numeric columns numerically, not lexicographically", () => {
    const { container } = render(
      <DataTable block={asDataTableBlock(numericBlock)} blockId="b1" index={0} />,
    );
    sortBy("Amount", "Ascending");
    expect(bodyRowsText(container).map((r) => r[1])).toEqual(["2", "5", "10", "100"]);
    expect(screen.queryByRole("menu")).toBeNull();

    sortBy("Amount", "Descending");
    expect(bodyRowsText(container).map((r) => r[1])).toEqual(["100", "10", "5", "2"]);
  });

  it("sorts text columns alphabetically", () => {
    const { container } = render(
      <DataTable block={asDataTableBlock(numericBlock)} blockId="b1" index={0} />,
    );
    sortBy("Name", "Descending");
    expect(bodyRowsText(container).map((r) => r[0])).toEqual([
      "Delta",
      "Charlie",
      "Bravo",
      "Alpha",
    ]);
  });

  it("marks the sorted column with aria-sort", () => {
    render(<DataTable block={asDataTableBlock(numericBlock)} blockId="b1" index={0} />);
    const [name, amount] = screen.getAllByRole("columnheader");
    expect(amount!.getAttribute("aria-sort")).toBe("none");
    sortBy("Amount", "Descending");
    expect(amount!.getAttribute("aria-sort")).toBe("descending");
    expect(name!.getAttribute("aria-sort")).toBe("none");
  });

  it("checks the current direction and offers Clear Sort once the column is sorted", () => {
    const { container } = render(
      <DataTable block={asDataTableBlock(numericBlock)} blockId="b1" index={0} />,
    );
    sortBy("Amount", "Ascending");
    fireEvent.click(screen.getByRole("button", { name: "Amount" }));
    expect(
      screen.getByRole("menuitemradio", { name: "Ascending" }).getAttribute("aria-checked"),
    ).toBe("true");

    fireEvent.click(screen.getByRole("menuitem", { name: "Clear Sort" }));
    expect(bodyRowsText(container).map((r) => r[0])).toEqual([
      "Alpha",
      "Bravo",
      "Charlie",
      "Delta",
    ]);
    expect(screen.getAllByRole("columnheader")[1]!.getAttribute("aria-sort")).toBe("none");
  });

  it("offers no Clear Sort on a column other than the sorted one", () => {
    render(<DataTable block={asDataTableBlock(numericBlock)} blockId="b1" index={0} />);
    sortBy("Amount", "Ascending");
    fireEvent.click(screen.getByRole("button", { name: "Name" }));
    expect(screen.queryByRole("menuitem", { name: "Clear Sort" })).toBeNull();
  });

  // catalog/table/basic-data-table@poke-column-1, extra/fidelity/data-table/many-items@tab-column-1:
  // Slack's menu takes the focus as it opens, with no item highlighted, and keeps it on Tab.
  it("moves the focus into the Sort menu it opens, and keeps it there on Tab", () => {
    render(<DataTable block={asDataTableBlock(numericBlock)} blockId="b1" index={0} />);
    fireEvent.click(screen.getByRole("button", { name: "Amount" }));
    const menu = screen.getByRole("menu");
    expect(document.activeElement).toBe(menu);
    expect(menu.querySelector("[data-active]")).toBeNull();
    const tab = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
    menu.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(true);
    expect(screen.getByRole("menu")).toBe(menu);
  });

  it("closes the menu on Escape without sorting", () => {
    render(<DataTable block={asDataTableBlock(numericBlock)} blockId="b1" index={0} />);
    const header = screen.getByRole("button", { name: "Amount" });
    fireEvent.click(header);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(header);
  });

  // catalog/table/basic-data-table@sort-desc: Slack's header has the focus after a click on an item.
  it("returns the focus to the header after a click on an item of the Sort menu", () => {
    render(<DataTable block={asDataTableBlock(numericBlock)} blockId="b1" index={0} />);
    sortBy("Amount", "Descending");
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Amount" }));
  });

  it("returns the focus to the header after Enter on an item of the Sort menu", () => {
    render(<DataTable block={asDataTableBlock(numericBlock)} blockId="b1" index={0} />);
    fireEvent.click(screen.getByRole("button", { name: "Amount" }));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    fireEvent.keyDown(document.activeElement!, { key: "Enter" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Amount" }));
  });

  it("names the Sort menu after its heading", () => {
    render(<DataTable block={asDataTableBlock(numericBlock)} blockId="b1" index={0} />);
    fireEvent.click(screen.getByRole("button", { name: "Amount" }));
    expect(screen.getByRole("menu", { name: "Sort" })).toBeTruthy();
  });

  it("tells a screen reader which item of the Sort menu the arrow keys are on", () => {
    render(<DataTable block={asDataTableBlock(numericBlock)} blockId="b1" index={0} />);
    sortBy("Amount", "Ascending");
    fireEvent.click(screen.getByRole("button", { name: "Amount" }));
    const menu = screen.getByRole("menu");
    const active = () =>
      document.getElementById(menu.getAttribute("aria-activedescendant") ?? "")?.textContent;
    expect(active()).toBeUndefined();
    const seen = ["ArrowDown", "ArrowDown", "ArrowDown"].map((key) => {
      fireEvent.keyDown(menu, { key });
      return active();
    });
    expect(seen).toEqual(["Ascending", "Descending", "Clear Sort"]);
  });

  it("picks a direction from the keyboard", () => {
    const { container } = render(
      <DataTable block={asDataTableBlock(numericBlock)} blockId="b1" index={0} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Amount" }));
    const menu = screen.getByRole("menu");
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    fireEvent.keyDown(menu, { key: "ArrowDown" });
    fireEvent.keyDown(menu, { key: "Enter" });
    expect(bodyRowsText(container).map((r) => r[1])).toEqual(["100", "10", "5", "2"]);
  });
});

describe("<DataTable> pagination", () => {
  const rows: Json[][] = [[rawText("Name")]];
  for (let i = 1; i <= 7; i++) rows.push([rawText(`Row ${i}`)]);
  const paginatedBlock = { type: "data_table", caption: "Data table", rows };

  // extra/fidelity/data-table/many-items@tab-column-1: Slack marks the current page's button.
  it("marks the current page's button as the current page", () => {
    render(<DataTable block={asDataTableBlock(paginatedBlock)} blockId="b1" index={0} />);
    const current = () =>
      ["1", "2"].map((n) => screen.getByLabelText(n).getAttribute("aria-current"));
    expect(current()).toEqual(["page", "false"]);
    fireEvent.click(screen.getByLabelText("2"));
    expect(current()).toEqual(["false", "page"]);
  });

  // Measured in Block Kit Builder on extra/fidelity/data-table/many-items (8 pages): five page
  // buttons, the current one centred once it can be, clamped at both ends.
  it("shows a window of five page buttons around the current page, as Slack does", () => {
    const many: Json[][] = [[rawText("Name")]];
    for (let i = 1; i <= 40; i++) many.push([rawText(`Row ${i}`)]);
    render(
      <DataTable
        block={asDataTableBlock({ type: "data_table", caption: "Data table", rows: many })}
        blockId="b1"
        index={0}
      />,
    );
    const shown = () =>
      [...document.querySelectorAll(".sbk-data-table__page-btn")]
        .map((b) => b.textContent)
        .join(" ");
    const seen = [shown()];
    for (let i = 0; i < 7; i++) {
      fireEvent.click(screen.getByLabelText("Next page"));
      seen.push(shown());
    }
    expect(seen).toEqual([
      "1 2 3 4 5",
      "1 2 3 4 5",
      "1 2 3 4 5",
      "2 3 4 5 6",
      "3 4 5 6 7",
      "4 5 6 7 8",
      "4 5 6 7 8",
      "4 5 6 7 8",
    ]);
  });

  it("does not show pagination controls when rows fit on one page", () => {
    render(<DataTable block={asDataTableBlock(numericBlock)} blockId="b1" index={0} />);
    expect(screen.queryByLabelText("Pagination")).toBeNull();
  });

  it("shows page_size rows per page, with the pager and the spacer to match", () => {
    const { container } = render(
      <DataTable
        block={asDataTableBlock({ ...paginatedBlock, page_size: 3 })}
        blockId="b1"
        index={0}
      />,
    );
    expect(bodyRowsText(container).map((r) => r[0])).toEqual(["Row 1", "Row 2", "Row 3"]);
    expect(
      Array.from(container.querySelectorAll(".sbk-data-table__page-btn"), (b) => b.textContent),
    ).toEqual(["1", "2", "3"]);
    fireEvent.click(screen.getByLabelText("3"));
    expect(bodyRowsText(container).map((r) => r[0])).toEqual(["Row 7"]);
    // One of three rows on the last page: two 48px rows' worth of space.
    expect(container.querySelector<HTMLElement>(".sbk-data-table__spacer")?.style.height).toBe(
      "96px",
    );
  });

  it("goes back a page at once after the payload changed to fewer pages", () => {
    const table = (page_size: number) => (
      <DataTable
        block={asDataTableBlock({ ...paginatedBlock, page_size })}
        blockId="b1"
        index={0}
      />
    );
    const { container, rerender } = render(table(3));
    fireEvent.click(screen.getByRole("button", { name: "3" }));
    expect(bodyRowsText(container)).toEqual([["Row 7"]]);
    rerender(table(5));
    expect(bodyRowsText(container)).toEqual([["Row 6"], ["Row 7"]]);
    fireEvent.click(screen.getByRole("button", { name: "Previous page" }));
    expect(bodyRowsText(container)).toEqual([
      ["Row 1"],
      ["Row 2"],
      ["Row 3"],
      ["Row 4"],
      ["Row 5"],
    ]);
  });

  it("shows every row without a pager when they fit in page_size", () => {
    const { container } = render(
      <DataTable
        block={asDataTableBlock({ ...paginatedBlock, page_size: 7 })}
        blockId="b1"
        index={0}
      />,
    );
    expect(bodyRowsText(container)).toHaveLength(7);
    expect(screen.queryByLabelText("Pagination")).toBeNull();
  });

  it.each([1, 100])("takes a page_size of %i, the ends of Slack's range", (page_size) => {
    const { container } = render(
      <DataTable
        block={asDataTableBlock({ ...paginatedBlock, page_size })}
        blockId="b1"
        index={0}
      />,
    );
    expect(bodyRowsText(container)).toHaveLength(Math.min(page_size, 7));
  });

  it.each([0, -1, 101, 2.5, "3", null])("shows 5 rows for a page_size of %j", (page_size) => {
    const { container } = render(
      <DataTable
        block={asDataTableBlock({ ...paginatedBlock, page_size })}
        blockId="b1"
        index={0}
      />,
    );
    expect(bodyRowsText(container)).toHaveLength(5);
  });

  it("shows 5 rows per page without a page_size and paginates the rest", () => {
    const { container } = render(
      <DataTable block={asDataTableBlock(paginatedBlock)} blockId="b1" index={0} />,
    );
    expect(bodyRowsText(container).map((r) => r[0])).toEqual([
      "Row 1",
      "Row 2",
      "Row 3",
      "Row 4",
      "Row 5",
    ]);
    expect(screen.getByLabelText("Previous page").getAttribute("aria-disabled")).toBe("true");

    fireEvent.click(screen.getByLabelText("Next page"));
    expect(bodyRowsText(container).map((r) => r[0])).toEqual(["Row 6", "Row 7"]);
    expect(screen.getByLabelText("Next page").getAttribute("aria-disabled")).toBe("true");

    fireEvent.click(screen.getByLabelText("1"));
    expect(bodyRowsText(container).map((r) => r[0])[0]).toBe("Row 1");
  });

  it("keeps a short last page as tall as a full one, so the pager stays put like Slack's", () => {
    const { container } = render(
      <DataTable block={asDataTableBlock(paginatedBlock)} blockId="b1" index={0} />,
    );
    expect(container.querySelector(".sbk-data-table__spacer")).toBeNull();
    fireEvent.click(screen.getByLabelText("Next page"));
    const spacer = container.querySelector<HTMLElement>(".sbk-data-table__spacer");
    // Two of five rows on page 2: three 48px rows' worth of space.
    expect(spacer?.style.height).toBe("144px");
  });

  it("resets to page 1 when a new sort is applied", () => {
    const { container } = render(
      <DataTable block={asDataTableBlock(paginatedBlock)} blockId="b1" index={0} />,
    );
    fireEvent.click(screen.getByLabelText("Next page"));
    sortBy("Name", "Descending");
    expect(bodyRowsText(container).map((r) => r[0])[0]).toBe("Row 7");
  });
});

// catalog/table/basic-data-table and paginated-data-table: Slack counts the rows it draws, header
// included, not the ones on other pages.
describe("<DataTable> for a screen reader", () => {
  const rows: Json[][] = [[rawText("ID"), rawText("Name")]];
  for (let i = 1; i <= 7; i++) rows.push([rawText(`${i}`), rawText(`Row ${i}`)]);
  const show = (extra: object = {}) =>
    render(
      <DataTable
        block={asDataTableBlock({ type: "data_table", caption: "Pipeline", rows, ...extra })}
        blockId="b1"
        index={0}
      />,
    );
  const attributes = (role: string, name: string) =>
    screen.getAllByRole(role).map((el) => el.getAttribute(name));

  it("is a group named after its caption", () => {
    show();
    const group = screen.getByRole("group", { name: "Compact view of Pipeline" });
    expect(group.contains(screen.getByRole("table"))).toBe(true);
    expect(group.contains(screen.getByRole("toolbar", { name: "Pagination" }))).toBe(true);
  });

  it("is no group without a caption to name it", () => {
    show({ caption: undefined });
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("counts and numbers the rows and columns of the page it shows", () => {
    show();
    const table = screen.getByRole("table");
    expect(table.getAttribute("aria-colcount")).toBe("2");
    expect(table.getAttribute("aria-rowcount")).toBe("6");
    expect(attributes("row", "aria-rowindex")).toEqual(["1", "2", "3", "4", "5", "6"]);
    expect(attributes("columnheader", "aria-colindex")).toEqual(["1", "2"]);
    expect(attributes("rowheader", "aria-colindex")).toEqual(["1", "1", "1", "1", "1"]);
    expect(attributes("cell", "aria-colindex")).toEqual(["2", "2", "2", "2", "2"]);
    fireEvent.click(screen.getByLabelText("Next page"));
    expect(table.getAttribute("aria-rowcount")).toBe("3");
    expect(attributes("row", "aria-rowindex")).toEqual(["1", "2", "3"]);
  });

  // catalog/table/basic-data-table@filter-empty.
  it("counts one row when a filter leaves none", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Search table" }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz" } });
    expect(screen.getByRole("table").getAttribute("aria-rowcount")).toBe("1");
  });

  it("takes the row header from row_header_column_index", () => {
    show({ row_header_column_index: 1 });
    expect(screen.getAllByRole("rowheader")[0]!.textContent).toBe("Row 1");
    expect(screen.getAllByRole("cell")[0]!.textContent).toBe("1");
  });

  it.each([-1, 2, 0.5, "1", null])("takes the first column for an index of %j", (index) => {
    show({ row_header_column_index: index });
    expect(screen.getAllByRole("rowheader")[0]!.textContent).toBe("1");
  });
});

describe("<DataTable> pager", () => {
  const rows: Json[][] = [[rawText("Name")]];
  for (let i = 1; i <= 12; i++) rows.push([rawText(`Row ${i}`)]);
  const button = (name: string) => screen.getByRole("button", { name });
  const tabStops = () =>
    within(screen.getByRole("toolbar", { name: "Pagination" }))
      .getAllByRole("button")
      .filter((b) => b.tabIndex === 0)
      .map((b) => b.getAttribute("aria-label"));
  const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
  const focusedLabel = () => document.activeElement?.getAttribute("aria-label");

  function show() {
    render(
      <DataTable
        block={asDataTableBlock({ type: "data_table", caption: "Pipeline", rows })}
        blockId="b1"
        index={0}
      />,
    );
  }

  // The Tab stops of catalog/table/paginated-data-table and @page-2, where Next page was pressed.
  it("is one Tab stop: the current page, then whichever control was used last", () => {
    show();
    expect(tabStops()).toEqual(["1"]);
    act(() => button("Next page").focus());
    fireEvent.click(button("Next page"));
    expect(tabStops()).toEqual(["Next page"]);
  });

  it("moves between its buttons with the arrow keys, Home and End", () => {
    show();
    act(() => button("1").focus());
    const seen = ["ArrowRight", "ArrowLeft", "ArrowLeft", "ArrowLeft", "Home", "End"].map((key) => {
      press(key);
      return focusedLabel();
    });
    expect(seen).toEqual(["2", "1", "Previous page", "Next page", "Previous page", "Next page"]);
    expect(tabStops()).toEqual(["Next page"]);
  });

  it("keeps the focus on an arrow that reaches the last page, and does nothing there", () => {
    show();
    act(() => button("Next page").focus());
    for (let i = 0; i < 3; i++) fireEvent.click(button("Next page"));
    expect(focusedLabel()).toBe("Next page");
    expect(button("Next page").getAttribute("aria-disabled")).toBe("true");
    expect(button("3").getAttribute("aria-current")).toBe("page");
    expect(button("Previous page").getAttribute("aria-disabled")).toBe("false");
  });

  it("goes back to the current page as its Tab stop when the last one used is out of the window", () => {
    const many = [[rawText("Name")]];
    for (let i = 1; i <= 40; i++) many.push([rawText(`Row ${i}`)]);
    render(
      <DataTable
        block={asDataTableBlock({ type: "data_table", caption: "Pipeline", rows: many })}
        blockId="b1"
        index={0}
      />,
    );
    act(() => button("5").focus());
    fireEvent.click(button("5"));
    act(() => button("7").focus());
    fireEvent.click(button("7"));
    sortBy("Name", "Ascending");
    expect(tabStops()).toEqual(["1"]);
  });
});

describe("<DataTable> cells", () => {
  it("renders raw_number cells by their text field", () => {
    render(<DataTable block={asDataTableBlock(numericBlock)} blockId="b1" index={0} />);
    expect(screen.getByText("10")).toBeTruthy();
  });

  it("draws a user mention in a rich text cell, resolved or not", () => {
    const mention = {
      type: "rich_text",
      elements: [
        { type: "rich_text_section", elements: [{ type: "user", user_id: "U0123456789" }] },
      ],
    };
    const block = {
      type: "data_table",
      rows: [[rawText("Owner")], [mention]],
    };
    const { container, unmount } = render(
      <DataTable block={asDataTableBlock(block)} blockId="b1" index={0} />,
    );
    expect(container.querySelector(".sbk-mention--unresolved")?.getAttribute("aria-label")).toBe(
      "@U0123456789",
    );
    unmount();
    render(
      <BlockKitProvider
        resolvers={{ user: (id) => (id === "U0123456789" ? "Ada Lovelace" : undefined) }}
      >
        <DataTable block={asDataTableBlock(block)} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    expect(screen.getByText("@Ada Lovelace")).toBeTruthy();
    cleanup();
    // A resolver that doesn't know the id: the user doesn't exist (extra/fidelity/data-table/mixed).
    const missing = render(
      <BlockKitProvider resolvers={{ user: () => undefined }}>
        <DataTable block={asDataTableBlock(block)} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    expect(
      missing.container.querySelector(".sbk-mention--missing")?.getAttribute("aria-label"),
    ).toBe("@U0123456789");
  });

  it("draws the emoji, @here, date and channel of a rich text cell", () => {
    const { container } = render(
      <BlockKitProvider timeZone="UTC">
        <DataTable block={asDataTableBlock(richCells)} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    expect(screen.getByRole("img", { name: "white check mark emoji" })).toBeTruthy();
    expect(bodyRowsText(container)).toEqual([
      [" Healthy", "@here due Jan 1, 2026"],
      ["First lineSecond line", "Private channel"],
    ]);
  });

  it("exposes toolbar buttons with accessible labels including the caption", () => {
    render(<DataTable block={asDataTableBlock(numericBlock)} blockId="b1" index={0} />);
    expect(screen.getByLabelText("Search table")).toBeTruthy();
    expect(screen.getByLabelText("View Data table")).toBeTruthy();
    expect(screen.getByLabelText("More actions")).toBeTruthy();
  });
});

describe("<DataTable> More actions", () => {
  it("lists Copy table and Download table, as Slack does", () => {
    render(<DataTable block={asDataTableBlock(numericBlock)} blockId="b1" index={0} />);
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual([
      "Copy table",
      "Download table",
    ]);
  });

  it("copies the whole table, header first and unsorted, as tab-separated text", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText } });
    render(<DataTable block={asDataTableBlock(numericBlock)} blockId="b1" index={0} />);
    sortBy("Amount", "Descending");
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Copy table" }));
    });
    expect(writeText).toHaveBeenCalledWith(
      "Name\tAmount\nAlpha\t10\nBravo\t2\nCharlie\t100\nDelta\t5",
    );
    expect(screen.queryByRole("menu")).toBeNull();
  });
});

describe("<DataTable> buttons in cells", () => {
  const button = (label: string, extra: object = {}): Json => ({
    type: "action_cell",
    element: {
      type: "button",
      action_id: `do_${label.toLowerCase()}`,
      text: { type: "plain_text", text: label },
      value: label,
      ...extra,
    },
    fallback: rawText(`${label} in Slack`),
  });
  const approvals = {
    type: "data_table",
    caption: "Approvals",
    rows: [
      [rawText("Request"), rawText("Action")],
      [rawText("New laptop"), button("Review")],
      [rawText("Travel"), button("Approve", { style: "primary" })],
    ],
  };
  const requests = (container: HTMLElement) => bodyRowsText(container).map((row) => row[0]);

  it("draws the button, and reports a click with the table's block_id", async () => {
    const onAction = vi.fn();
    render(
      <BlockKitProvider onAction={onAction}>
        <DataTable block={asDataTableBlock(approvals)} blockId="approvals" index={0} />
      </BlockKitProvider>,
    );
    const approve = screen.getByRole("button", { name: "Approve" });
    expect(approve.closest('[role="cell"]')).toBeTruthy();
    await act(async () => {
      fireEvent.click(approve);
    });
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(onAction.mock.calls[0]?.[0]).toMatchObject({
      type: "button",
      block_id: "approvals",
      action_id: "do_approve",
      value: "Approve",
    });
  });

  it("sorts, filters and copies a button by its label", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText } });
    const { container } = render(
      <DataTable block={asDataTableBlock(approvals)} blockId="b1" index={0} />,
    );
    sortBy("Action", "Ascending");
    expect(requests(container)).toEqual(["Travel", "New laptop"]);
    fireEvent.click(screen.getByRole("button", { name: "Search table" }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "revi" } });
    expect(requests(container)).toEqual(["New laptop"]);
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Copy table" }));
    });
    expect(writeText).toHaveBeenCalledWith("Request\tAction\nNew laptop\tReview\nTravel\tApprove");
  });

  it("shows the fallback of a cell whose element isn't a button", () => {
    const rows = [
      [rawText("Due")],
      [{ type: "action_cell", element: { type: "datepicker" }, fallback: rawNumber(12) }],
      [{ type: "action_cell" }],
    ];
    const { container } = render(
      <DataTable block={asDataTableBlock({ ...approvals, rows })} blockId="b1" index={0} />,
    );
    expect(bodyRowsText(container)).toEqual([["12"], [""]]);
  });

  it("shows a button's label as text in the header, which is a button itself", () => {
    const rows = [[button("Approve")], [rawText("Yes")]];
    render(<DataTable block={asDataTableBlock({ ...approvals, rows })} blockId="b1" index={0} />);
    const header = screen.getByRole("columnheader");
    expect(within(header).getAllByRole("button")).toHaveLength(1);
    expect(header.textContent).toBe("Approve");
  });
});

describe("<DataTable> text of rich cells", () => {
  const resolvers = {
    user: () => "Ada Lovelace",
    channel: () => "general",
    usergroup: () => "platform",
  };
  function renderRich(block: object) {
    return render(
      <BlockKitProvider timeZone="UTC" resolvers={resolvers}>
        <DataTable block={asDataTableBlock(block)} blockId="b1" index={0} />
      </BlockKitProvider>,
    ).container;
  }
  const filterBy = (value: string) => {
    fireEvent.click(screen.getByRole("button", { name: "Search table" }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value } });
  };

  it("copies emoji as shortcodes, names and dates as shown, and sections apart", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText } });
    renderRich({
      ...richCells,
      rows: [
        ...richCells.rows,
        [
          richCell([{ type: "user", user_id: "U0123456789" }]),
          richCell([{ type: "usergroup", usergroup_id: "S0123456789" }]),
        ],
      ],
    });
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Copy table" }));
    });
    expect(writeText).toHaveBeenCalledWith(
      [
        "Status\tNotes",
        ":white_check_mark: Healthy\t'@here due Jan 1, 2026",
        "First line Second line\t#general",
        "'@Ada Lovelace\t'@platform",
      ].join("\n"),
    );
  });

  // extra/fidelity/data-table/filter-mentions
  it("filters by a date, without highlighting it", () => {
    const container = renderRich(richCells);
    filterBy("jan 1");
    expect(bodyRowsText(container)).toEqual([[" Healthy", "@here due Jan 1, 2026"]]);
    expect(container.querySelector(".sbk-data-table__match")).toBeNull();
  });

  it("highlights the term in the text after a date that has it too", () => {
    const date = { type: "date", timestamp: 1767261600, format: "{date_short}" };
    const cell = richCell([date, { type: "text", text: " or later in Jan" }]);
    const container = renderRich({ type: "data_table", rows: [[rawText("Due")], [cell]] });
    filterBy("jan");
    const marked = container.querySelector(".sbk-data-table__match");
    expect(marked?.textContent).toBe("Jan");
    expect(marked?.previousSibling?.textContent).toBe(" or later in ");
  });

  it.each([
    ["channel's name", { type: "channel", channel_id: "C0123456789" }, "general"],
    ["private channel", { type: "channel", channel_id: "C0999999999" }, "private"],
    ["user's name", { type: "user", user_id: "U0123456789" }, "ada"],
  ] as [string, Json, string][])(
    "doesn't find a %s, only the text around it",
    (_, element, term) => {
      const cell = richCell([{ type: "text", text: "Ask in " }, element]);
      const container = someChannels({ type: "data_table", rows: [[rawText("Item")], [cell]] });
      filterBy(term);
      expect(screen.getByText("No results found.")).toBeTruthy();
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: "ask" } });
      expect(bodyRowsText(container)).toHaveLength(1);
      expect(container.querySelector(".sbk-data-table__match")?.textContent).toBe("Ask");
    },
  );

  it("highlights the term where it stands, after an emoji and in a second section", () => {
    const container = renderRich(richCells);
    const marks = () =>
      Array.from(container.querySelectorAll(".sbk-data-table__match"), (m) => m.textContent);
    filterBy("healthy");
    expect(marks()).toEqual(["Healthy"]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "second" } });
    expect(marks()).toEqual(["Second"]);
  });

  const single = (...elements: Json[]) => ({
    type: "data_table",
    rows: [[rawText("Item")], ...elements.map((element) => [richCell([element])])],
  });
  /** What each element shows, which is also what it counts as when a reader copies the table. */
  const SHOWN: [string, Json, string][] = [
    ["a link without text", { type: "link", url: "https://example.com" }, "https://example.com"],
    ["a private channel", { type: "channel", channel_id: "C0999999999" }, "Private channel"],
    ["an ID too short for a channel", { type: "channel", channel_id: "C012" }, "#C012"],
    ["a color", { type: "color", value: "#1264a3" }, "#1264a3"],
    [
      "a canvas user mention",
      { type: "canvas_user_mention", user_id: "U0123456789" },
      "@Ada Lovelace",
    ],
    ["a private canvas", { type: "canvas", file_id: "F0123456789" }, "Private canvas"],
    ["a deleted workflow", { type: "workflow_mention", workflow_id: "Wf012" }, "Deleted workflow"],
    [
      "a citation",
      { type: "citation", url: "https://example.com", text: "example.com", index: 1 },
      "1·example.com",
    ],
    ["an unknown element, which draws nothing", { type: "future", text: "hidden" }, ""],
  ];
  const someChannels = (block: object) =>
    render(
      <BlockKitProvider
        timeZone="UTC"
        resolvers={{
          ...resolvers,
          channel: (id) => (id === "C0123456789" ? "general" : undefined),
        }}
      >
        <DataTable block={asDataTableBlock(block)} blockId="b1" index={0} />
      </BlockKitProvider>,
    ).container;

  it.each(SHOWN)("copies %s as the text it shows", async (_, element, text) => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText } });
    const container = someChannels(single(element));
    expect(bodyRowsText(container)).toEqual([[text]]);
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name: "Copy table" }));
    });
    // A leading "@" gets a quote, so a spreadsheet can't read it as a formula.
    expect(writeText).toHaveBeenCalledWith(`Item\n${text.startsWith("@") ? "'" : ""}${text}`);
  });

  it.each([
    ["a link without text", { type: "link", url: "https://example.com" }, "example"],
    ["@here", { type: "broadcast", range: "here" }, "her"],
    ["a private canvas", { type: "canvas", file_id: "F0123456789" }, "canvas"],
  ] as [string, Json, string][])("highlights the term in %s", (_, element, term) => {
    const container = someChannels(single({ type: "text", text: "none" }, element));
    filterBy(term);
    expect(bodyRowsText(container)).toHaveLength(1);
    expect(container.querySelector(".sbk-data-table__match")?.textContent).toBe(term);
  });

  it("corrects a date a server drew for another moment", () => {
    // The server drew the page a year before the reader opens it, when the year could be left out.
    const table = (
      <DataTable
        block={asDataTableBlock(
          single({ type: "date", timestamp: 1767261600, format: "{date_short}" }),
        )}
        blockId="b1"
        index={0}
      />
    );
    const container = document.body.appendChild(document.createElement("div"));
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2025-12-24T12:00:00Z") });
    try {
      container.innerHTML = renderToString(table);
      expect(bodyRowsText(container)).toEqual([["Jan 1"]]);
      vi.setSystemTime(new Date("2026-12-24T12:00:00Z"));
      render(table, { container, hydrate: true });
      expect(bodyRowsText(container)).toEqual([["Jan 1, 2026"]]);
    } finally {
      vi.useRealTimers();
      container.remove();
    }
  });

  it("highlights an emoji found by its shortcode", () => {
    const container = someChannels(single({ type: "emoji", name: "tada" }));
    filterBy("tada");
    const match = container.querySelector<HTMLElement>(".sbk-data-table__match");
    expect(within(match!).getByRole("img", { name: "tada emoji" })).toBeTruthy();
  });

  it("counts an emoji as one character and a section break as one in a column's weight", () => {
    // Slack's own columns are 22fr and 21fr wide here: "First line", a break and "Second line", and
    // "@here due Jan 1, 2026". A shortcode would make the first 26 (extra/fidelity/data-table/rich-cells).
    const row = renderRich(richCells).querySelector<HTMLElement>(".sbk-data-table__row");
    expect(row?.style.gridTemplateColumns).toBe("minmax(120px, 22fr) minmax(120px, 21fr)");
  });
});

describe("<DataTable> expanding a cell", () => {
  // jsdom lays nothing out, so this stands in for the browser: a clamped cell whose text runs past
  // 12 characters wraps onto a second line the clamp hides.
  const height = (el: HTMLElement, clamped: number) =>
    el.classList.contains("sbk-data-table__truncate") && (el.textContent ?? "").length > 12
      ? clamped * 2
      : clamped;
  const scrollHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollHeight");
  const clientHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientHeight");
  function layOut() {
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
      configurable: true,
      get(this: HTMLElement) {
        return height(this, 22);
      },
    });
    Object.defineProperty(HTMLElement.prototype, "clientHeight", {
      configurable: true,
      get: () => 22,
    });
  }
  afterEach(() => {
    if (scrollHeight) Object.defineProperty(HTMLElement.prototype, "scrollHeight", scrollHeight);
    if (clientHeight) Object.defineProperty(HTMLElement.prototype, "clientHeight", clientHeight);
  });

  const block = {
    type: "data_table",
    rows: [
      [rawText("Name"), rawText("Account")],
      [rawText("Acme Expansion Deal"), rawText("Acme Inc.")],
    ],
  };

  it("offers Expand cell on a cell whose content is cut off, and not on one that fits", () => {
    layOut();
    render(
      <BlockKitProvider>
        <DataTable block={asDataTableBlock(block)} blockId="t" index={0} />
      </BlockKitProvider>,
    );
    const buttons = screen.getAllByRole("button", { name: "Expand cell" });
    expect(buttons).toHaveLength(1);
    expect(buttons[0]!.closest('[role="rowheader"]')?.textContent).toContain("Acme Expansion Deal");
  });

  it("shows the whole content in a dialog over the cell, focused, until Escape", () => {
    layOut();
    render(
      <BlockKitProvider>
        <DataTable block={asDataTableBlock(block)} blockId="t" index={0} />
      </BlockKitProvider>,
    );
    const expand = screen.getByRole("button", { name: "Expand cell" });
    expect(expand.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(expand);
    const dialog = screen.getByRole("dialog", { name: "Cell content" });
    expect(dialog.textContent).toBe("Acme Expansion Deal");
    expect(document.activeElement).toBe(dialog);
    // Slack takes the button away while the content is open.
    expect(screen.queryByRole("button", { name: "Expand cell" })).toBeNull();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Cell content" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Expand cell" }));
  });

  it("closes the dialog on a press outside it", () => {
    layOut();
    render(
      <BlockKitProvider>
        <DataTable block={asDataTableBlock(block)} blockId="t" index={0} />
      </BlockKitProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Expand cell" }));
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("dialog", { name: "Cell content" })).toBeNull();
  });

  describe("with a link", () => {
    const address = "https://example.com/release-notes";
    const cell: Json = {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_section",
          elements: [{ type: "link", url: address, text: "The release notes" }],
        },
      ],
    };
    const linked = { type: "data_table", rows: [[rawText("Notes")], [cell]] };
    const card = () => document.querySelector(".sbk-link-card__url")?.textContent;
    const dialog = () => screen.queryByRole("dialog", { name: "Cell content" });
    const restOnLink = () => {
      const links = screen.getAllByRole("link", { name: "The release notes" });
      fireEvent.mouseEnter(links.at(-1)!);
      act(() => void vi.advanceTimersByTime(1000));
    };
    beforeEach(() => {
      layOut();
      vi.useFakeTimers();
      render(<DataTable block={asDataTableBlock(linked)} blockId="t" index={0} />);
    });
    afterEach(() => void vi.useRealTimers());

    // extra/fidelity/data-table/styled-links@hover-link-1
    it("shows the card with the address when the pointer rests on the link in the cell", () => {
      restOnLink();
      expect(card()).toBe(address);
    });

    it("copies the address from the card over the expanded cell, which stays open", () => {
      const writeText = vi.fn(() => Promise.resolve());
      Object.assign(navigator, { clipboard: { writeText } });
      fireEvent.click(screen.getByRole("button", { name: "Expand cell" }));
      restOnLink();
      fireEvent.mouseDown(screen.getByRole("button", { name: "Copy link" }));
      expect(dialog()).not.toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Copy link" }));
      expect(writeText).toHaveBeenCalledWith(address);
      fireEvent.mouseDown(document.body);
      expect(dialog()).toBeNull();
    });

    it("closes the card on Escape, and the expanded cell on the next", () => {
      fireEvent.click(screen.getByRole("button", { name: "Expand cell" }));
      restOnLink();
      fireEvent.keyDown(dialog()!, { key: "Escape" });
      expect(card()).toBeUndefined();
      expect(dialog()).not.toBeNull();
      fireEvent.keyDown(dialog()!, { key: "Escape" });
      expect(dialog()).toBeNull();
    });
  });
});

describe("<DataTable> filtering", () => {
  const richText = (text: string): Json => ({
    type: "rich_text",
    elements: [{ type: "rich_text_section", elements: [{ type: "text", text }] }],
  });
  const block = {
    type: "data_table",
    caption: "Deals",
    rows: [
      [rawText("Name"), rawText("Account"), rawText("Stage")],
      [rawText("Acme Expansion Deal"), rawText("Acme Inc."), richText("Negotiation")],
      [rawText("Weather Forecast"), rawText("Nimbus Corp."), richText("Waiting on review")],
      [rawText("Retail Partner Portal"), rawText("ShopCo Ltd."), richText("Closed Won")],
    ],
  };
  function renderTable() {
    return render(
      <BlockKitProvider>
        <DataTable block={asDataTableBlock(block)} blockId="t" index={0} />
      </BlockKitProvider>,
    );
  }
  const openFilter = () => {
    fireEvent.click(screen.getByRole("button", { name: "Search table" }));
    return screen.getByRole("searchbox", { name: "Filter table…" });
  };

  it("turns Search into a focused filter box, as Slack does", () => {
    renderTable();
    const box = openFilter();
    expect(document.activeElement).toBe(box);
    expect(box.getAttribute("placeholder")).toBe("Filter table…");
    expect(screen.queryByRole("button", { name: "Search table" })).toBeNull();
  });

  it("keeps the rows with a cell that contains the term, ignoring case, rich text included", () => {
    const { container } = renderTable();
    fireEvent.change(openFilter(), { target: { value: "corp" } });
    expect(bodyRowsText(container).map((row) => row[0])).toEqual(["Weather Forecast"]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "WON" } });
    expect(bodyRowsText(container).map((row) => row[0])).toEqual(["Retail Partner Portal"]);
  });

  it("says no results were found and offers Clear filter, which brings the rows back", () => {
    const { container } = renderTable();
    fireEvent.change(openFilter(), { target: { value: "zzz" } });
    expect(bodyRowsText(container)).toEqual([]);
    expect(screen.getByText("No results found.")).toBeTruthy();
    // Slack drops the column headers along with the rows.
    expect(screen.queryByRole("columnheader")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Clear filter" }));
    expect(bodyRowsText(container)).toHaveLength(3);
    expect(document.activeElement).toBe(screen.getByRole("searchbox", { name: "Filter table…" }));
  });

  it("clears the term with the box's Clear button and keeps the box focused", () => {
    const { container } = renderTable();
    fireEvent.change(openFilter(), { target: { value: "corp" } });
    fireEvent.click(screen.getByRole("button", { name: "Clear text" }));
    expect(bodyRowsText(container)).toHaveLength(3);
    expect(document.activeElement).toBe(screen.getByRole("searchbox", { name: "Filter table…" }));
  });

  it("clears and closes on Escape, back to the Search button", () => {
    const { container } = renderTable();
    const box = openFilter();
    fireEvent.change(box, { target: { value: "corp" } });
    fireEvent.keyDown(box, { key: "Escape" });
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(bodyRowsText(container)).toHaveLength(3);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Search table" }));
  });

  it("closes an empty box when focus leaves it, and keeps one with a term", () => {
    renderTable();
    const box = openFilter();
    fireEvent.change(box, { target: { value: "corp" } });
    fireEvent.blur(box);
    expect(screen.getByRole("searchbox")).toBeTruthy();
    fireEvent.change(box, { target: { value: "" } });
    fireEvent.blur(box);
    expect(screen.queryByRole("searchbox")).toBeNull();
  });
});

describe("<DataTable> filter highlight", () => {
  it("marks the term's first occurrence in each matching cell, across a rich text style change", () => {
    const { container } = render(
      <BlockKitProvider>
        <DataTable
          block={asDataTableBlock({
            type: "data_table",
            rows: [
              [rawText("Account"), rawText("Stage")],
              [
                rawText("Nimbus Corp. corp"),
                {
                  type: "rich_text",
                  elements: [
                    {
                      type: "rich_text_section",
                      elements: [
                        { type: "text", text: "Waiting on " },
                        { type: "text", text: "review", style: { italic: true } },
                      ],
                    },
                  ],
                },
              ],
            ],
          })}
          blockId="t"
          index={0}
        />
      </BlockKitProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Search table" }));
    const box = screen.getByRole("searchbox", { name: "Filter table…" });
    fireEvent.change(box, { target: { value: "corp" } });
    const marks = () =>
      Array.from(container.querySelectorAll(".sbk-data-table__match"), (m) => m.textContent);
    expect(marks()).toEqual(["Corp"]);
    fireEvent.change(box, { target: { value: "on rev" } });
    expect(marks()).toEqual(["on ", "rev"]);
  });

  it("renders a table whose header or rows aren't arrays", () => {
    const block = asDataTableBlock({
      type: "data_table",
      caption: "Data table",
      rows: [{ text: "not a row" }, [rawText("a")], "not a row either", [rawText("b")]],
    });
    const { container } = render(
      <BlockKitProvider>
        <DataTable block={block} blockId="b1" index={0} />
      </BlockKitProvider>,
    );
    expect(bodyRowsText(container)).toEqual([["a"], [], ["b"]]);
  });
});

describe("<DataTable> row hover", () => {
  // Slack's dark theme keeps a hovered row on the message's own background: its computed style is
  // the same as at rest (fixtures catalog/table/basic-data-table@hover-cell-1+dark and
  // extra/fidelity/data-table/mixed@hover-mention-1+dark).
  it("leaves a hovered row's background alone in the dark theme", () => {
    expect(
      cssRule(
        "blocks/DataTable.css",
        '[data-theme="dark"] .sbk-data-table__row:hover .sbk-data-table__cell',
      ),
    ).toContain("background-color: var(--sbk-bg)");
  });
});

describe("<DataTable> column widths", () => {
  /** The columns template Slack gives the header row and every body row alike. */
  function columnTemplates(rows: Json[][]): string[] {
    const { container } = render(
      <DataTable block={asDataTableBlock({ type: "data_table", rows })} blockId="b1" index={0} />,
    );
    return Array.from(container.querySelectorAll<HTMLElement>('[role="row"]')).map(
      (row) => row.style.gridTemplateColumns,
    );
  }

  it("weights each column by its longest cell, as Slack's Builder does", () => {
    const templates = columnTemplates([
      [rawText("Name"), rawText("Account")],
      [rawText("Sustainable Materials Sourcing"), rawText("Acme Inc.")],
      [rawText("Retail Portal"), rawText("LogiFlow Inc.")],
    ]);
    expect(new Set(templates)).toEqual(new Set(["minmax(120px, 30fr) minmax(120px, 13fr)"]));
    expect(templates).toHaveLength(3);
  });

  it("gives a column of short cells a weight of 8", () => {
    expect(
      columnTemplates([
        [rawText("Id"), rawText("Qty")],
        [rawText("1"), rawNumber(2)],
      ])[0],
    ).toBe("minmax(120px, 8fr) minmax(120px, 8fr)");
  });

  it("keeps the longest cell's weight next to emoji of many code points", () => {
    // Each family is 11 characters in JavaScript and one to a reader, so the emoji cell shows 3.
    const families = rawText("\u{1f468}\u200d\u{1f469}\u200d\u{1f467}\u200d\u{1f466}".repeat(3));
    const longest = rawText("Twenty characters \u2713.");
    const header = [rawText("Text")];
    expect(columnTemplates([header, [longest], [families]])[0]).toBe("minmax(120px, 20fr)");
    expect(columnTemplates([header, [families], [longest]])[0]).toBe("minmax(120px, 20fr)");
    // One character short of the most a column weighs, and past it.
    const almost = rawText("\u2713".repeat(39));
    const past = rawText("\u2713".repeat(85));
    expect(columnTemplates([header, [almost], [past], [families]])[0]).toBe("minmax(120px, 40fr)");
  });

  it("caps a column's weight at 40, however long its text runs", () => {
    expect(columnTemplates([[rawText("Note")], [rawText("x".repeat(319))]])[0]).toBe(
      "minmax(120px, 40fr)",
    );
  });

  // extra/fidelity/data-table/typed-emoji-selector
  it("counts an emoji followed by U+FE0F as one character", () => {
    const text = "Rich \u00a9 \u2764 \u26a0 then \u00a9\ufe0f \u2764\ufe0f \u26a0\ufe0f \u2705";
    expect(columnTemplates([[rawText("Text")], [rawText(text)]])[0]).toBe("minmax(120px, 23fr)");
  });

  // extra/fidelity/data-table/emoji-column-widths, but for the accent, which is inferred
  it.each([
    ["a joined emoji", "\u{1f469}\u200d\u{1f4bb}"],
    ["a flag", "\u{1f1f3}\u{1f1f1}"],
    ["a skin tone", "\u{1f44d}\u{1f3fd}"],
    ["an accent typed as its own character", "e\u0301"],
  ])("counts %s as one character", (_, character) => {
    const text = `Ten chars ${character}`;
    expect(columnTemplates([[rawText("Text")], [rawText(text)]])[0]).toBe("minmax(120px, 11fr)");
  });

  it("counts a cell once, however often the table draws, and only up to 40 characters", () => {
    const segment = Intl.Segmenter.prototype.segment;
    let texts = 0;
    let characters = 0;
    const spy = vi.spyOn(Intl.Segmenter.prototype, "segment").mockImplementation(function (
      this: Intl.Segmenter,
      text,
    ) {
      texts += 1;
      const segments = segment.call(this, text);
      const counted = function* () {
        for (const character of segments) {
          characters += 1;
          yield character;
        }
      };
      return { [Symbol.iterator]: counted } as unknown as Intl.Segments;
    });
    try {
      const rows = [[rawText("Text")], [rawText("\u2705".repeat(500))], [rawText("\u2705 a")]];
      const { container } = render(
        <DataTable block={asDataTableBlock({ type: "data_table", rows })} blockId="b1" index={0} />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Search table" }));
      fireEvent.change(screen.getByRole("searchbox"), { target: { value: "a" } });
      expect(container.querySelector<HTMLElement>('[role="row"]')?.style.gridTemplateColumns).toBe(
        "minmax(120px, 40fr)",
      );
      expect(texts).toBeLessThanOrEqual(2);
      expect(characters).toBeLessThanOrEqual(43);
    } finally {
      spy.mockRestore();
    }
  });

  // extra/fidelity/data-table/typed-emoji
  it("counts a header that is longer than its cells", () => {
    const rows = [[rawText("Service \u{1f680}")], [rawText("Billing")]];
    expect(columnTemplates(rows)[0]).toBe("minmax(120px, 9fr)");
  });

  it("counts a rich text cell by the text it shows, not its markup", () => {
    const rich: Json = {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_section",
          elements: [
            { type: "text", text: "bold", style: { bold: true } },
            { type: "text", text: " and " },
            { type: "link", url: "https://example.com", text: "a link" },
          ],
        },
      ],
    };
    expect(columnTemplates([[rawText("Notes")], [rich]])[0]).toBe("minmax(120px, 15fr)");
  });

  it.each([
    ["a header", 0],
    ["a cell", 1],
  ])("counts an emoji element in %s as one character", (_, richRow) => {
    const rich: Json = {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_section",
          elements: [
            { type: "emoji", name: "tada" },
            { type: "text", text: " Launched it " },
            { type: "emoji", name: "tada" },
          ],
        },
      ],
    };
    const rows = [[rawText("Text")], [rawText("Text")]];
    rows[richRow] = [rich];
    expect(columnTemplates(rows)[0]).toBe("minmax(120px, 15fr)");
  });

  // extra/fidelity/data-table/action-cells-emoji-label
  it("counts a shortcode in a button's label by its characters", () => {
    const button: Json = {
      type: "action_cell",
      element: {
        type: "button",
        action_id: "approve",
        text: { type: "plain_text", text: ":tada: Approve the request", emoji: true },
      },
      fallback: rawText("Approve this one"),
    };
    expect(columnTemplates([[rawText("Action")], [button]])[0]).toBe("minmax(120px, 26fr)");
  });

  it("keeps the weights while a filter hides the rows that set them", () => {
    const rows = [
      [rawText("Name")],
      [rawText("A very long project name here")],
      [rawText("Short")],
    ];
    const { container } = render(
      <DataTable block={asDataTableBlock({ type: "data_table", rows })} blockId="b1" index={0} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Search table" }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "short" } });
    const row = container.querySelector<HTMLElement>(".sbk-data-table__row");
    expect(row?.style.gridTemplateColumns).toBe("minmax(120px, 29fr)");
  });
});

// extra/fidelity/data-table/styled-links
describe("<DataTable> links with a style", () => {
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
    render(
      <DataTable
        block={asDataTableBlock({ type: "data_table", caption: "Links", rows })}
        blockId="b1"
        index={0}
      />,
    );
    const drawn = screen.getByRole("link", { name: "The notes" });
    expect(drawn.getAttribute("href")).toBe("https://example.com/docs");
    expect(drawn.closest(tag)).not.toBeNull();
  });
});
