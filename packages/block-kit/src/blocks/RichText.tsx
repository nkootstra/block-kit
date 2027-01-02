import {
  asArray,
  asObject,
  asString,
  classModifier,
  hexColor,
  knownTimeZone,
  objectsIn,
} from "../payloadValues";
import { imageUrl } from "../safeUrl";
import type {
  RichTextBlock,
  RichTextBlockElement,
  RichTextElement,
  RichTextList,
  RichTextQuote,
  RichTextSection,
} from "@slack/types";
import { DateText } from "../DateText";
import { formatSlackDate } from "../parser";
import { Fragment, type HTMLAttributes, type ReactElement, type ReactNode, useState } from "react";
import { useBlockKitConfig } from "../context";
import { Emoji } from "../emoji";
import { skinToneOf } from "../emoji/lookup";
import { HoverCard, LinkHoverCard } from "../HoverCard";
import { Link, MentionLink } from "../Link";
import { UnresolvedChannel, unresolvedChannelText } from "../Mrkdwn";
import type { BlockProps } from "../types";
import { LabeledUserMention, PrivateUser, UnavailableUsergroup } from "../UserMention";
import {
  CopyIcon,
  EyeClosedIcon,
  LinkIcon,
  LockFilledIcon,
  MessageIcon,
  TrashIcon,
  WarningIcon,
} from "../icons";
import { RestText } from "../RestText";
import { cutRichText, isJumbo, type RestItem, type RestLeaf } from "../richTextLimits";
import { ShowMore } from "../ShowMore";
import { Tooltip } from "../Tooltip";
import { CodeBlock } from "./CodeBlock";
import { inlineStyle } from "../inlineStyle";
import { drawBreaks } from "../lineBreaks";

// Builder-only/undocumented extensions to `@slack/types`' definitions.
type RichTextListExt = RichTextList & { offset?: number };
type RichTextEmojiExt = Extract<RichTextElement, { type: "emoji" }> & { skin_tone?: number };
type RichTextPreformattedExt = Extract<RichTextBlockElement, { type: "rich_text_preformatted" }> & {
  language?: string;
};
/** A colored label, e.g. `{ type: "tag", text: "In progress", color: "blue" }`. */
interface RichTextTag {
  type: "tag";
  text: string;
  color?: string;
  style?: RichTextElement["style"];
}

/** The colors of a tag, each a class in RichText.css. */
const TAG_COLORS = new Set<unknown>([
  "gray",
  "brown",
  "purple",
  "indigo",
  "blue",
  "green",
  "yellow",
  "orange",
  "red",
]);

/** A field of a Salesforce record, e.g. `{ type: "salesforce_data_field", salesforce_record_id,
 * salesforce_field_label: "Amount" }`. */
interface RichTextSalesforceDataField {
  type: "salesforce_data_field";
  salesforce_record_id: string;
  salesforce_field_label?: string;
  salesforce_include_field_label?: boolean;
  style?: RichTextElement["style"];
}

/**
 * Elements that point at something only Slack can look up: a user mentioned in a canvas, a
 * workflow, a message, a file, a canvas, a list, an app's work object or an attachment, e.g. `{ type: "canvas", file_id: "F0123456789" }`.
 */
type RichTextEntity =
  | { type: "canvas_user_mention"; user_id: string }
  | { type: "workflow_mention"; workflow_id: string; text?: string }
  | { type: "message_mention"; channel_id: string; message_ts: string }
  | { type: "file" | "canvas" | "list_record"; file_id: string; text?: string }
  | {
      type: "work_object_mention";
      entity_id: string;
      app_id?: string;
      text?: string;
      url: string;
      icon_url?: string;
    }
  | { type: "attachment_mention"; url: string; text?: string; icon_url?: string }
  | {
      type: "citation";
      url: string;
      text?: string;
      index: number;
      details?: { citation_type?: string; display_name?: string; title?: string; snippet?: string };
    };
type RichTextEntityLeaf = RichTextEntity & { style?: RichTextElement["style"] };

/**
 * Salesforce's cloud, which Slack draws before a record's field. Our own drawing, tuned against
 * Slack's pixels: six overlapping circles, as [cx, cy, r] in a 20-unit box, filled in the text
 * color.
 */
const SALESFORCE_CLOUD: [number, number, number][] = [
  [4.66, 10.85, 3.72],
  [7.39, 6.61, 3.77],
  [14.29, 8.39, 4.55],
  [14.54, 12.11, 3.33],
  [8.37, 13, 3.66],
  [10.02, 9.87, 3.5],
];

type Resolvers = ReturnType<typeof useBlockKitConfig>["resolvers"];

export interface RenderCtx {
  /** A task draws a section of only emoji at their usual size (extra/fidelity/task-card/emoji-alone). */
  smallEmoji?: boolean;
  resolvers: Resolvers;
  timeZone?: string | undefined;
  /** Highlights part of the text an element shows, which starts `from` characters into it. */
  mark?: (text: string, from: number) => ReactNode;
  /** Whether links and citations go without their card, as in the rich text input. */
  withoutLinkCards?: boolean;
}

