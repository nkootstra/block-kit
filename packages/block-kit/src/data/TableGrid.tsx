import type { CSSProperties, ReactNode, Ref } from "react";
import { inlineStyle } from "../inlineStyle";

export interface TableGridProps {
  /** What each cell draws, header row first. */
  rows: ReactNode[][];
  /** The style of every cell in a column. */
  cellStyle?: (column: number) => CSSProperties | undefined;
  /** The table's own class, instead of the `table` block's. */
  className?: string;
  tableRef?: Ref<HTMLTableElement>;
  /** How many rows the whole table has, when `rows` are only its first. */
  rowCount?: number;
}

/** The grid of a table in a message and in its full view: the first row as the header, the rest below it. */
export function TableGrid({
  rows,
  cellStyle,
  className = "sbk-table__table",
  tableRef,
  rowCount,
}: TableGridProps) {
  const [header, ...body] = rows;
  return (
    <table className={className} ref={tableRef} aria-rowcount={rowCount}>
      {header ? (
        <thead className="sbk-table__thead">
          <tr>
            {header.map((cell, i) => (
              <th key={i} className="sbk-table__th" {...inlineStyle(cellStyle?.(i))}>
                {cell}
              </th>
            ))}
          </tr>
        </thead>
      ) : null}
      <tbody className="sbk-table__tbody">
        {body.map((row, r) => (
          <tr key={r}>
            {row.map((cell, i) => (
              <td key={i} className="sbk-table__td" {...inlineStyle(cellStyle?.(i))}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
