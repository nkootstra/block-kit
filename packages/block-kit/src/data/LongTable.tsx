import { type FocusEvent, type MouseEvent, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useBlockKitConfig } from "../context";
import { FullTable } from "./FullTable";
import { TableActions, tableRows } from "./HoverActions";
import { ExpandDiagonalIcon } from "./icons";
import { TableGrid, type TableGridProps } from "./TableGrid";

/** The most rows Slack draws outside a modal, header included, whatever their height. */
const MAX_ROWS = 10;

/** A mouse that moves further than this between press and release drags, and doesn't click. */
const DRAG_DISTANCE = 5;

/** The browser scrolls a cut table to a link the keyboard reaches; nothing else scrolls it back. */
function scrollBack({ currentTarget, target, relatedTarget }: FocusEvent<HTMLElement>) {
  // Another window took the focus: the link still has it here.
  if (document.activeElement === target) return;
  if (!currentTarget.contains(relatedTarget)) currentTarget.scrollLeft = 0;
}

export interface LongTableProps extends Omit<TableGridProps, "tableRef" | "rowCount"> {
  /** The class of the box around the grid, which scrolls a wide table. */
  scrollClassName: string;
}

/**
 * The table of a `table` block and of a table in a `markdown` block, with its hover actions. Of more
 * than ten rows it draws the first ten, except in a modal, as Slack does
 * (extra/fidelity/table/rows-10, rows-11, extra/modal/long-table). A click on them, or their "Open
 * full table" button, opens all of them.
 */
export function LongTable({ rows, cellStyle, className, scrollClassName }: LongTableProps) {
  const { surface } = useBlockKitConfig();
  const [open, setOpen] = useState(false);
  const [reading, setReading] = useState(false);
  const drawnRef = useRef<HTMLTableElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const pressedAt = useRef<{ x: number; y: number } | null>(null);
  const allRef = useRef<HTMLTableElement>(null);
  const cut = surface !== "modal" && rows.length > MAX_ROWS;

  function openTable({ currentTarget, target, detail, clientX, clientY }: MouseEvent) {
    const from = pressedAt.current;
    pressedAt.current = null;
    // `detail` is 0 for a click from the keyboard, which has no place.
    const dragged =
      target === currentTarget &&
      detail > 0 &&
      from !== null &&
      Math.hypot(clientX - from.x, clientY - from.y) > DRAG_DISTANCE;
    if (dragged) return;
    // The focus comes back to what has it now. Pressing the table took it from the page, and Safari
    // doesn't focus a clicked button.
    openRef.current?.focus({ preventScroll: true });
    setOpen(true);
  }

  /** Every row's text as it's shown. A cut table draws its other rows for it, out of sight. */
  function text(): string[][] {
    if (!cut) return tableRows(drawnRef.current);
    flushSync(() => setReading(true));
    const all = tableRows(allRef.current);
    setReading(false);
    return all;
  }

  return (
    <>
      <div
        className={cut ? `${scrollClassName} sbk-table__cut` : scrollClassName}
        onBlur={cut ? scrollBack : undefined}
      >
        <TableGrid
          rows={cut ? rows.slice(0, MAX_ROWS) : rows}
          cellStyle={cellStyle}
          className={className}
          tableRef={drawnRef}
          rowCount={cut ? rows.length : undefined}
        />
      </div>
      {cut ? (
        // The keyboard has the button, whose click opens the table by reaching this layer too.
        <div
          className="sbk-table__open-layer"
          role="presentation"
          onMouseDown={({ clientX, clientY }) => {
            pressedAt.current = { x: clientX, y: clientY };
          }}
          onClick={openTable}
        >
          <button ref={openRef} type="button" className="sbk-table__open">
            <ExpandDiagonalIcon size={13} />
            Open full table
          </button>
        </div>
      ) : null}
      <TableActions rows={text} />
      {reading ? (
        <div hidden>
          <TableGrid rows={rows} tableRef={allRef} />
        </div>
      ) : null}
      {open ? <FullTable rows={rows} cellStyle={cellStyle} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