export function RichText({ block }: BlockProps<RichTextBlock>) {
  const { resolvers, timeZone } = useBlockKitConfig();
  const ctx: RenderCtx = { resolvers, timeZone };
  return (
    <div className="sbk-rich-text">
      {renderTopLevel(asArray(block.elements) as RichTextBlockElement[], ctx)}
    </div>
  );
}

/**
 * A `rich_text` object in a heading, a container's title: its elements in the heading's own type.
 * Its sections stand after each other, a space between them, instead of each on its own line.
 */
export function InlineRichText({ value }: { value: RichTextBlock }) {
  const { resolvers, timeZone } = useBlockKitConfig();
  return (
    <span className="sbk-rich-text--inline">
      {renderTopLevel(asArray(value.elements) as RichTextBlockElement[], {
        resolvers,
        timeZone,
      }).map((node, i) => (
        <Fragment key={i}>
          {i > 0 && " "}
          {node}
        </Fragment>
      ))}
    </span>
  );
}

/**
 * A task's details or output, in a plan or a task card: a rich text block in the task's own text
 * size and color, with a direction of its own, as in Slack. A long one is cut, with a button below it.
 */
export function TaskRichText({ value }: { value: unknown }) {
  const { resolvers, timeZone } = useBlockKitConfig();
  const [expanded, setExpanded] = useState(false);
  const ctx: RenderCtx = { resolvers, timeZone, smallEmoji: true };
  const parts = objectsIn<RichTextBlockElement>(asObject<RichTextBlock>(value)?.elements).map(
    knownPart,
  );
  const { shown, rest, cut } = cutRichText(parts, (leaf) => leafText(leaf, ctx));
  return (
    <div className="sbk-rich-text sbk-task-rich-text" dir="auto">
      {renderTopLevel(cut && !expanded ? shown : parts, ctx)}
      {cut && !expanded && rest.length > 0 && (
        <div className="sbk-rest" hidden>
          {renderTopLevel(rest, ctx)}
        </div>
      )}
      {cut && (
        <div className="sbk-rich-text__section">
          <ShowMore expanded={expanded} onToggle={() => setExpanded(!expanded)} />
        </div>
      )}
    </div>
  );
}

const PART_TYPES = new Set<unknown>([
  "rich_text_section",
  "rich_text_list",
  "rich_text_quote",
  "rich_text_preformatted",
]);

/** A part of a task's text without a type we know is drawn as a section, so its text isn't lost. */
function knownPart(part: RichTextBlockElement): RichTextBlockElement {
  return PART_TYPES.has(part.type)
    ? part
    : { type: "rich_text_section", elements: part.elements as RichTextElement[] };
}

