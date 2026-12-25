import type { AnyBlock } from "@slack/types";
import { useContext } from "react";
import { Block } from "./blocks/Block";
import { MarkdownBudget, readPayload } from "./blocks/markdownBudget";
import { asString, inert, objectsIn } from "./payloadValues";
import type { Json } from "./types";

export function Blocks({ blocks }: { blocks: readonly (AnyBlock | Json)[] }) {
  // The outermost `Blocks` of a payload shares its markdown limit, and whether it has a slash, with those nested in it.
  const shared = useContext(MarkdownBudget);
  const clean = inert(blocks);
  const list = (
    <div className="sbk-blocks">
      {objectsIn<Json>(clean).map((block, i) => (
        <Block key={asString(block.block_id) ?? i} block={block} index={i} />
      ))}
    </div>
  );
  return shared ? (
    list
  ) : (
    <MarkdownBudget.Provider value={readPayload(clean)}>{list}</MarkdownBudget.Provider>
  );
}
