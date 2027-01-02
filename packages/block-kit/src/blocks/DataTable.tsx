import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { useBlockKitConfig } from "../context";
import {
  DataTableCell,
  dataTableCellText,
  dataTableSortValue,
  ONE_CHARACTER,
} from "../data/dataTableCells";
import { copyText, downloadText, MenuAction, toCsv, toTsv } from "../data/HoverActions";
import { ExpandIcon, KebabIcon, PageCaretIcon, SearchIcon, SearchSmallIcon } from "../data/icons";
import { CopyIcon, DownloadIcon } from "../icons";
import { asString, own } from "../payloadValues";
import type { BlockProps, Json } from "../types";
import { DataTableBodyCell } from "./DataTableBodyCell";
import { DataTableColumnHeader, type SortDirection } from "./DataTableColumnHeader";
import { cellMatch, rowMatches } from "./dataTableFilter";
import { FontIcon } from "../elements/FontIcon";
import { isShortcut } from "../elements/isShortcut";
import { sidewaysKey } from "../elements/sidewaysKey";
import { inlineStyle } from "../inlineStyle";

interface DataTableBlock extends Json {
  type: "data_table";
  caption?: string;
  rows: Json[][];
  page_size?: number;
}

/** Slack's default for `page_size`, and the most rows it allows on a page. */
const PAGE_SIZE = 5;
const MAX_PAGE_SIZE = 100;

/** The rows on a page: the payload's `page_size`, or 5 for one Slack would refuse. */
function readPageSize(value: unknown): number {
  const size = Number.isInteger(value) ? (value as number) : 0;
  return size >= 1 && size <= MAX_PAGE_SIZE ? size : PAGE_SIZE;
}

/** How many page buttons Slack's pager shows at once. */
const PAGE_BUTTONS = 5;

/**
 * The pages Slack's pager has buttons for: five, with the current one centred once it can be and
 * the window clamped at both ends (measured in Block Kit Builder on an 8-page table: page 4 shows
 * 2 to 6, page 8 shows 4 to 8).
 */
function pageWindow(current: number, total: number): number[] {
  const count = Math.min(PAGE_BUTTONS, total);
  const start = Math.max(0, Math.min(current - Math.floor(PAGE_BUTTONS / 2), total - count));
  return Array.from({ length: count }, (_, i) => start + i);
}

/** The keys that move the focus along the pager, to the button at the index they give, from left to
 * right (see `sidewaysKey`). */
const PAGER_KEYS: Record<string, (from: number, count: number) => number> = {
  ArrowLeft: (from, count) => (from - 1 + count) % count,
  ArrowRight: (from, count) => (from + 1) % count,
  Home: () => 0,
  End: (_, count) => count - 1,
};

function onPagerKeyDown(e: KeyboardEvent<HTMLElement>) {
  if (isShortcut(e)) return;
  const move = own(PAGER_KEYS, sidewaysKey(e));
  if (!move) return;
  // The frame scrolls sideways with the same keys.
  e.preventDefault();
  const buttons = [...e.currentTarget.querySelectorAll("button")];
  const from = buttons.indexOf(document.activeElement as HTMLButtonElement);
  buttons[move(from, buttons.length)]?.focus();
}

/** Height of a body row, which Slack uses to pad a short last page up to a full one. */
const ROW_HEIGHT = 48;
/** The least a column narrows to; past that the frame scrolls sideways. */
const MIN_COLUMN_WIDTH = 120;
/**
 * Slack divides a table's width between its columns by weight: the longest text in the column,
 * counting every row, clamped to this range (a column of short cells weighs 8, one
 * of paragraphs 40). Measured in Block Kit Builder: columns of 30, 13 and 19 characters get
 * `minmax(120px, 30fr) minmax(120px, 13fr) minmax(120px, 19fr)`. The header row counts too: a header
 * of 9 characters above cells of 7 gives 9fr (extra/fidelity/data-table/typed-emoji).
 */
const MIN_COLUMN_WEIGHT = 8;
const MAX_COLUMN_WEIGHT = 40;

let segmenter: Intl.Segmenter | undefined;