function renderTopLevel(elements: RichTextBlockElement[], ctx: RenderCtx): ReactNode[] {
  const nodes: ReactNode[] = [];
  let i = 0;
  let key = 0;
  // One with a border has a bar of its own next to that of the quote it stands in
  // (extra/rich-text/more-styles).
  const quoteText = (quote: RichTextQuote) => {
    const Tag = quote.border ? "blockquote" : "div";
    return (
      <Tag
        key={key++}
        className={quote.border ? "sbk-rich-text__quote-bordered" : "sbk-rich-text__quote-text"}
      >
        {renderSectionChildren(quote.elements, ctx)}
      </Tag>
    );
  };
  /** The quotes and bordered lists in a row up to here, not drawn yet. */
  let row: (RichTextQuote | ListGroup)[] = [];
  // Slack draws a list or a quote with `border: 1` inside a quote, and the bordered lists and the
  // quotes right before and after it join that same quote: one bar down the side, one 4px margin
  // above and below the group (extra/fidelity/rich-text-rich-text-quote/in-a-row,
  // extra/rich-text/bordered-quote-between-lists). Quotes alone, none with a border, are one each.
  const drawRow = () => {
    if (row.some((member) => member.border))
      nodes.push(
        <blockquote key={key++} className="sbk-rich-text__quote sbk-rich-text__quote--group">
          {row.map((member) =>
            "type" in member ? quoteText(member) : renderListGroup(member, ctx, key++, 0),
          )}
        </blockquote>,
      );
    else
      for (const quote of row as RichTextQuote[])
        nodes.push(
          <blockquote key={key++} className="sbk-rich-text__quote">
            {renderSectionChildren(quote.elements, ctx)}
          </blockquote>,
        );
    row = [];
  };
  while (i < elements.length) {
    const el = elements[i];
    if (!el) {
      i++;
      continue;
    }
    if (el.type === "rich_text_quote") {
      row.push(el);
      i++;
      continue;
    }
    if (el.type === "rich_text_list") {
      const run: RichTextListExt[] = [];
      while (i < elements.length && elements[i]?.type === "rich_text_list") {
        run.push(elements[i] as RichTextListExt);
        i++;
      }
      // A list without a border stands outside the quote.
      for (const group of buildListForest(run)) {
        if (group.border) {
          row.push(group);
          continue;
        }
        drawRow();
        nodes.push(renderListGroup(group, ctx, key++, 0));
      }
      continue;
    }
    drawRow();
    switch (el.type) {
      case "rich_text_section":
        nodes.push(
          <div key={key++} className="sbk-rich-text__section">
            {renderSectionChildren(el.elements, ctx, i === 0 ? "block" : "part")}
          </div>,
        );
        break;
      case "rich_text_preformatted": {
        const language = asString((el as RichTextPreformattedExt).language);
        if (language) {
          const leaves = objectsIn<RichTextElement | RestLeaf>(el.elements);
          const block = (from: (RichTextElement | RestLeaf)[]) => (
            <CodeBlock language={language} code={from.map(codeText).join("")} />
          );
          // Its colors depend on all of its code, so a cut block can't hold the rest: that is a
          // second one, for paper.
          nodes.push(
            <Fragment key={key++}>
              {leaves.some((leaf) => leaf.type === "rest") ? (
                <>
                  <div className="sbk-rest-shown">
                    {block(leaves.flatMap((leaf) => (leaf.type === "rest" ? leaf.shown : leaf)))}
                  </div>
                  <div className="sbk-rest" hidden>
                    {block(leaves.flatMap((leaf) => (leaf.type === "rest" ? leaf.elements : leaf)))}
                  </div>
                </>
              ) : (
                block(leaves)
              )}
            </Fragment>,
          );
        } else {
          const pre = (
            <pre key={key++} className="sbk-rich-text__pre">
              {renderPreformattedLines(el.elements)}
              <Tooltip label="Copy">
                <button type="button" className="sbk-rich-text__pre-copy" aria-label="Copy">
                  <CopyIcon width={20} height={20} />
                </button>
              </Tooltip>
            </pre>
          );
          // Like a bordered list, Slack draws a bordered block inside a quote
          // (extra/fidelity/rich-text-rich-text-preformatted/mixed).
          nodes.push(
            (el as RichTextPreformattedExt).border ? (
              <blockquote key={key++} className="sbk-rich-text__quote sbk-rich-text__quote--group">
                {pre}
              </blockquote>
            ) : (
              pre
            ),
          );
        }
        break;
      }
      default:
        break;
    }
    i++;
  }
  drawRow();
  return nodes;
}

/** A section renders "jumbo" 32px emoji when it consists only of emoji (and whitespace). */
function renderSectionChildren(
  value: unknown,
  ctx: RenderCtx,
  start: TextStart = "part",
): ReactNode {
  const elements = objectsIn<RichTextElement>(value);

  if (!ctx.smallEmoji && isJumbo(elements)) {
    return (
      <span className="sbk-rich-text__jumbo-emoji">
        {elements.map((el, i) => (
          <Fragment key={i}>
            {el.type === "emoji"
              ? renderLeaf(el, ctx, 32)
              : // The space between two emoji is text, as wide as the font makes it.
                el.type === "text" && typeof el.text === "string" && el.text}
          </Fragment>
        ))}
      </span>
    );
  }

  const leaves = (from: RichTextElement[], first?: TextStart): ReactNode =>
    mergeTextRuns(from).map((el: RichTextElement | RestLeaf, i) => (
      <Fragment key={i}>
        {el.type === "rest" ? (
          <RestText shown={leaves(el.shown, i === 0 ? first : undefined)}>
            {leaves(el.elements, i === 0 ? first : undefined)}
          </RestText>
        ) : (
          renderLeaf(el, ctx, 22, i === 0 ? first : undefined)
        )}
      </Fragment>
    ));
  return leaves(elements, start);
}

const USER_NOT_FOUND = "user not found";

/** Whether a mention with `from_llm` is of someone `resolvers.user` was asked for and doesn't know. */
const llmMadeUp = (el: Leaf, resolvers: Resolvers) =>
  el.type === "user" && "from_llm" in el && el.from_llm === true && resolvers.user !== undefined;

/**
 * Slack writes consecutive `text` elements with the same style as one text node ("item 2: " and
 * "this is a list item" become "item 2: this is a list item"), so they render, wrap and select as
 * one run of text.
 */
function mergeTextRuns(elements: RichTextElement[]): RichTextElement[] {
  const merged: RichTextElement[] = [];
  for (const el of elements) {
    const prev = merged[merged.length - 1];
    if (
      el.type === "text" &&
      prev?.type === "text" &&
      typeof el.text === "string" &&
      typeof prev.text === "string" &&
      JSON.stringify(prev.style ?? {}) === JSON.stringify(el.style ?? {})
    ) {
      merged[merged.length - 1] = { ...prev, text: prev.text + el.text };
    } else {
      merged.push(el);
    }
  }
  return merged;
}

