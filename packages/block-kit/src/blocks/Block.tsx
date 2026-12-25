import { createContext, useContext } from "react";
import { blockIdOf, classModifier, inert, MAX_BLOCK_DEPTH } from "../payloadValues";
import { HiddenBlockContext } from "../openLayers";
import { Unsupported } from "../elements/Unsupported";
import type { Json } from "../types";
import { blockComponents } from ".";

const DepthContext = createContext(0);

/**
 * The start of the generated IDs of the blocks below it: the block that holds them, or a message's
 * attachment. Each list counts its blocks from 0, so without it two of them would share an ID, and
 * with it one value in `state`.
 */
export const ParentIdContext = createContext<string | undefined>(undefined);

/** Renders one block. `index` is used for the generated block_id, as Slack does for blocks without one. */
export function Block({ block, index }: { block: Json; index: number }) {
  return <ListedBlock block={block} index={index} />;
}

/** {@link Block}, which can be hidden: an attachment shows its first blocks only. */
export function ListedBlock({
  block: blockProp,
  index,
  hidden,
}: {
  block: Json;
  index: number;
  hidden?: boolean;
}) {
  const depth = useContext(DepthContext);
  const parentId = useContext(ParentIdContext);
  const parentHidden = useContext(HiddenBlockContext);
  if (depth >= MAX_BLOCK_DEPTH) return null;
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
      hidden={hidden || undefined}
    >
      <DepthContext.Provider value={depth + 1}>
        <ParentIdContext.Provider value={blockId}>
          <HiddenBlockContext.Provider value={hidden || parentHidden}>
            {Component ? (
              <Component block={block} blockId={blockId} index={index} />
            ) : (
              <Unsupported type={block.type} />
            )}
          </HiddenBlockContext.Provider>
        </ParentIdContext.Provider>
      </DepthContext.Provider>
    </div>
  );
}
