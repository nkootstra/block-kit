import { useId } from "react";
import { asString } from "../payloadValues";
import type { BlockProps, Json } from "../types";
import { Block } from "./Block";
import { layoutRows } from "./layoutItems";

const GRID_LINES = ["none", "rows", "outer"];
const WIDTHS = ["narrow", "standard", "wide"];
const ALIGNMENTS = ["start", "center", "end"];

/** `value` if Slack knows it, or `fallback`. */
function oneOf(known: string[], value: unknown, fallback: string): string {
  return typeof value === "string" && known.includes(value) ? value : fallback;
}

/**
 * Blocks beside each other: up to 5 rows of 1 to 3 items, each holding one block. A row's items share
 * its width by their `width`, and wrap in source order when they don't fit
 * (extra/fidelity/layout/columns, outer-lines). Slack names the group by the label, shown or not.
 */
export function Layout({ block }: BlockProps) {
  const json = block as Json;
  const labelId = useId();
  const label = asString(json.label);
  const isLabelVisible = json.is_label_visible === true && Boolean(label);

  return (
    <div
      className="sbk-layout"
      dir="auto"
      role="group"
      {...(isLabelVisible ? { "aria-labelledby": labelId } : { "aria-label": label })}
    >
      {isLabelVisible && (
        <div id={labelId} className="sbk-layout__label">
          {label}
        </div>
      )}
      <div
        className={`sbk-layout__grid sbk-layout__grid--${oneOf(GRID_LINES, json.grid_lines, "none")}`}
      >
        {layoutRows(json).map((row, i) => (
          <div key={i} className="sbk-layout__row">
            {row.map(({ item, block: child, index }) => (
              <div
                key={asString(child.block_id) ?? index}
                className={`sbk-layout__item sbk-layout__item--${oneOf(WIDTHS, item.width, "standard")} sbk-layout__item--align-${oneOf(ALIGNMENTS, item.horizontal_alignment, "fill")}`}
              >
                <Block block={child} index={index} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
