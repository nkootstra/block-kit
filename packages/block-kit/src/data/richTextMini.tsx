import type { ReactNode } from "react";
import { type Leaf, leafText, type RenderCtx, renderLeaf } from "../blocks/RichText";
import { useBlockKitConfig } from "../context";
import { emojiImage } from "../emoji/Emoji";
import { skinToneOf } from "../emoji/lookup";
import { asString, objectsIn } from "../payloadValues";
import type { Json } from "../types";
import { markText, type TextMark } from "./textMark";
import { Link } from "../Link";

/** What the text of a cell depends on besides the payload. */
export type TextConfig = Pick<
  ReturnType<typeof useBlockKitConfig>,
  "resolvers" | "timeZone" | "emoji"
>;

/**
 * Slack draws the sections of a cell on one line with nothing between them, but counts one
 * character there: `extra/fidelity/data-table/rich-cells` has a column as wide as "First line",
 * "Second line" and one more.
 */
const SECTION_BREAK = "\n";

/** An emoji's size in a cell, whatever else the cell holds. */
const EMOJI_SIZE = 22;

/**
 * Renderer for the `rich_text` objects embedded as table/plan/task_card cell values
 * (`{type:"rich_text", elements:[{type:"rich_text_section", elements:[...]}]}`), with `mark` (a
 * filter's match) highlighted. Every element but text and links is drawn as the `rich_text` block
 * draws it.
 */
export function RichTextMini({ value, mark }: { value: Json; mark?: TextMark }) {
  const config = useBlockKitConfig();
  if (!value || typeof value !== "object") return null;
  // Each leaf's offset into the text richTextMiniToString reads, so a mark lands on the right leaf.
  let offset = 0;
  return (
    <>
      {objectsIn<Json>(value.elements).map((section, i) => {
        if (i > 0) offset += SECTION_BREAK.length;
        return (
          <span key={i} className="sbk-rtmini__section">
            {objectsIn<Json>(section.elements).map((el, j) => {
              const from = offset;
              offset += cellText(el, config).length;
              return (
                <RichTextMiniLeaf key={j} element={el} from={from} mark={mark} config={config} />
              );
            })}
          </span>
        );
      })}
    </>
  );
}

/** A task's details or output, in a plan or a task card: Slack gives each its own direction. */
export function TaskRichText({ value }: { value: Json }) {
  return (
    <div className="sbk-task-rich-text" dir="auto">
      <RichTextMini value={value} />
    </div>
  );
}

function RichTextMiniLeaf({
  element,
  from = 0,
  mark,
  config,
}: {
  element: Json;
  from?: number;
  mark?: TextMark;
  config: TextConfig;
}) {
  const text = cellText(element, config);
  const marked = markText(text, from, mark);
  if (element.type === "link") {
    return (
      <Link
        className="sbk-rtmini__link"
        href={typeof element.url === "string" ? element.url : undefined}
        target="_blank"
        rel="noreferrer noopener"
      >
        {marked}
      </Link>
    );
  }
  if (element.type === "emoji" && marked !== text) {
    // The term is in its shortcode, which only its image shows.
    return <span className="sbk-data-table__match">{renderCellLeaf(element, config)}</span>;
  }
  if (element.type !== "text") {
    return (
      <>
        {renderCellLeaf(element, {
          ...config,
          mark: (part, at) => markText(part, from + at, mark),
        })}
      </>
    );
  }
  const style = (element.style ?? {}) as Json;
  let node: ReactNode = marked;
  if (style.code) node = <code className="sbk-rtmini__code">{node}</code>;
  if (style.bold) node = <b>{node}</b>;
  if (style.italic) node = <i>{node}</i>;
  if (style.strike) node = <s>{node}</s>;
  return <>{node}</>;
}

const renderCellLeaf = (element: Json, ctx: RenderCtx) =>
  renderLeaf(element as unknown as Leaf, ctx, EMOJI_SIZE);

/**
 * An element's text as it's shown, for counting, searching and copying. An emoji, which is an image,
 * is its shortcode, or `emojiText`.
 */
function cellText(element: Json, config: TextConfig, emojiText?: string): string {
  if (element.type !== "emoji") return leafText(element as unknown as Leaf, config);
  const name = asString(element.name);
  if (!name) return "";
  if (emojiText !== undefined) return emojiText;
  const tone = (element.skin_tone as number) ?? skinToneOf(asString(element.unicode));
  return emojiImage(name, tone, config.emoji)?.label ?? `:${name}:`;
}

/**
 * The text of a rich_text value, for sorting, filtering, copying and measuring table cells.
 * `emojiText` stands in for each emoji's shortcode.
 */
export function richTextMiniToString(value: Json, config: TextConfig, emojiText?: string): string {
  if (!value || typeof value !== "object") return "";
  return objectsIn<Json>(value.elements)
    .map((section) =>
      objectsIn<Json>(section.elements)
        .map((leaf) => cellText(leaf, config, emojiText))
        .join(""),
    )
    .join(SECTION_BREAK);
}