const NO_MESSAGE_ACCESS =
  "You don’t have access to this message (it may be private, in a workspace you’re not a part of, or deleted)";

const CITATION_DOT = "·";

/** The zone a date is shown in: its own (extra/rich-text/more-styles), or the reader's. */
const zoneOf = (date: object, { timeZone }: RenderCtx) =>
  ("timezone" in date && knownTimeZone(date.timezone)) || timeZone;

/**
 * The text {@link renderLeaf} shows for an element, and so what counts as a table cell's text. A
 * user or user group no resolver names shows none, only the outline of a name, and neither does an
 * emoji, which is an image.
 */
export function leafText(el: Leaf, ctx: RenderCtx): string {
  const { resolvers } = ctx;
  switch (el.type) {
    case "text":
    case "tag":
      return asString(el.text) ?? "";
    case "link":
    case "work_object_mention":
    case "attachment_mention":
      return asString(el.text) || asString(el.url) || "";
    case "user":
    case "canvas_user_mention": {
      const name = resolvers.user?.(el.user_id);
      return name ? `@${name}` : llmMadeUp(el, resolvers) ? USER_NOT_FOUND : "";
    }
    case "usergroup": {
      const name = resolvers.usergroup?.(el.usergroup_id);
      return name ? `@${name}` : "";
    }
    case "channel": {
      const name = resolvers.channel?.(el.channel_id);
      return name ? `#${name}` : unresolvedChannelText(asString(el.channel_id) ?? "");
    }
    case "broadcast":
      return `@${asString(el.range) ?? ""}`;
    case "date":
      // An invalid timestamp formats as "", and Slack shows the fallback instead.
      return (
        formatSlackDate(el.timestamp, el.format, { timeZone: zoneOf(el, ctx) }) ||
        (asString(el.fallback) ?? "")
      );
    case "color":
      return asString(el.value) ?? "";
    case "salesforce_data_field":
      return "Record was deleted";
    case "workflow_mention":
      return "Deleted workflow";
    case "message_mention":
      return "Private message";
    case "file":
      return "Hidden file";
    case "canvas":
      return "Private canvas";
    case "list_record":
      return "Private list";
    case "citation": {
      const index = citationIndex(el.index);
      const kind = citationKind(el);
      if (kind === "external" || kind === "message") return index;
      const name = citationName(el.details) || asString(el.text) || asString(el.url) || "";
      return `${index}${CITATION_DOT}${kind === "memory" ? " Memory" : name}`;
    }
    default:
      return "";
  }
}

/** Any inline element of a section. */
export type Leaf = RichTextElement | RichTextTag | RichTextSalesforceDataField | RichTextEntityLeaf;

/** One inline element of a section, styled. The rich text input's editor draws its initial value
 * with it too. */
