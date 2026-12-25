import { useId, useRef, useState } from "react";
import { asString } from "../payloadValues";
import type { BlockProps, Json } from "../types";
import { useClientLayoutEffect } from "../useClientLayoutEffect";
import { Block } from "./Block";
import { NestedContext } from "./containerContext";
import { type LayoutItem, layoutRows } from "./layoutItems";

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
 * (extra/fidelity/layout/item-widths). Slack names the group by the label, shown or not.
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
        <NestedContext.Provider value="layout">
          {layoutRows(json).map((row, i) => (
            <LayoutRow key={i} items={row} />
          ))}
        </NestedContext.Provider>
      </div>
    </div>
  );
}

/**
 * One row. Once its items take more than one line, Slack aligns none of them, those on the first line
 * included (extra/fidelity/layout/item-alignment, outer-lines).
 */
function LayoutRow({ items }: { items: LayoutItem[] }) {
  const rowRef = useRef<HTMLDivElement>(null);
  const [wraps, setWraps] = useState(false);
  const keys = items.map(({ block, index }) => asString(block.block_id) ?? index);
  // An update can bring new block_ids, and with them new elements to measure.
  const cellsKey = JSON.stringify(keys);

  useClientLayoutEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const cells = [...row.children] as HTMLElement[];
    const measure = () => setWraps(cells.some((cell) => cell.offsetTop !== cells[0]?.offsetTop));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    // An image that loads can move an item to the next line without changing the row's width.
    const observer = new ResizeObserver(measure);
    for (const el of [row, ...cells]) observer.observe(el);
    return () => observer.disconnect();
  }, [cellsKey]);

  return (
    <div ref={rowRef} className="sbk-layout__row">
      {items.map(({ item, block, index }, i) => {
        const width = oneOf(WIDTHS, item.width, "standard");
        const alignment = wraps ? "fill" : oneOf(ALIGNMENTS, item.horizontal_alignment, "fill");
        return (
          <div
            key={keys[i]}
            className={`sbk-layout__item sbk-layout__item--${width} sbk-layout__item--align-${alignment}`}
          >
            <Block block={block} index={index} />
          </div>
        );
      })}
    </div>
  );
}
