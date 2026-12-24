import type { RichTextElement } from "@slack/types";
import type { ReactNode } from "react";
import { renderLeaf } from "../blocks/RichText";
import { useBlockKitConfig } from "../context";
import { emojiImage } from "../emoji/Emoji";
import { skinToneOf } from "../emoji/lookup";
import { formatSlackDate } from "../parser";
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
 * filter's match) highlighted in its text and links. Every other element is drawn as the
 * `rich_text` block draws it.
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
              offset += leafText(el, config).length;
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
  if (element.type === "link") {
    const text = typeof element.text === "string" ? element.text : String(element.url ?? "");
    return (
      <Link
        className="sbk-rtmini__link"
        href={typeof element.url === "string" ? element.url : undefined}
        target="_blank"
        rel="noreferrer noopener"
      >
        {typeof element.text === "string" ? markText(text, from, mark) : text}
      </Link>
    );
  }
  if (element.type !== "text")
    return <>{renderLeaf(element as unknown as RichTextElement, config, EMOJI_SIZE)}</>;
  const text = typeof element.text === "string" ? element.text : "";
  const style = (element.style ?? {}) as Json;
  let node: ReactNode = markText(text, from, mark);
  if (style.code) node = <code className="sbk-rtmini__code">{node}</code>;
  if (style.bold) node = <b>{node}</b>;
  if (style.italic) node = <i>{node}</i>;
  if (style.strike) node = <s>{node}</s>;
  return <>{node}</>;
}

/** A name with the sign it's shown with, or nothing for one no resolver knows. */
function named(sign: string, name: string | undefined): string {
  return name ? `${sign}${name}` : "";
}

/** An element's text as it's shown, with an emoji as its shortcode, or as `emojiText`. */
function leafText(element: Json, config: TextConfig, emojiText?: string): string {
  const { resolvers, timeZone, emoji } = config;
  switch (element.type) {
    case "emoji": {
      const name = asString(element.name);
      if (!name) return "";
      if (emojiText !== undefined) return emojiText;
      const tone = (element.skin_tone as number) ?? skinToneOf(asString(element.unicode));
      return emojiImage(name, tone, emoji)?.label ?? `:${name}:`;
    }
    case "user":
      return named("@", resolvers.user?.(asString(element.user_id) ?? ""));
    case "usergroup":
      return named("@", resolvers.usergroup?.(asString(element.usergroup_id) ?? ""));
    case "channel":
      return named("#", resolvers.channel?.(asString(element.channel_id) ?? ""));
    case "broadcast":
      return named("@", asString(element.range));
    case "date":
      return (
        formatSlackDate(element.timestamp as number, asString(element.format) ?? "", {
          timeZone,
        }) ||
        (asString(element.fallback) ?? "")
      );
    default:
      return asString(element.text) ?? "";
  }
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
        .map((leaf) => leafText(leaf, config, emojiText))
        .join(""),
    )
    .join(SECTION_BREAK);
}
