import { asObject, objectsIn } from "../payloadValues";
import type { Json } from "../types";

/** One item of a `layout` block's row: its block, and that block's place among the layout's blocks. */
export interface LayoutItem {
  item: Json;
  block: Json;
  index: number;
}

/**
 * A `layout` block's rows, each with the items that hold a block. The blocks are numbered across the
 * rows, so blocks without a `block_id` in two rows don't get the same generated one.
 */
export function layoutRows(layout: Record<string, unknown>): LayoutItem[][] {
  let index = 0;
  return objectsIn<Json>(layout.rows).map((row) =>
    objectsIn<Json>(row.items).flatMap((item) => {
      const block = asObject<Json>(item.block);
      return block ? [{ item, block, index: index++ }] : [];
    }),
  );
}

/** The blocks a `layout` block holds, in reading order; none for a block of another type. */
export function layoutBlocks(block: Record<string, unknown>): Json[] {
  if (block.type !== "layout") return [];
  return layoutRows(block).flatMap((row) => row.map((entry) => entry.block));
}
