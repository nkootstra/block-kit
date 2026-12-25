import { type KeyboardEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useBlockKitConfig } from "../context";
import { CloseIcon } from "../icons";
import { TableGrid, type TableGridProps } from "./TableGrid";

export interface FullTableProps extends Pick<TableGridProps, "rows" | "cellStyle"> {
  /** Shown at the top; without one the dialog is called "Table". */
  title?: string;
  onClose: () => void;
}

/** What Tab stops at between the rows and the close button: the links and buttons in the cells. */
const CELL_STOPS = 'a[href], button, [tabindex="0"]';

/**
 * What a long table's "Open full table" and a chart's "View as table" open in Slack: a modal
 * (`c-sk-modal`) that fills the window but for 28px on each side, up to 1280px wide, with every row
 * as a `table` block draws it, without its hover actions, in a scroll container Tab reaches before
 * the close button. A chart's has the chart's title, a table's none. Escape, the close button and a
 * click on the dimmed overlay close it. The focus then goes back to what had it, so keyboard users
 * keep their place; for a chart Slack leaves it on the page.
 */
export function FullTable({ title, rows, cellStyle, onClose }: FullTableProps) {
  const { theme } = useBlockKitConfig();
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [above, setAbove] = useState(false);
  const [below, setBelow] = useState(false);
  const name = title === undefined ? { "aria-label": "Table" } : { "aria-labelledby": titleId };

  const measure = useCallback(() => {
    const el = contentRef.current;
    if (!el) return;
    setAbove(el.scrollTop > 0);
    // Less than a pixel is what a zoomed page leaves at the end.
    setBelow(el.scrollHeight - el.clientHeight - el.scrollTop >= 1);
    // No longer than the track, which starts and ends 4px in: WebKit draws none that doesn't fit.
    const thumb = Math.min(el.clientHeight ** 2 / (el.scrollHeight || 1), el.clientHeight - 8);
    el.style.setProperty("--sbk-chart-table-thumb", `${thumb}px`);
  }, []);
  useEffect(() => {
    measure();
    const el = contentRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // The table grows when an emoji's image loads.
    if (scrollRef.current) observer.observe(scrollRef.current);
    return () => observer.disconnect();
  }, [measure]);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    dialogRef.current?.focus();
    return () => {
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
    } else if (event.key === "Tab") {
      // As in Slack, Tab goes from the table to what its cells hold, the close button and back, and
      // stays in the modal (extra/fidelity/table/rows-14-rich@full-table).
      event.preventDefault();
      const inCells = scrollRef.current?.querySelectorAll<HTMLElement>(CELL_STOPS) ?? [];
      const order = [scrollRef.current, ...inCells, closeRef.current];
      const at = order.indexOf(document.activeElement as HTMLElement);
      const last = order.length - 1;
      const next = event.shiftKey ? (at <= 0 ? last : at - 1) : at === last ? 0 : at + 1;
      order[next]?.focus();
    }
  }

  if (typeof document === "undefined") return null;
  return createPortal(
    <div
      className="sbk-root sbk-chart-table-layer"
      data-theme={theme}
      role="presentation"
      onClick={onClose}
    >
      {/* A modal dialog handles its own keys: Escape closes it and Tab stays inside it. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <div
        ref={dialogRef}
        className="sbk-chart-table"
        role="dialog"
        aria-modal="true"
        {...name}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        // Stop the overlay's onClick (close) from firing for clicks inside the dialog.
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sbk-chart-table__header">
          {title === undefined ? null : (
            <h1 id={titleId} className="sbk-chart-table__title">
              {title}
            </h1>
          )}
          <button
            ref={closeRef}
            type="button"
            className="sbk-chart-table__close"
            aria-label="Close"
            onClick={onClose}
          >
            <CloseIcon width="20" height="20" />
          </button>
        </div>
        <div ref={contentRef} className="sbk-chart-table__content" onScroll={measure}>
          {/* Slack's table scrolls in a container the keyboard can reach, so a wide or long table
              can be scrolled without a pointer; it keeps the browser's own focus outline. */}
          <div
            ref={scrollRef}
            className="sbk-chart-table__scroll"
            role="region"
            {...name}
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrollable region
            tabIndex={0}
          >
            <TableGrid
              className="sbk-table__table sbk-chart-table__table"
              rows={rows}
              cellStyle={cellStyle}
            />
          </div>
          {/* Slack's `c-sk-modal_content--indicateBottom`: a line where more rows are out of view. */}
          <div
            className="sbk-chart-table__edges"
            data-above={above || undefined}
            data-below={below || undefined}
          />
        </div>
      </div>
    </div>,
    document.body,
  );
}