/**
 * How many characters a reader sees, up to the most a column's weight can be. Slack counts an emoji
 * as one, however many code points it has: a joined emoji, a flag, a skin tone and ⚠️
 * (extra/fidelity/data-table/emoji-column-widths). A browser without `Intl.Segmenter` counts code
 * points.
 */
function visibleLength(text: string): number {
  // Splitting is slow for a large table, and Latin-1 text never needs it.
  if (!/[\u0100-\uffff]/.test(text)) return Math.min(text.length, MAX_COLUMN_WEIGHT);
  if ("Segmenter" in Intl) segmenter ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
  let length = 0;
  for (const _ of segmenter?.segment(text) ?? text) {
    length += 1;
    if (length === MAX_COLUMN_WEIGHT) break;
  }
  return length;
}

/** Height of the column header row, which an empty filter result takes the place of. */
const HEADER_HEIGHT = 36;

/**
 * The `data_table` block: a caption, a sortable/paginated grid of cells (first row is the
 * header), and a small toolbar. Each column header opens a Sort menu (ascending, descending, or back to insertion order),
 * a cell cut off at its edge can be expanded to show its whole content, and Search filters the
 * rows to those with a cell that contains a term;
 * pagination kicks in above `page_size` data rows, matching Slack's Builder.
 */