export function renderLeaf(
  el: Leaf,
  ctx: RenderCtx,
  emojiSize: number,
  start?: TextStart,
): ReactNode {
  let content: ReactNode;
  const shown = leafText(el, ctx);
  const label = ctx.mark ? ctx.mark(shown, 0) : shown;
  switch (el.type) {
    case "text":
      if (typeof el.text !== "string") return null;
      content = renderTextWithBreaks(el.text, start);
      break;
    case "link": {
      // `truncated` makes it a chip whose text alone is the link (extra/rich-text/more-styles), as an
      // address in a markdown block. An editor keeps it a link that can be typed in.
      const chip = "truncated" in el && el.truncated === true && !ctx.withoutLinkCards;
      content = (
        <Link
          className={chip ? "sbk-link sbk-rich-text__entity-link" : "sbk-link"}
          href={el.url}
          target="_blank"
          rel="noopener noreferrer"
        >
          {label}
        </Link>
      );
      if (!ctx.withoutLinkCards) content = <LinkHoverCard url={el.url}>{content}</LinkHoverCard>;
      if (chip)
        content = (
          <span className="sbk-rich-text__slug sbk-rich-text__slug--url">
            <LinkIcon />
            {content}
          </span>
        );
      break;
    }
    case "emoji": {
      const emoji = el as RichTextEmojiExt;
      if (typeof emoji.name !== "string") return null;
      content = (
        <Emoji
          name={emoji.name}
          skinTone={emoji.skin_tone ?? skinToneOf(emoji.unicode)}
          size={emojiSize}
        />
      );
      break;
    }
    case "user": {
      const name = ctx.resolvers.user?.(el.user_id);
      content = name ? (
        <LabeledUserMention id={el.user_id} name={name} label={label} />
      ) : llmMadeUp(el, ctx.resolvers) ? (
        <span role="note" className="sbk-mention--not-found">
          {" "}
          <WarningIcon />
          {label}
        </span>
      ) : (
        <PrivateUser id={el.user_id} />
      );
      break;
    }
    // extra/fidelity/rich-text-canvas-user-mention: drawn like a user mention.
    case "canvas_user_mention": {
      const name = ctx.resolvers.user?.(el.user_id);
      content = name ? (
        <LabeledUserMention id={el.user_id} name={name} label={label} />
      ) : (
        <PrivateUser id={el.user_id} />
      );
      break;
    }
    case "usergroup": {
      const name = ctx.resolvers.usergroup?.(el.usergroup_id);
      content = name ? (
        <MentionLink type="usergroup" id={el.usergroup_id}>
          {label}
        </MentionLink>
      ) : (
        <UnavailableUsergroup />
      );
      break;
    }
    case "channel": {
      const name = ctx.resolvers.channel?.(el.channel_id);
      content = name ? (
        <MentionLink type="channel" id={el.channel_id}>
          {label}
        </MentionLink>
      ) : (
        <UnresolvedChannel id={asString(el.channel_id) ?? ""} label={label} />
      );
      break;
    }
    case "broadcast":
      content = <span className="sbk-mention--broadcast">{label}</span>;
      break;
    case "date":
      content = (
        <DateText
          timestamp={el.timestamp}
          format={el.format}
          fallback={asString(el.fallback)}
          url={el.url}
          timeZone={zoneOf(el, ctx)}
        />
      );
      break;
    case "color":
      // Payloads are untyped JSON: a value that isn't a string has nothing to print.
      if (typeof el.value !== "string") return null;
      content = (
        <Fragment>
          {label}
          <span
            className="sbk-rich-text__color-swatch"
            {...inlineStyle(hexColor(el.value) ? { background: el.value } : undefined)}
            aria-label={el.value}
          />
        </Fragment>
      );
      break;
    // extra/fidelity/rich-text-team/default: Slack draws nothing for a team it can't look up, and
    // a renderer outside Slack can look none up.
    case "team":
      return null;
    case "tag":
      // extra/rich-text/tag-colors: a pill with its text's styles inside it, plain without a color. A
      // color Slack doesn't have is drawn plain too, which isn't recorded.
      return (
        <span
          className={
            TAG_COLORS.has(el.color)
              ? `sbk-rich-text__tag sbk-rich-text__tag--${el.color}`
              : "sbk-rich-text__tag"
          }
        >
          {applyStyle(label, el.style)}
        </span>
      );
    case "salesforce_data_field":
      // extra/fidelity/rich-text-salesforce-data-field/default: a renderer outside Slack can't
      // read the record, so the field shows as Slack shows a record it can't reach, a greyed
      // mention-blue pill with Salesforce's cloud and "Record was deleted".
      content = (
        <span
          className="sbk-rich-text__salesforce sbk-rich-text__salesforce--disabled"
          data-id={el.salesforce_record_id}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <g fill="currentColor">
              {SALESFORCE_CLOUD.map(([cx, cy, r]) => (
                <circle key={`${cx},${cy}`} cx={cx} cy={cy} r={r} />
              ))}
            </g>
          </svg>
          {label}
        </span>
      );
      break;
    // extra/fidelity/rich-text-{workflow-mention,message-mention,file,canvas,list-record}/default: Slack
    // can't look these up for the Builder's preview either, and shows what it shows a person
    // without access, whatever text the payload gives.
    case "workflow_mention":
      content = <Slug icon={<TrashIcon />} label={label} disabled />;
      break;
    // Hovered, Slack's message mention says why it can't show the message, in a hover card like a
    // private channel's but with 12px padding, from the mention's left edge (default@hover-entity-1).
    case "message_mention":
      content = (
        <HoverCard align="start" className="sbk-hover-card--message" content={NO_MESSAGE_ACCESS}>
          <Slug icon={<MessageIcon />} label={label} disabled />
        </HoverCard>
      );
      break;
    case "file":
      content = <Slug icon={<EyeClosedIcon />} label={label} disabled />;
      break;
    case "canvas":
      content = <Slug icon={<LockFilledIcon />} label={label} />;
      break;
    case "list_record":
      content = <Slug icon={<LockFilledIcon />} label={label} />;
      break;
    // extra/fidelity/rich-text-work-object-mention/default: the payload's text, linked, behind its
    // `icon_url` (extra/rich-text/mention-details) or the app's icon from resolvers.app. Without
    // either Slack shows its default app icon, an image we can't use, so the icon is a square in the
    // color of a message's placeholder avatar.
    case "work_object_mention":
      content = (
        <EntityLink
          url={el.url}
          iconUrl={
            imageUrl(el.icon_url) ??
            (el.app_id ? imageUrl(ctx.resolvers.app?.(el.app_id)?.iconUrl) : undefined)
          }
          label={label}
        />
      );
      break;
    // extra/fidelity/rich-text-attachment-mention/default: a plain link, underlined since December
    // 2026. With an `icon_url` it looks like a work object (extra/rich-text/mention-details).
    case "attachment_mention": {
      const iconUrl = imageUrl(el.icon_url);
      content = iconUrl ? (
        <EntityLink url={el.url} iconUrl={iconUrl} label={label} />
      ) : (
        <Link className="sbk-link" href={el.url} target="_blank" rel="noopener noreferrer">
          {label}
        </Link>
      );
      break;
    }
    // extra/fidelity/rich-text-citation/default: Slack's citation chip, "1 · 🔗 example.com",
    // linked to the source.
    case "citation": {
      content = <Citation citation={el} shown={shown} ctx={ctx} />;
      break;
    }
    default:
      content = null;
  }

  return applyStyle(content, el.style);
}

