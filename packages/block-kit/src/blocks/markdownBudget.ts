import { createContext } from "react";
import { shownBlocks } from "./conditionBlocks";
import { MAX_MARKDOWN_LENGTH } from "./markdownParse";

/**
 * The `markdown` blocks of a payload that are past its budget: Slack's limit for them is
 * cumulative ("The cumulative limit for all `markdown` blocks in a single payload is 12,000
 * characters"), so the blocks that take the total past it show as written, unparsed, like a
 * single block over the limit. `null` outside a payload's `Blocks`, where each block has the limit
 * to itself.
 */
export const MarkdownBudget = createContext<ReadonlySet<object> | null>(null);

/** How deep into a payload the `markdown` blocks are looked for. */
const MAX_SEARCH_DEPTH = 64;

/**
 * The `markdown` blocks of `blocks`, in the order they appear, that take their payload's total
 * text past `MAX_MARKDOWN_LENGTH`, nested ones included. Once the total is past it, every block
 * after is too, whatever its size. A condition's shown blocks count first, as they render; its other
 * branches, which don't render, still count after them. Cost is the size of the payload, not of the text.
 */
export function overBudget(blocks: unknown): ReadonlySet<object> {
  const over = new Set<object>();
  const seen = new Set<object>();
  let total = 0;
  const visit = (value: unknown, depth: number) => {
    if (typeof value !== "object" || value === null || depth > MAX_SEARCH_DEPTH || seen.has(value))
      return;
    seen.add(value);
    const entries = Array.isArray(value) ? value : Object.values(value);
    const record = value as Record<string, unknown>;
    if (!Array.isArray(value) && record.type === "markdown" && typeof record.text === "string") {
      total += record.text.length;
      if (total > MAX_MARKDOWN_LENGTH) over.add(value);
      return;
    }
    // A condition's shown blocks come first, in the order they render; its other branches follow.
    if (record.type === "condition") visit(shownBlocks(record as never), depth + 1);
    for (const entry of entries) visit(entry, depth + 1);
  };
  visit(blocks, 0);
  return over;
}
