import { createContext, useContext } from "react";
import { blockIdOf, classModifier, inert } from "../payloadValues";
import { Unsupported } from "../elements/Unsupported";
import type { Json } from "../types";
import { blockComponents } from ".";

/**
 * How many blocks deep the nesting goes before the rest is left out. Callouts, containers and
 * conditions hold blocks of their own, and a payload nesting them thousands deep would overflow the
 * stack; Slack's own nesting is a few levels.
 */
const MAX_DEPTH = 32;
const DepthContext = createContext(0);

/**
 * The start of the generated IDs of the blocks below it: the block that holds them, or a message's
 * attachment. Each list counts its blocks from 0, so without it two of them would share an ID, and
 * with it one value in `state`.
 */
export const ParentIdContext = createContext<string | undefined>(undefined);

/** Renders one block. `index` is used for the generated block_id, as Slack does for blocks without one. */
export function Block({ block: blockProp, index }: { block: Json; index: number }) {
  const depth = useContext(DepthContext);
  const parentId = useContext(ParentIdContext);
  if (depth >= MAX_DEPTH) return null;
  // `Block` is exported, so a block can arrive without passing through `Blocks`.
  const block = inert(blockProp);
  const blockId = blockIdOf(block, index, parentId);
  // Own keys only: a type of "constructor" would find a function on Object.prototype. Inline rather
  // than `own()`, which the static-components lint reads as a component created during render.
  const Component =
    typeof block.type === "string" && Object.hasOwn(blockComponents, block.type)
      ? blockComponents[block.type]
      : undefined;
  return (
    <div
      className={`sbk-block sbk-block--${classModifier(block.type) ?? "unsupported"}`}
      data-block-id={blockId}
    >
      <DepthContext.Provider value={depth + 1}>
        <ParentIdContext.Provider value={blockId}>
          {Component ? (
            <Component block={block} blockId={blockId} index={index} />
          ) : (
            <Unsupported type={block.type} />
          )}
        </ParentIdContext.Provider>
      </DepthContext.Provider>
    </div>
  );
}
