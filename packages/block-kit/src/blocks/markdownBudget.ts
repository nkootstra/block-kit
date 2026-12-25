import { createContext } from "react";
import { shownBlocks } from "./conditionBlocks";
import { MAX_MARKDOWN_LENGTH } from "./markdownParse";

/** What the `markdown` blocks of a payload need to know of all of it. */
export interface MarkdownPayload {
  /** The `markdown` blocks past the payload's budget. */
  over: ReadonlySet<object>;
  /**
   * Whether there is a `/` anywhere in it. Slack draws a link to a single word, such as `[a](docs)`,
   * as text without one (extra/fidelity/markdown/one-word-alone and one-word-section).
   */
  slash: boolean;
}

/**
 * The outermost `Blocks` reads its payload once for all of them. Slack's limit for them is
 * cumulative ("The cumulative limit for all `markdown` blocks in a single payload is 12,000
 * characters"), so the blocks that take the total past it show as written, unparsed, like a
 * single block over the limit. `null` outside a payload's `Blocks`, where each block has the limit
 * to itself and only its own text to look for a `/` in.
 */
export const MarkdownBudget = createContext<MarkdownPayload | null>(null);

/** How deep into a payload the `markdown` blocks are looked for. */
const MAX_SEARCH_DEPTH = 64;

/**
 * Reads `blocks` for {@link MarkdownPayload}. `over` has the `markdown` blocks, in the order they
 * appear, that take their payload's total text past `MAX_MARKDOWN_LENGTH`, nested ones included. Once the total is past it, every block
 * after is too, whatever its size. A condition's shown blocks count first, as they render; its other
 * branches, which don't render, still count after them. Cost is the size of the payload.
 */
export function readPayload(blocks: unknown): MarkdownPayload {
  const over = new Set<object>();
  const seen = new Set<object>();
  let total = 0;
  let slash = false;
  const visit = (value: unknown, depth: number) => {
    if (typeof value === "string") slash ||= value.includes("/");
    if (typeof value !== "object" || value === null || depth > MAX_SEARCH_DEPTH || seen.has(value))
      return;
    seen.add(value);
    const entries = Array.isArray(value) ? value : Object.values(value);
    const record = value as Record<string, unknown>;
    if (!Array.isArray(value) && record.type === "markdown" && typeof record.text === "string") {
      total += record.text.length;
      if (total > MAX_MARKDOWN_LENGTH) over.add(value);
    }
    // A condition's shown blocks come first, in the order they render; its other branches follow.
    if (record.type === "condition") visit(shownBlocks(record as never), depth + 1);
    for (const entry of entries) visit(entry, depth + 1);
  };
  visit(blocks, 0);
  return { over, slash };
}