export function DataTable({ block, blockId }: BlockProps<DataTableBlock>) {
  const config = useBlockKitConfig();
  // Payloads are untyped JSON: a row that isn't an array renders as an empty one, keeping its place.
  const rows = useMemo(
    () =>
      (Array.isArray(block.rows) ? block.rows : []).map((row) => (Array.isArray(row) ? row : [])),
    [block.rows],
  );
  const [header, ...body] = rows;
  const caption = asString(block.caption);
  const pageSize = readPageSize(block.page_size);
  const columnCount = header?.length ?? 0;
  // An index that names no column of the table leaves Slack's default, the first one.
  const rowHeaderColumn = Math.max(
    0,
    [...(header ?? []).keys()].indexOf(block.row_header_column_index as number),
  );

  const [sort, setSort] = useState<{ column: number; direction: SortDirection } | null>(null);
  const [page, setPage] = useState(0);
  // The pager's control that had the focus last: the toolbar's one Tab stop, as in Slack.
  const [pagerFocus, setPagerFocus] = useState<"previous" | "next" | number>();
  // Slack's Search button turns into a filter box: rows stay while a cell of theirs contains the
  // term, ignoring case.
  const [filtering, setFiltering] = useState(false);
  const [term, setTerm] = useState("");
  const filterRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLButtonElement>(null);
  const backToSearch = useRef(false);
  const emptyId = useId();

  // Slack's columns share the width by weight but never shrink below 120px; past that the frame
  // scrolls. The weights come from every row, so filtering or paging doesn't resize the columns, and
  // counting a large table again on every key typed in the filter would be slow.
  const gridStyle = useMemo(
    () => ({
      gridTemplateColumns: Array.from({ length: columnCount }, (_, column) => {
        let weight = MIN_COLUMN_WEIGHT;
        for (const row of rows) {
          const text = dataTableCellText(row[column], config, ONE_CHARACTER);
          // A reader never sees more characters than `length`, so only a longer text can add weight,
          // and none can once the column has the most.
          if (weight < MAX_COLUMN_WEIGHT && text.length > weight) {
            weight = Math.max(weight, visibleLength(text));
          }
        }
        return `minmax(${MIN_COLUMN_WIDTH}px, ${weight}fr)`;
      }).join(" "),
    }),
    [rows, columnCount, config],
  );

  const filteredBody = useMemo(
    () => (term ? body.filter((row) => Array.isArray(row) && rowMatches(row, term, config)) : body),
    [body, term, config],
  );

  const sortedBody = useMemo(() => {
    if (!sort) return filteredBody;
    const { column, direction } = sort;
    const withIndex = filteredBody.map((row, i) => ({ row, i }));
    withIndex.sort((a, b) => {
      const va = dataTableSortValue(a.row[column], config);
      const vb = dataTableSortValue(b.row[column], config);
      let cmp: number;
      if (typeof va === "number" && typeof vb === "number") cmp = va - vb;
      else cmp = String(va).localeCompare(String(vb));
      if (cmp === 0) cmp = a.i - b.i;
      return direction === "asc" ? cmp : -cmp;
    });
    return withIndex.map((entry) => entry.row);
  }, [filteredBody, sort, config]);

  const totalPages = Math.max(1, Math.ceil(sortedBody.length / pageSize));
  const currentPage = Math.min(page, totalPages - 1);
  const visibleRows =
    sortedBody.length > pageSize
      ? sortedBody.slice(currentPage * pageSize, currentPage * pageSize + pageSize)
      : sortedBody;

  const pages = pageWindow(currentPage, totalPages);
  const pagerStop =
    typeof pagerFocus === "string" || pages.includes(pagerFocus ?? -1) ? pagerFocus : currentPage;
  const pagerItem = (item: "previous" | "next" | number) => ({
    type: "button" as const,
    tabIndex: item === pagerStop ? 0 : -1,
    onFocus: () => setPagerFocus(item),
  });

  const sortColumn = (column: number, direction: SortDirection | null) => {
    setPage(0);
    setSort(direction ? { column, direction } : null);
  };

  const filter = (value: string) => {
    setPage(0);
    setTerm(value);
  };
  const closeFilter = (focusSearch: boolean) => {
    filter("");
    setFiltering(false);
    backToSearch.current = focusSearch;
  };
  useEffect(() => {
    if (filtering) filterRef.current?.focus();
    else if (backToSearch.current) {
      backToSearch.current = false;
      searchRef.current?.focus();
    }
  }, [filtering]);

  // A filtered table keeps the height of its first page, as Slack's does: the frame's grey shows
  // below the rows that are left, and the empty state fills the whole of it.
  const pageRows = Math.min(pageSize, body.length);
  const noResults = term !== "" && sortedBody.length === 0;

  // Slack's "More actions" menu: the whole table, header first and in the payload's order, copied
  // tab-separated (it pastes into spreadsheets) or downloaded as CSV, as the table block's actions.
  const textRows = () =>
    rows.map((row) =>
      Array.isArray(row) ? row.map((cell) => dataTableCellText(cell, config)) : [],
    );
  const menuItems = [
    {
      label: "Copy table",
      icon: <CopyIcon width="16" height="16" />,
      onSelect: () => copyText(toTsv(textRows())),
    },
    {
      label: "Download table",
      icon: <DownloadIcon width="16" height="16" />,
      onSelect: () => downloadText("table.csv", toCsv(textRows())),
    },
  ];

  return (
    <div
      className="sbk-data-table"
      {...(caption && { role: "group", "aria-label": `Compact view of ${caption}` })}
    >
      <div className="sbk-data-table__header">
        {caption ? <span className="sbk-data-table__caption">{caption}</span> : null}
        {filtering ? (
          <div className="sbk-data-table__filter-wrap">
            <div className="sbk-data-table__filter">
              <FontIcon className="sbk-data-table__filter-icon" icon="search">
                <SearchSmallIcon />
              </FontIcon>
              <input
                ref={filterRef}
                className="sbk-data-table__filter-input"
                type="text"
                role="searchbox"
                aria-label="Filter table…"
                placeholder="Filter table…"
                value={term}
                onChange={(e) => filter(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Escape") return;
                  e.stopPropagation();
                  closeFilter(true);
                }}
                onBlur={(e) => {
                  const wrap = e.currentTarget.closest(".sbk-data-table__filter-wrap");
                  if (term === "" && !wrap?.contains(e.relatedTarget)) setFiltering(false);
                }}
              />
            </div>
            {term ? (
              <button
                type="button"
                className="sbk-data-table__filter-clear"
                aria-label="Clear text"
                onClick={() => {
                  filter("");
                  filterRef.current?.focus();
                }}
              >
                Clear
              </button>
            ) : null}
          </div>
        ) : null}
        <div className="sbk-data-table__toolbar">
          {filtering ? null : (
            <button
              ref={searchRef}
              type="button"
              className="sbk-data-table__icon-btn"
              aria-label="Search table"
              onClick={() => setFiltering(true)}
            >
              <SearchIcon />
            </button>
          )}
          <button
            type="button"
            className="sbk-data-table__icon-btn sbk-data-table__view-btn"
            aria-label={caption ? `View ${caption}` : "View table"}
          >
            <ExpandIcon />
          </button>
          <MenuAction
            action={{ label: "More actions", icon: <KebabIcon /> }}
            items={menuItems}
            side="below"
            buttonClassName="sbk-data-table__icon-btn"
            tooltip={false}
          />
        </div>
      </div>

      <div className="sbk-data-table__frame">
        <div
          className="sbk-data-table__rows"
          role="table"
          aria-label={caption}
          // Slack counts what it draws, the header and this page, and numbers the rows the same way.
          aria-rowcount={1 + visibleRows.length}
          aria-colcount={columnCount}
        >
          {noResults ? null : (
            <div
              className="sbk-data-table__grid-header"
              role="row"
              aria-rowindex={1}
              {...inlineStyle(gridStyle)}
            >
              {header?.map((cell, i) => (
                <DataTableColumnHeader
                  key={i}
                  columnIndex={i}
                  label={<DataTableCell cell={cell} />}
                  sorted={sort?.column === i ? sort.direction : null}
                  onSort={(direction) => sortColumn(i, direction)}
                />
              ))}
            </div>
          )}
          <div className="sbk-data-table__body" role="rowgroup">
            {noResults ? (
              <div
                className="sbk-data-table__empty"
                role="row"
                style={{
                  height: HEADER_HEIGHT + pageRows * ROW_HEIGHT,
                  minWidth: columnCount * MIN_COLUMN_WIDTH,
                }}
              >
                <div className="sbk-data-table__empty-state" role="cell">
                  <span id={emptyId}>No results found.</span>
                  <button
                    type="button"
                    className="sbk-data-table__clear-filter"
                    aria-describedby={emptyId}
                    onClick={() => {
                      filter("");
                      filterRef.current?.focus();
                    }}
                  >
                    Clear filter
                  </button>
                </div>
              </div>
            ) : null}
            {visibleRows.map((row, r) => (
              <div
                key={r}
                className="sbk-data-table__row"
                role="row"
                aria-rowindex={r + 2}
                // The row's place in the payload, which sorting and paging don't change: the testing
                // helpers find a button by it.
                data-row={rows.indexOf(row)}
                {...inlineStyle(gridStyle)}
              >
                {row.map((cell, i) => (
                  <DataTableBodyCell
                    key={i}
                    cell={cell}
                    blockId={blockId}
                    columnIndex={i}
                    rowHeader={i === rowHeaderColumn}
                    mark={cellMatch(cell, term, config)}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>

        {!noResults && visibleRows.length < pageRows ? (
          <div
            className="sbk-data-table__spacer"
            {...inlineStyle({ height: (pageRows - visibleRows.length) * ROW_HEIGHT })}
          />
        ) : null}
        {sortedBody.length > pageSize ? (
          <div
            className="sbk-data-table__pagination"
            role="toolbar"
            aria-orientation="horizontal"
            aria-label="Pagination"
            onKeyDown={onPagerKeyDown}
          >
            <button
              {...pagerItem("previous")}
              className="sbk-data-table__page-nav"
              aria-label="Previous page"
              aria-disabled={currentPage === 0}
              onClick={() => setPage(Math.max(0, currentPage - 1))}
            >
              <PageCaretIcon direction="left" />
            </button>
            {pages.map((i) => (
              <button
                key={i}
                {...pagerItem(i)}
                className={`sbk-data-table__page-btn${i === currentPage ? " sbk-data-table__page-btn--active" : ""}`}
                aria-label={String(i + 1)}
                // Slack marks the current page's button "page" and the others "false".
                aria-current={i === currentPage ? "page" : "false"}
                onClick={() => setPage(i)}
              >
                {i + 1}
              </button>
            ))}
            <button
              {...pagerItem("next")}
              className="sbk-data-table__page-nav"
              aria-label="Next page"
              aria-disabled={currentPage === totalPages - 1}
              onClick={() => setPage(Math.min(totalPages - 1, currentPage + 1))}
            >
              <PageCaretIcon direction="right" />
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
