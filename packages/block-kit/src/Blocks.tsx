import type { AnyBlock } from "@slack/types";
import { useContext, useState } from "react";
import { AttachmentContext } from "./attachmentContext";
import { ListedBlock } from "./blocks/Block";
import { MarkdownBudget, readPayload } from "./blocks/markdownBudget";
import { asString, inert, objectsIn } from "./payloadValues";
import { ShowMore } from "./ShowMore";
import type { Json } from "./types";

/** How many blocks of an attachment Slack shows at first (message-attachments/blocks-5, blocks-8). */
const MAX_ATTACHMENT_BLOCKS = 5;

export function Blocks({ blocks }: { blocks: readonly (AnyBlock | Json)[] }) {
  return <BlockList blocks={blocks} />;
}

/** The blocks of an attachment: past the fifth they wait behind a button. */
export function AttachmentBlocks({ blocks }: { blocks: readonly (AnyBlock | Json)[] }) {
  const [expanded, setExpanded] = useState(false);
  const cut = objectsIn(blocks).length > MAX_ATTACHMENT_BLOCKS;
  return (
    <AttachmentContext.Provider value={true}>
      <BlockList blocks={blocks} shown={cut && !expanded ? MAX_ATTACHMENT_BLOCKS : undefined} />
      {cut && <ShowMore expanded={expanded} onToggle={() => setExpanded(!expanded)} />}
    </AttachmentContext.Provider>
  );
}

/** The blocks past the first `shown` are on the page but hidden, so a print can show them. */
function BlockList({
  blocks,
  shown = Infinity,
}: {
  blocks: readonly (AnyBlock | Json)[];
  shown?: number;
}) {
  // The outermost `Blocks` of a payload shares its markdown limit, and whether it has a slash, with those nested in it.
  const shared = useContext(MarkdownBudget);
  const clean = inert(blocks);
  const list = (
    <div className="sbk-blocks">
      {objectsIn<Json>(clean).map((block, i) => (
        <ListedBlock
          key={asString(block.block_id) ?? i}
          block={block}
          index={i}
          hidden={i >= shown}
        />
      ))}
    </div>
  );
  return shared ? (
    list
  ) : (
    <MarkdownBudget.Provider value={readPayload(clean)}>{list}</MarkdownBudget.Provider>
  );
}