/**
 * A citation's chip, linked to its source. A web page's is "1 · 🔗 example.com"
 * (extra/fidelity/rich-text-citation/default), an app's has its icon after the number, a message's only
 * the number, and a memory's "4 · Memory" (types). `shown` is its {@link leafText}.
 */
function Citation({
  citation,
  shown,
  ctx,
}: {
  citation: Extract<Leaf, { type: "citation" }>;
  shown: string;
  ctx: RenderCtx;
}) {
  const { url, details, text } = citation;
  const [unavailable, setUnavailable] = useState(false);
  const kind = citationKind(citation);
  // The index is bold and an icon can follow the dot, so each part is marked by itself.
  const dot = shown.indexOf(CITATION_DOT);
  const at = dot === -1 ? shown.length : dot;
  const part = (from: number, to?: number) =>
    ctx.mark ? ctx.mark(shown.slice(from, to), from) : shown.slice(from, to);
  const link = (contents: ReactNode, describedBy?: string) => (
    <Link
      className={`sbk-link sbk-rich-text__citation${unavailable ? " sbk-rich-text__citation--unavailable" : ""}`}
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      {...(describedBy && { "aria-describedby": describedBy })}
    >
      <span
        className={`sbk-rich-text__citation-contents${kind === "message" ? " sbk-rich-text__citation-contents--message" : ""}`}
      >
        <b>{part(0, at)}</b>
        {contents}
      </span>
    </Link>
  );

  if (kind === "message") {
    // Slack looks the message up under the pointer. A renderer outside Slack can't, so like a message
    // mention it is one the viewer can't open (types@hover-link-2), and stays so (@hover-link-3).
    const chip = (describedBy?: string) =>
      link(
        unavailable && (
          // Moved up a little, to where Slack's is on a sharp screen. RichText.css moves it for an
          // ordinary one.
          <TrashIcon
            viewBox="0 0.04 20 20"
            role="img"
            aria-hidden={undefined}
            aria-label="Deleted message"
          />
        ),
        describedBy,
      );
    if (ctx.withoutLinkCards) return chip();
    return (
      <HoverCard align="start" className="sbk-hover-card--message" content={NO_MESSAGE_ACCESS}>
        {(describedBy) => (
          <span onMouseEnter={() => setUnavailable(true)}>{chip(describedBy)}</span>
        )}
      </HoverCard>
    );
  }
  if (kind === "memory")
    // Slack draws it inside a button of its own, with 4px on either side.
    return (
      <span className="sbk-rich-text__citation-memory">
        <span>{link(part(at))}</span>
      </span>
    );

  const given = asObject<Record<string, unknown>>(details);
  const contents =
    kind === "external" ? (
      <>
        <img src={imageUrl(given?.app_icon_url)} alt={asString(given?.app_name) ?? ""} />
        <span className="sbk-visually-hidden">
          {[asString(text), hostOf(url)].filter(Boolean).join(" ")}
        </span>
      </>
    ) : (
      <>
        {part(at, at + CITATION_DOT.length)}
        <LinkIcon />
        {part(at + CITATION_DOT.length)}
      </>
    );
  // Without a title or a snippet Slack shows no card of a web page (cards).
  const title = asString(kind === "external" ? text : given?.title);
  const snippet = kind === "external" ? undefined : asString(given?.snippet);
  if (ctx.withoutLinkCards || !title || (kind === "web" && !snippet)) return link(contents);
  return (
    <CitationHoverCard
      title={title}
      source={hostOf(url) ?? asString(given?.display_name)}
      snippet={snippet}
    >
      {(describedBy) => link(contents, describedBy)}
    </CitationHoverCard>
  );
}

/**
 * A citation with Slack's card: the source's title, the host of its link and its snippet, as typed. Its
 * times and its room above were measured in Block Kit Builder on 25 December 2026. Like the card of a
 * link it follows only the pointer, not the keyboard focus (default@focus-link-1).
 */
function CitationHoverCard({
  title,
  source,
  snippet,
  children,
}: {
  title: string;
  source: string | undefined;
  snippet: string | undefined;
  /** Draws the link, which the open card describes. */
  children: (describedBy?: string) => ReactElement;
}) {
  return (
    <HoverCard
      className="sbk-citation-card"
      showDelay={350}
      hideDelay={250}
      topEdge={10}
      content={
        <>
          <b className="sbk-citation-card__title">{title}</b>
          <span className="sbk-citation-card__source">{source}</span>
          {snippet && <span className="sbk-citation-card__snippet">{snippet}</span>}
        </>
      }
    >
      {(describedBy) => <span>{children(describedBy)}</span>}
    </HoverCard>
  );
}

