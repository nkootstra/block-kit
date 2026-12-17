import { asString } from "../payloadValues";
import type { BlockProps, Json } from "../types";
import { Block } from "./Block";
import { shownBlocks } from "./conditionBlocks";

/** Renders the first case whose conditions all match the desktop client, else `default`. */
export function Condition({ block }: BlockProps) {
  const blocks = shownBlocks(block as Json);

  return (
    <>
      {blocks.map((child, i) => (
        <Block key={asString(child.block_id) ?? i} block={child} index={i} />
      ))}
    </>
  );
}
