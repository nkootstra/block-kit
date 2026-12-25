import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useBlockKitConfig } from "../context";
import { FullTable } from "./FullTable";
import { TableActions, tableRows } from "./HoverActions";
import { ExpandDiagonalIcon } from "./icons";
import { TableGrid, type TableGridProps } from "./TableGrid";

/** The most rows Slack draws outside a modal, header included, whatever their height. */
const MAX_ROWS = 10;

export interface LongTableProps extends Omit<TableGridProps, "tableRef"> {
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
  const allRef = useRef<HTMLTableElement>(null);
  const cut = surface !== "modal" && rows.length > MAX_ROWS;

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
      <div className={cut ? `${scrollClassName} sbk-table__cut` : scrollClassName}>
        <TableGrid
          rows={cut ? rows.slice(0, MAX_ROWS) : rows}
          cellStyle={cellStyle}
          className={className}
          tableRef={drawnRef}
        />
      </div>
      {cut ? (
        // The keyboard has the button, whose click opens the table by reaching this layer too.
        <div className="sbk-table__open-layer" role="presentation" onClick={() => setOpen(true)}>
          <button
            type="button"
            className="sbk-table__open"
            // Safari doesn't focus a clicked button, and the focus comes back here.
            onClick={(event) => event.currentTarget.focus()}
          >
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