/** The host of a full address. */
function hostOf(url: unknown): string | undefined {
  try {
    return new URL(String(url)).hostname || undefined;
  } catch {
    return undefined;
  }
}

/** The number a citation shows, or nothing for a value that has none. */
const citationIndex = (index: unknown) =>
  typeof index === "object" ? "" : String(index ?? "").trim();

/**
 * What a citation cites. An app without an icon to load, a message without a number (all its chip
 * would show), or anything unknown, is drawn as a web page.
 */
function citationKind(citation: {
  details?: unknown;
  index?: unknown;
}): "web" | "external" | "message" | "memory" {
  const given = asObject<Record<string, unknown>>(citation.details);
  const kind = given?.citation_type;
  if (kind === "external") return imageUrl(given?.app_icon_url) ? kind : "web";
  if (kind === "message") return citationIndex(citation.index) ? kind : "web";
  return kind === "memory" ? kind : "web";
}

/**
 * A web citation's display name. Only `web` details carry one; the others (file, message, external,
 * memory) fall back to the citation's text.
 */
function citationName(details: unknown): string | undefined {
  return details && typeof details === "object" && "display_name" in details
    ? asString(details.display_name)
    : undefined;
}

/**
 * Slack's `p-rich_text_slug`: an entity as an inline pill, its icon before its label. A greyed out
 * (`--disabled`) one is something the viewer can't open. Other props (a HoverCard's handlers) go to
 * its span.
 */
function Slug({
  icon,
  label,
  disabled,
  ...rest
}: { icon: ReactNode; label: ReactNode; disabled?: boolean } & HTMLAttributes<HTMLSpanElement>) {
  return (
    <span
      {...rest}
      className={
        disabled ? "sbk-rich-text__slug sbk-rich-text__slug--disabled" : "sbk-rich-text__slug"
      }
    >
      {icon}
      <span>{label}</span>
    </span>
  );
}

/** A work object or an attachment: a linked pill behind an icon, or a square without one. */
function EntityLink({
  url,
  iconUrl,
  label,
}: {
  url: string;
  iconUrl: string | undefined;
  label: ReactNode;
}) {
  return (
    <Link
      className="sbk-link sbk-rich-text__entity-link"
      href={url}
      target="_blank"
      rel="noopener noreferrer"
    >
      <Slug
        icon={
          iconUrl ? (
            <img className="sbk-rich-text__slug-app" src={imageUrl(iconUrl)} alt="" />
          ) : (
            <span className="sbk-rich-text__slug-app" aria-hidden="true" />
          )
        }
        label={label}
      />
    </Link>
  );
}

/** `content` in the styles of its element, as a section draws them. A table cell uses it too. */
export function applyStyle(
  content: ReactNode,
  style: RichTextElement["style"] | undefined,
): ReactNode {
  // Payloads are untyped JSON: a string has a `bold` and a `strike` of its own, its methods.
  if (!style || typeof style !== "object") return content;
  let node = content;
  if (style.underline) node = <u>{node}</u>;
  if (style.strike) node = <s>{node}</s>;
  if (style.italic) node = <i>{node}</i>;
  if (style.bold) node = <b>{node}</b>;
  if (style.code) node = <code className="sbk-mrkdwn__code">{node}</code>;
  if ("client_highlight" in style && style.client_highlight)
    node = <span className="sbk-rich-text__highlight">{node}</span>;
  return node;
}

/** Where a text starts: as the first of its block, or of a later part of it. */
export type TextStart = "block" | "part";

/**
 * A text with its line breaks drawn ({@link drawBreaks}). Slack leaves them out at the very start of a
 * block or a table's cell; one at the start of a later section leaves a gap.
 */
export function renderTextWithBreaks(value: string, start?: TextStart): ReactNode {
  const text = start === "block" ? value.replace(/^\n+/, "") : value;
  return text
    .split(/(\n+)/)
    .map((part, i, parts) => (
      <Fragment key={i}>
        {i % 2 === 0
          ? part
          : drawBreaks(part, { opens: start === "part" && i === 1 && parts[0] === "" })}
      </Fragment>
    ));
}

type PreformattedLeaf = Extract<RichTextElement, { type: "text" | "link" }> | RestLeaf;

const codeText = (leaf: RichTextElement | RestLeaf): string =>
  leaf.type === "text"
    ? (asString(leaf.text) ?? "")
    : leaf.type === "link"
      ? asString(leaf.text) || asString(leaf.url) || ""
      : "";

/**
 * Preformatted blocks (without a `language`) wrap long lines normally, and — unlike a regular
 * rich_text section — a `\n` here is a literal hard break: `white-space: pre-wrap` on the `<pre>`
 * already renders each one as a real line, so a `\n\n` run naturally produces one full blank line
 * rather than the compact spacer used elsewhere. That means the raw text can be rendered as-is,
 * with no custom newline splitting.
 */
