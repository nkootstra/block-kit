import { useBlockKitConfig } from "../context";
import type { Json } from "../types";
import { RichTextMini, richTextMiniToString, type TextConfig } from "./richTextMini";
import { Link } from "../Link";
import { NumberText } from "./NumberText";
import { markText, type TextMark } from "./textMark";

/** What stands for an emoji where its shortcode would be read as text: it counts as one character. */
export const ONE_CHARACTER = "\uFFFC";

/**
 * Renders a `data_table` cell: `raw_text`, `raw_number`, `url`, or `rich_text`, with `mark` (a
 * filter's match) highlighted.
 */
export function DataTableCell({ cell, mark }: { cell: Json; mark?: TextMark }) {
  const config = useBlockKitConfig();
  if (!cell || typeof cell !== "object") return null;
  switch (cell.type) {
    case "rich_text":
      return (
        <NumberText text={richTextMiniToString(cell, config, ONE_CHARACTER)}>
          <RichTextMini value={cell} mark={mark} />
        </NumberText>
      );
    case "url":
      return (
        <Link
          className="sbk-rtmini__link sbk-data-table__url-link"
          href={typeof cell.url === "string" ? cell.url : undefined}
          target="_blank"
          rel="noreferrer noopener"
        >
          {markText(typeof cell.text === "string" ? cell.text : String(cell.url ?? ""), 0, mark)}
        </Link>
      );
    default: {
      const text = dataTableCellText(cell, config);
      return <NumberText text={text}>{markText(text, 0, mark)}</NumberText>;
    }
  }
}

/** The value a cell sorts by: a raw_number's numeric value, otherwise its plain text. */
export function dataTableSortValue(cell: Json | undefined, config: TextConfig): number | string {
  if (!cell || typeof cell !== "object") return "";
  if (cell.type === "raw_number" && typeof cell.value === "number") return cell.value;
  if (cell.type === "rich_text") return richTextMiniToString(cell, config).toLowerCase();
  if (typeof cell.text === "string") return cell.text.toLowerCase();
  return "";
}

/**
 * A cell's text as it's shown, for copying or downloading the table, with an emoji in rich text as
 * its shortcode, or as `emojiText`.
 */
export function dataTableCellText(
  cell: Json | undefined,
  config: TextConfig,
  emojiText?: string,
): string {
  if (!cell || typeof cell !== "object") return "";
  switch (cell.type) {
    case "rich_text":
      return richTextMiniToString(cell, config, emojiText);
    case "url":
      return typeof cell.text === "string" ? cell.text : String(cell.url ?? "");
    case "raw_number":
      return typeof cell.text === "string" ? cell.text : String(cell.value ?? "");
    default:
      return typeof cell.text === "string" ? cell.text : "";
  }
}
