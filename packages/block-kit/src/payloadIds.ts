import { layoutBlocks } from "./blocks/layoutItems";
import { asString, blockIdOf, objectsIn } from "./payloadValues";
import type { Json } from "./types";

/** How deep into a payload elements are looked for: blocks nest up to 32 deep (blocks/Block.tsx). */
const MAX_DEPTH = 64;

/** The type of each element a payload holds, under its `block_id` and `action_id`. */
export type PayloadIds = ReadonlyMap<string, ReadonlySet<unknown>>;

/** Blocks as `Blocks` draws them, and what their generated IDs start with (`block` by default). */
export interface BlockList {
  blocks: unknown;
  parentId?: string;
}

const keyOf = (blockId: string, actionId: string) => JSON.stringify([blockId, actionId]);

/** The fields that hold blocks: of a container or callout, an unknown block, and a condition. */
const BLOCK_LISTS = new Set(["child_blocks", "fallback", "blocks", "default"]);

/**
 * Every element in `lists`, each a list of blocks with the start of its generated IDs. A list of
 * blocks in a field of a custom block isn't known as one: its elements are left out, so the values
 * they report are kept.
 */
export function payloadIds(lists: readonly BlockList[]): PayloadIds {
  const ids = new Map<string, Set<unknown>>();
  const readBlocks = (blocks: unknown, parentId: string | undefined, depth: number) => {
    objectsIn<Json>(blocks).forEach((block, index) => {
      readFields(block, blockIdOf(block, index, parentId), depth);
    });
  };
  const readFields = (object: Json, blockId: string, depth: number) => {
    if (depth > MAX_DEPTH) return;
    // Numbered across its rows, as Layout.tsx draws them.
    readBlocks(layoutBlocks(object), blockId, depth + 1);
    for (const [field, value] of Object.entries(object)) {
      if (field === "rows" && object.type === "layout") continue;
      if (BLOCK_LISTS.has(field) && Array.isArray(value)) {
        readBlocks(value, blockId, depth + 1);
        continue;
      }
      for (const item of objectsIn<Json>(Array.isArray(value) ? value : [value])) {
        // An element without an action_id reports its value under "".
        const key = keyOf(blockId, asString(item.action_id) ?? "");
        ids.set(key, (ids.get(key) ?? new Set()).add(item.type));
        readFields(item, blockId, depth + 1);
      }
    }
  };
  for (const { blocks, parentId } of lists) readBlocks(blocks, parentId, 0);
  return ids;
}

/** Whether `before` had the element a value of `type` came from, and `after` doesn't. */
export function isRemoved(
  before: PayloadIds,
  after: PayloadIds,
  blockId: string,
  actionId: string,
  type: string,
): boolean {
  const key = keyOf(blockId, actionId);
  const old = before.get(key);
  if (!old) return false;
  const current = after.get(key);
  return !current || (old.has(type) && !current.has(type));
}
