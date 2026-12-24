import { asObject, asString, objectsIn } from "./payloadValues";
import type { Json } from "./types";

/** A `block_id` this file made, by position or at random. */
const GENERATED = /^block-(\d+|r[0-9a-z]{12})$/;

function randomBlockId(): string {
  let id = "block-r";
  for (let i = 0; i < 12; i++) id += Math.floor(Math.random() * 36).toString(36);
  return id;
}

/** The `block_id`s a list of blocks sets itself. */
const givenIds = (blocks: unknown): Set<string> =>
  new Set(
    objectsIn<Json>(blocks).flatMap((block) => {
      const id = asString(block.block_id);
      return id === undefined ? [] : [id];
    }),
  );

function fill<T>(blocks: T, idFor: (block: Json, index: number) => string): T {
  // The app's JSON, whatever its type says.
  if (!Array.isArray(blocks)) return blocks;
  if (objectsIn<Json>(blocks).every((block) => asString(block.block_id) !== undefined))
    return blocks;
  let index = 0;
  return blocks.map((item: unknown) => {
    const block = asObject<Json>(item);
    if (!block) return item;
    const at = index++;
    return asString(block.block_id) === undefined
      ? { ...block, block_id: idFor(block, at) }
      : block;
  }) as T;
}

/**
 * `blocks` with a `block_id` on every one, as Slack gives a view's blocks when it stores the view. A
 * list that sets none is numbered from `block-0`, so that is the same on the server and the client.
 *
 * An app that adds a row sends the payload's blocks back, with the IDs generated for them, and a new
 * one without. Counting that one would give it another block's ID, or a removed block's and with it
 * the value it held, so next to generated IDs it gets a random one.
 */
export function withBlockIds<T>(blocks: T): T {
  const given = givenIds(blocks);
  const sentBack = [...given].some((id) => GENERATED.test(id));
  return fill(blocks, (_, i) => (sentBack ? randomBlockId() : `block-${i}`));
}

/**
 * {@link withBlockIds} for blocks a host renders again: `before` is what it passed last, and `ids`
 * those blocks with their IDs. A block it still passes without an ID keeps the one it has, or takes
 * the one its place had when its content changed. Only when the host passes a payload's blocks on is
 * a block without an ID sure to be new.
 */
export function withSameBlockIds<T>(blocks: T, before: unknown, ids: unknown): T {
  const old = objectsIn<Json>(ids);
  /** What each block without an ID was, by the ID it got. */
  const sources = objectsIn<Json>(before).map((block) =>
    asString(block.block_id) === undefined ? JSON.stringify(block) : undefined,
  );
  const taken = givenIds(blocks);
  if (old.some((block, i) => sources[i] !== undefined && taken.has(block.block_id as string)))
    return withBlockIds(blocks);

  const take = (id: string | undefined) => {
    if (id === undefined || taken.has(id)) return undefined;
    taken.add(id);
    return id;
  };
  const same = objectsIn<Json>(blocks).map((block) => {
    if (asString(block.block_id) !== undefined) return undefined;
    const source = JSON.stringify(block);
    const i = sources.findIndex((s, at) => s === source && !taken.has(old[at]?.block_id as string));
    return take(asString(old[i]?.block_id));
  });
  return fill(
    blocks,
    (_, i) =>
      same[i] ??
      take(sources[i] === undefined ? undefined : asString(old[i]?.block_id)) ??
      take(`block-${i}`) ??
      randomBlockId(),
  );
}
