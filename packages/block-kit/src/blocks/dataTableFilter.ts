import { dataTableCellText } from "../data/dataTableCells";
import { richTextMiniToString, type TextConfig } from "../data/richTextMini";
import type { TextMark } from "../data/textMark";
import type { Json } from "../types";

/** Slack's filter finds a channel or a user in rich text neither by the name on screen nor as "Private
 * channel" (extra/fidelity/data-table/filter-mentions). */
const NOT_FOUND = ["channel", "user"];

/** It does find a date, but doesn't highlight it. */
const NOT_MARKED = [...NOT_FOUND, "date"];

/** A cell's text in lower case, with nothing to match where rich text has an element of `blank`. */
function filterText(cell: Json, config: TextConfig, blank: readonly string[]): string {
  const text =
    cell?.type === "rich_text"
      ? richTextMiniToString(cell, config, undefined, blank)
      : dataTableCellText(cell, config);
  return text.toLowerCase();
}

/** Whether a row has a cell whose text contains the term, ignoring case, as Slack's filter keeps. */
export function rowMatches(row: Json[], term: string, config: TextConfig): boolean {
  const needle = term.toLowerCase();
  return row.some((cell) => filterText(cell, config, NOT_FOUND).includes(needle));
}

/**
 * Where the term first occurs in a cell's text outside its dates, ignoring case: the stretch Slack's
 * filter marks (`c-mrkdwn__highlight`). Undefined without a term or a match.
 */
export function cellMatch(cell: Json, term: string, config: TextConfig): TextMark | undefined {
  if (!term) return undefined;
  const start = filterText(cell, config, NOT_MARKED).indexOf(term.toLowerCase());
  return start < 0 ? undefined : { start, end: start + term.length };
}
