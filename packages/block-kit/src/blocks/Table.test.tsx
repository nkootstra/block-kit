import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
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
