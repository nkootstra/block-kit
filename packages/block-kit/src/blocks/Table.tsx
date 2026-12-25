import type { CSSProperties } from "react";
import { useBlockKitConfig } from "../context";
import { ONE_CHARACTER } from "../data/dataTableCells";
import { LongTable } from "../data/LongTable";
import { NumberText } from "../data/NumberText";
import { RichTextMini, richTextMiniToString } from "../data/richTextMini";
import { drawLines } from "../emoji/EmojiText";
import { asArray, asObject } from "../payloadValues";
import type { BlockProps, Json } from "../types";

/** Only these reach the style: a server render writes it into the attribute as is. */
const ALIGNMENTS = new Set(["left", "center", "right"]);

interface ColumnSetting {
  is_wrapped?: boolean;
  align?: "left" | "center" | "right";
}

export interface TableBlock extends Json {
  type: "table";
  rows: Json[][];
  column_settings?: ColumnSetting[];
}

/** Renders one cell's content: a `rich_text` object, or a plain-text `raw_text`/legacy string cell. */
function Cell({ cell }: { cell: Json }) {
  const config = useBlockKitConfig();
  if (cell && typeof cell === "object" && cell.type === "rich_text") {
    return (
      <NumberText text={richTextMiniToString(cell, config, ONE_CHARACTER)}>
        <RichTextMini value={cell} breaks />
      </NumberText>
    );
  }
  if (cell && typeof cell === "object" && typeof cell.text === "string") {
    return <NumberText text={cell.text}>{drawLines(cell.text, (line) => line)}</NumberText>;
  }
  return null;
}

/**
 * The `table` block: a fixed grid of `rich_text`/`raw_text` cells, first row as the header.
 * `column_settings[i]` controls per-column alignment and text wrapping.
 */
export function Table({ block }: BlockProps<TableBlock>) {
  const settings = asArray(block.column_settings);
  const rows = asArray(block.rows).map((row) =>
    asArray(row).map((cell, i) => <Cell key={i} cell={cell as Json} />),
  );

  const cellStyle = (colIndex: number): CSSProperties | undefined => {
    const setting = asObject<ColumnSetting>(settings[colIndex]);
    if (!setting) return undefined;
    return {
      textAlign: ALIGNMENTS.has(setting.align as string) ? setting.align : undefined,
      whiteSpace: setting.is_wrapped ? "normal" : "nowrap",
    };
  };

  return (
    <div className="sbk-table sbk-hover-actions-host">
      <LongTable rows={rows} cellStyle={cellStyle} scrollClassName="sbk-table__scroll" />
    </div>
  );
}
