import { type ReactNode, useId, useRef, useState } from "react";
import { ArrowDownIcon, ArrowUpIcon, MenuCheckIcon, SortCaretIcon } from "../data/icons";
import { Popover } from "../elements/Popover";
import { useMenuNavigation } from "../elements/useMenuNavigation";

export type SortDirection = "asc" | "desc";

const DIRECTIONS = [
  { direction: "asc", label: "Ascending", icon: <ArrowUpIcon /> },
  { direction: "desc", label: "Descending", icon: <ArrowDownIcon /> },
] as const;

/**
 * A sortable column header. As in Slack, pressing it opens a small "Sort" menu rather than sorting
 * straight away: Ascending and Descending, with the current one checked, and Clear Sort once this
 * column is the sorted one. The menu takes the focus as it opens and keeps it on Tab; picking an
 * item, or Escape, gives it back to the header. A sorted column shows its direction as an arrow after the label; the caret only
 * appears on hover or focus.
 */
export function DataTableColumnHeader({
  columnIndex,
  label,
  sorted,
  onSort,
}: {
  /** The column's place in the table, from 0. */
  columnIndex: number;
  label: ReactNode;
  /** This column's direction, or null when the table is unsorted or sorted by another column. */
  sorted: SortDirection | null;
  onSort: (direction: SortDirection | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const idPrefix = useId();
  const choices: (SortDirection | null)[] = sorted ? ["asc", "desc", null] : ["asc", "desc"];

  function close() {
    setOpen(false);
    triggerRef.current?.focus();
  }

  function choose(direction: SortDirection | null) {
    close();
    onSort(direction);
  }

  const nav = useMenuNavigation({
    open,
    count: choices.length,
    onChoose: (i) => choose(choices[i] ?? null),
    onClose: close,
    onOpen: () => setOpen(true),
    listRef,
  });

  return (
    <div
      role="columnheader"
      aria-colindex={columnIndex + 1}
      aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none"}
      className="sbk-data-table__col-header"
      onKeyDown={nav.onKeyDown}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <span className="sbk-data-table__col-label">{label}</span>
        {sorted === "asc" && <ArrowUpIcon />}
        {sorted === "desc" && <ArrowDownIcon />}
        <span className="sbk-data-table__sort-caret">
          <SortCaretIcon />
        </span>
      </button>
      {open ? (
        <Popover
          anchorRef={triggerRef}
          gap={0}
          onDismiss={() => setOpen(false)}
          // Slack's menu takes the focus as it opens (catalog/table/basic-data-table@poke-column-1),
          // with no item highlighted after a click; the arrow keys then move through it.
          onPlaced={() => listRef.current?.focus()}
        >
          <div
            className="sbk-data-table__sort-menu"
            role="menu"
            ref={listRef}
            tabIndex={-1}
            aria-labelledby={`${idPrefix}-heading`}
            aria-activedescendant={nav.active >= 0 ? `${idPrefix}-${nav.active}` : undefined}
          >
            <div
              id={`${idPrefix}-heading`}
              className="sbk-data-table__sort-heading"
              role="presentation"
            >
              Sort
            </div>
            {DIRECTIONS.map(({ direction, label: itemLabel, icon }, i) => (
              <div
                key={direction}
                id={`${idPrefix}-${i}`}
                role="menuitemradio"
                aria-checked={sorted === direction}
                className="sbk-data-table__sort-item"
                onClick={() => choose(direction)}
                {...nav.itemProps(i)}
              >
                {sorted === direction ? (
                  <span className="sbk-data-table__sort-check">
                    <MenuCheckIcon />
                  </span>
                ) : null}
                <span className="sbk-data-table__sort-icon">{icon}</span>
                <span className="sbk-data-table__sort-label">{itemLabel}</span>
              </div>
            ))}
            {sorted ? (
              <>
                <div className="sbk-data-table__sort-separator" role="separator" />
                <div
                  id={`${idPrefix}-2`}
                  role="menuitem"
                  className="sbk-data-table__sort-item sbk-data-table__sort-item--danger"
                  onClick={() => choose(null)}
                  {...nav.itemProps(2)}
                >
                  <span className="sbk-data-table__sort-label">Clear Sort</span>
                </div>
              </>
            ) : null}
          </div>
        </Popover>
      ) : null}
    </div>
  );
}
