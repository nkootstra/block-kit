import { asString, objectsIn } from "../payloadValues";
import type { BlockProps, Json } from "../types";
import { Block } from "./Block";
import { NestedContext } from "./containerContext";
import { inlineStyle } from "../inlineStyle";

/** Callout colours; each has a token per theme (Callout.css, and Message.css for dark). */
const BACKGROUND_COLORS = new Set(["green", "blue", "red", "yellow", "purple", "gray"]);

export function Callout({ block }: BlockProps) {
  const json = block as Json;
  const color = typeof json.background_color === "string" ? json.background_color : undefined;
  const key = color === "grey" ? "gray" : color;
  const background = `var(--sbk-callout-${key && BACKGROUND_COLORS.has(key) ? key : "gray"}-bg)`;
  const children = objectsIn<Json>(json.child_blocks);

  return (
    <div className="sbk-callout" {...inlineStyle({ backgroundColor: background })}>
      <NestedContext.Provider value="callout">
        {children.map((child, i) => (
          <Block key={asString(child.block_id) ?? i} block={child} index={i} />
        ))}
      </NestedContext.Provider>
    </div>
  );
}