function renderPreformattedLines(value: unknown): ReactNode {
  return objectsIn<PreformattedLeaf>(value).map((el, i) => {
    if (el.type === "rest")
      return (
        <RestText key={i} shown={renderPreformattedLines(el.shown)}>
          {renderPreformattedLines(el.elements)}
        </RestText>
      );
    if (el.type === "link") {
      return (
        <Fragment key={i}>
          {applyStyle(
            <LinkHoverCard url={el.url}>
              <Link className="sbk-link" href={el.url} target="_blank" rel="noopener noreferrer">
                {asString(el.text) || asString(el.url)}
              </Link>
            </LinkHoverCard>,
            el.style,
          )}
        </Fragment>
      );
    }
    return <Fragment key={i}>{applyStyle(asString(el.text), el.style)}</Fragment>;
  });
}

// --- List grouping/nesting -------------------------------------------------
//
// Slack merges consecutive `rich_text_list` blocks into one continuous outline: a block whose
// `indent` is deeper than the running list nests inside the last item of that list, and a block
// whose `indent`/`style` matches the current list at that depth continues it (this is how the
// Builder renders e.g. an ordered list, an indented bullet aside, then more of the ordered list,
// as a single properly nested <ol>/<ul> tree). A bordered list and one without a border stay apart.

interface ListItem {
  section: RestItem;
  children: ListGroup[];
}

interface ListGroup {
  style: "bullet" | "ordered";
  indent: number;
  border?: number;
  startValue?: number;
  items: ListItem[];
}

/**
 * The deepest `indent` a list nests at. Only a deeper indent nests, so this bounds the depth; a
 * payload can staircase thousands of indents, which would overflow the stack while rendering.
 */
const MAX_INDENT = 31;

function buildListForest(run: RichTextListExt[]): ListGroup[] {
  const forest: ListGroup[] = [];
  const stack: ListGroup[] = [];

  for (const block of run) {
    const indent = Math.min(block.indent ?? 0, MAX_INDENT);
    while (stack.length > 0 && (stack[stack.length - 1] as ListGroup).indent > indent) {
      stack.pop();
    }
    let top = stack[stack.length - 1];

    // A list that continues the one before it keeps counting; Slack ignores its offset there. Since
    // December 2026 an outermost list only continues one that has a border as it does, or has none
    // as it does (extra/fidelity/rich-text-rich-text-list/many-items numbers its last list 3, from
    // its offset, after ten bordered items). A nested list's border makes no difference.
    const sameBorder = stack.length > 1 || !!top?.border === !!block.border;
    if (top && top.indent === indent && top.style === block.style && sameBorder) {
      for (const section of objectsIn<RichTextSection>(block.elements))
        top.items.push({ section, children: [] });
      continue;
    }

    if (top && top.indent === indent) {
      // Same depth, different style or border: end the current list and start a fresh one alongside it.
      stack.pop();
      top = stack[stack.length - 1];
    }

    const group: ListGroup = {
      style: block.style,
      indent,
      border: block.border,
      startValue: block.style === "ordered" ? (block.offset ?? 0) + 1 : undefined,
      items: objectsIn<RichTextSection>(block.elements).map((section) => ({
        section,
        children: [],
      })),
    };

    if (top && top.indent < indent) {
      const parentItem = top.items[top.items.length - 1];
      if (parentItem) parentItem.children.push(group);
      else forest.push(group);
    } else {
      forest.push(group);
    }
    stack.push(group);
  }

  return forest;
}

/** Ordered lists count in the browser's markers; bullets are our own drawings, in CSS. */
const ORDERED_MARKERS = ["decimal", "lower-alpha", "lower-roman"];

function renderListGroup(group: ListGroup, ctx: RenderCtx, key: number, depth: number): ReactNode {
  const Tag = group.style === "ordered" ? "ol" : "ul";
  const ordered = group.style === "ordered";
  const className = `sbk-rich-list sbk-rich-list--${classModifier(group.style) ?? "bullet"}${group.border ? " sbk-rich-list--bordered" : ""}`;
  // Behind Show more: nothing of the list shows, so neither does its number, bullet or space.
  const hidden = group.items.length > 0 && group.items.every((item) => item.section.hidden);

  return (
    <Tag
      key={key}
      className={hidden ? `${className} sbk-rest` : className}
      hidden={hidden || undefined}
      start={group.startValue}
      data-indent={ordered ? undefined : group.indent}
      {...inlineStyle(ordered ? { listStyleType: ORDERED_MARKERS[depth % 3] } : undefined)}
    >
      {group.items.map((item, i) => (
        <li
          key={i}
          className={`sbk-rich-list__item${item.section.hidden ? " sbk-rest" : ""}`}
          hidden={item.section.hidden}
        >
          {renderSectionChildren(item.section.elements, ctx)}
          {item.children.map((child, j) => renderListGroup(child, ctx, j, depth + 1))}
        </li>
      ))}
    </Tag>
  );
}
