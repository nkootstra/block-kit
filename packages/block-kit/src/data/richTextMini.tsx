import {
  applyStyle,
  type Leaf,
  leafText,
  type RenderCtx,
  renderLeaf,
  renderTextWithBreaks,
  type TextStart,
} from "../blocks/RichText";
import { useBlockKitConfig } from "../context";
import { emojiImage } from "../emoji/Emoji";
import { skinToneOf } from "../emoji/lookup";
import { asString, objectsIn } from "../payloadValues";
import type { Json } from "../types";
import { markText, type TextMark } from "./textMark";
import { LinkHoverCard } from "../HoverCard";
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
 * Renderer for the `rich_text` objects embedded as table cells
 * (`{type:"rich_text", elements:[{type:"rich_text_section", elements:[...]}]}`), with `mark` (a
 * filter's match) highlighted. Every element but text and links is drawn as the `rich_text` block
 * draws it. With `breaks`, a line break in its text starts a new line, and nothing is marked in it.
 */
export function RichTextMini({
  value,
  mark,
  breaks,
}: {
  value: Json;
  mark?: TextMark;
  breaks?: boolean;
}) {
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
              const start = j > 0 ? undefined : i > 0 ? "part" : "block";
              offset += cellText(el, config).length;
              return (
                <RichTextMiniLeaf
                  key={j}
                  element={el}
                  from={from}
                  start={start}
                  mark={mark}
                  breaks={breaks}
                  config={config}
                />
              );
            })}
          </span>
        );
      })}
    </>
  );
}

function RichTextMiniLeaf({
  element,
  from = 0,
  start,
  mark,
  breaks,
  config,
}: {
  element: Json;
  from?: number;
  start?: TextStart;
  mark?: TextMark;
  breaks?: boolean;
  config: TextConfig;
}) {
  const text = cellText(element, config);
  const marked = markText(text, from, mark);
  const style = (element as unknown as Leaf).style;
  if (element.type === "link") {
    return applyStyle(
      <LinkHoverCard url={asString(element.url)}>
        <Link
          className="sbk-rtmini__link"
          href={asString(element.url)}
          target="_blank"
          rel="noreferrer noopener"
        >
          {marked}
        </Link>
      </LinkHoverCard>,
      style,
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
  return applyStyle(breaks ? renderTextWithBreaks(text, start) : marked, style);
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
 * `emojiText` stands in for each emoji's shortcode. An element whose type is in `blank` counts as
 * many characters as it shows, but none that a term can match.
 */
export function richTextMiniToString(
  value: Json,
  config: TextConfig,
  emojiText?: string,
  blank: readonly string[] = [],
): string {
  if (!value || typeof value !== "object") return "";
  return objectsIn<Json>(value.elements)
    .map((section) =>
      objectsIn<Json>(section.elements)
        .map((leaf) => {
          const text = cellText(leaf, config, emojiText);
          return blank.includes(asString(leaf.type) ?? "") ? "\0".repeat(text.length) : text;
        })
        .join(""),
    )
    .join(SECTION_BREAK);
}
