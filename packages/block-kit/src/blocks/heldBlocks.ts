import { blockIdOf, MAX_BLOCK_DEPTH, objectsIn } from "../payloadValues";
import type { Json } from "../types";
import { shownBlocks } from "./conditionBlocks";
import { layoutBlocks } from "./layoutItems";

/** The blocks another block draws, in the order their generated IDs count. */
export function heldBlocks(block: Json): Json[] {
  switch (block.type) {
    case "container":
    case "callout":
      return objectsIn<Json>(block.child_blocks);
    case "layout":
      return layoutBlocks(block);
    case "condition":
      return shownBlocks(block);
    case "fallback_canary":
      return objectsIn<Json>(block.fallback);
    default:
      return [];
  }
}

/** The IDs of the `input` blocks drawn inside a block, at any depth. */
export function inputIdsIn(block: Json, blockId: string, depth = 1): string[] {
  if (depth >= MAX_BLOCK_DEPTH) return [];
  return heldBlocks(block).flatMap((child, i) => {
    const id = blockIdOf(child, i, blockId);
    return child.type === "input" ? [id] : inputIdsIn(child, id, depth + 1);
  });
}
