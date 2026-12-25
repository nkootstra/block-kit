import { type InlineNode, type MrkdwnNode, parse, type ParseOptions } from "./parser";
import { Fragment, type ReactNode } from "react";
import { useBlockKitConfig } from "./context";
import type { DrawnNode } from "./textLimits";
import { DateText } from "./DateText";
import { Emoji } from "./emoji";
import { drawLines, drawTypedEmoji, isOwnUrl } from "./emoji/EmojiText";
import { isEmojiIn } from "./emoji/lookup";
import { LockFilledIcon } from "./icons";
import { trimBreaks } from "./lineBreaks";
import { HoverCard, LinkHoverCard } from "./HoverCard";
import { Link, MentionLink } from "./Link";
import { RestText } from "./RestText";
import { UnavailableUsergroup, UserMention } from "./UserMention";

export interface MrkdwnProps {
  text: string;
  /** Slack's `verbatim` flag. When false (the default), bare URLs are linked. */
  verbatim?: boolean;
  /** Pixel size for emoji images. Defaults to 22 (Slack's inline size at 15px text). */
  emojiSize?: number;
}

/** How text is drawn. */
interface TextStyle {
  /** The size of emoji. */
  size: number;
  /** Whether emoji typed as characters are images too. */
  typed: boolean;
  /** In a quote an empty line is as high as any other (extra/section/blank-lines-blocks). */
  quoted?: boolean;
}

/** Renders a Slack mrkdwn string. */
export function Mrkdwn(props: MrkdwnProps) {
  return <MrkdwnSpan {...props} />;
}

/**
 * {@link Mrkdwn} with what only `Text` and a confirm dialog set: a `dir` for its span, whether emoji
 * typed as characters are images, and `formatting` off for a dialog (ParseOptions). `nodes` are those
 * of the text when an attachment cuts it.
 */
export function MrkdwnSpan({
  text,
  verbatim = false,
  emojiSize = 22,
  typedEmoji = true,
  dir,
  formatting,
  nodes,
}: MrkdwnProps & {
  typedEmoji?: boolean;
  dir?: "auto";
  formatting?: boolean;
  nodes?: DrawnNode[];
}) {
  const { resolvers, timeZone, emoji } = useBlockKitConfig();
  if (typeof text !== "string") return null;
  const drawn =
    nodes ?? parseToDraw(text, { verbatim, formatting, isEmoji: isEmojiIn(emoji.custom) });
  return (
    <span className="sbk-mrkdwn" dir={dir}>
      {renderNodes(drawn, resolvers, timeZone, { size: emojiSize, typed: typedEmoji })}
    </span>
  );
}

/**
 * The nodes of a mrkdwn text, without the line breaks at its start and end, which Slack leaves out
 * (extra/section/blank-lines-edges).
 */
export function parseToDraw(text: string, options: ParseOptions): MrkdwnNode[] {
  return parse(trimBreaks(text.replaceAll("\r\n", "\n")), options).children;
}

function renderNodes(
  nodes: DrawnNode[],
  resolvers: ReturnType<typeof useBlockKitConfig>["resolvers"],
  timeZone: string | undefined,
  style: TextStyle,
): ReactNode[] {
  return nodes.map((node, i) => (
    <Fragment key={i}>{renderNode(node, resolvers, timeZone, style)}</Fragment>
  ));
}

/** Slack straightens curly quotes in code (extra/section/url-ends). */
const straightQuotes = (code: string) => code.replace(/[“”]/g, '"');

/** Code keeps every space, so the line break an unknown `<!name>` can hold has to become one. */
const onOneLine = (code: string) => straightQuotes(code).replace(/\r?\n/g, " ");

function renderNode(
  node: DrawnNode,
  resolvers: ReturnType<typeof useBlockKitConfig>["resolvers"],
  timeZone: string | undefined,
  style: TextStyle,
): ReactNode {
  const renderCode = (parts: DrawnNode[], draw: (code: string) => string): ReactNode[] =>
    parts.map((part, i) => (
      <Fragment key={i}>
        {part.type === "text" ? (
          draw(part.value)
        ) : part.type === "rest" ? (
          <RestText shown={part.shown && draw(part.shown.value)}>
            {renderCode(part.children, draw)}
          </RestText>
        ) : (
          renderNode(part, resolvers, timeZone, style)
        )}
      </Fragment>
    ));

  switch (node.type) {
    case "rest":
      return (
        <RestText shown={node.shown && renderText(node.shown.value, style)}>
          {renderNodes(node.children, resolvers, timeZone, style)}
        </RestText>
      );
    case "text":
      return renderText(node.value, style);
    case "bold":
      return <b>{renderNodes(node.children, resolvers, timeZone, style)}</b>;
    case "italic":
      return <i>{renderNodes(node.children, resolvers, timeZone, style)}</i>;
    case "strike":
      return <s>{renderNodes(node.children, resolvers, timeZone, style)}</s>;
    case "code":
      return (
        <code className={`sbk-mrkdwn__code${node.isCommand ? " sbk-mrkdwn__code--command" : ""}`}>
          {node.children ? renderCode(node.children, onOneLine) : onOneLine(node.value)}
        </code>
      );
    case "preformatted":
      return (
        <pre className="sbk-mrkdwn__pre">
          {node.children ? renderCode(node.children, straightQuotes) : straightQuotes(node.value)}
        </pre>
      );
    case "quote":
      return (
        <blockquote className="sbk-mrkdwn__quote">
          {renderNodes(node.children, resolvers, timeZone, { ...style, quoted: true })}
        </blockquote>
      );
    case "link": {
      const label = node.children?.[0];
      return (
        <LinkHoverCard url={node.url} whenDropped>
          <Link className="sbk-link" href={node.url} target="_blank" rel="noopener noreferrer">
            {label?.type === "text" && isOwnUrl(label.value, node.url)
              ? label.value
              : node.children
                ? renderNodes(node.children, resolvers, timeZone, style)
                : node.url}
          </Link>
        </LinkHoverCard>
      );
    }
    case "user": {
      const name = resolvers.user?.(node.id);
      // Unresolved, Slack draws "@U123" in a bare `c-member_slug` span that takes the surrounding
      // text's colour and weight: no pill, no hover, but its own element and text run.
      return name ? (
        <UserMention id={node.id} name={name} />
      ) : (
        <span className="sbk-mrkdwn__member">{`@${node.id}`}</span>
      );
    }
    case "usergroup": {
      // The Builder shows an empty outline for subteam mentions it can't resolve, even
      // when the message carries a `|label` fallback — the label is ignored for display.
      const name = resolvers.usergroup?.(node.id);
      return name ? (
        <MentionLink type="usergroup" id={node.id}>
          {`@${name}`}
        </MentionLink>
      ) : (
        <UnavailableUsergroup />
      );
    }
    case "channel": {
      const name = resolvers.channel?.(node.id) ?? node.label;
      return name ? (
        <MentionLink type="channel" id={node.id}>
          {`#${name}`}
        </MentionLink>
      ) : (
        <UnresolvedChannel id={node.id} />
      );
    }
    case "broadcast":
      return <span className="sbk-mention--broadcast">{`@${node.range}`}</span>;
    case "date":
      return (
        <DateText
          timestamp={node.timestamp}
          format={node.format}
          fallback={node.fallback}
          url={node.url}
          timeZone={timeZone}
        />
      );
    case "emoji":
      return <Emoji name={node.name} skinTone={node.skinTone} size={style.size} />;
  }
}

/**
 * The text a mention or a date takes in a cut text. A date counts as its fallback: what it shows
 * depends on the reader's zone, and a server has to cut at the same place.
 */
export function nameOf(
  node: InlineNode,
  resolvers: ReturnType<typeof useBlockKitConfig>["resolvers"],
): string {
  switch (node.type) {
    case "user":
      return `@${resolvers.user?.(node.id) ?? node.id}`;
    case "usergroup":
      return `@${resolvers.usergroup?.(node.id) ?? ""}`;
    case "channel": {
      const name = resolvers.channel?.(node.id) ?? node.label;
      return name ? `#${name}` : unresolvedChannelText(node.id);
    }
    case "broadcast":
      return `@${node.range}`;
    case "date":
      return node.fallback || node.format;
    default:
      return "";
  }
}

/**
 * A channel mention no resolver names. Slack's ids are nine characters or more; a shorter one
 * isn't a channel Slack could look up, so it shows the raw `#id` as text in a span of its own,
 * and only a real-looking id gets the locked pill (extra/fidelity/mrkdwn-channel/mixed).
 */
export function UnresolvedChannel({
  id,
  label = unresolvedChannelText(id),
}: {
  id: string;
  /** The same text, partly highlighted. */
  label?: ReactNode;
}) {
  return looksLikeChannel(id) ? (
    <PrivateChannel label={label} />
  ) : (
    <span className="sbk-mention--raw">{label}</span>
  );
}

const looksLikeChannel = (id: string) => id.length >= 9;

/** What {@link UnresolvedChannel} shows. */
export function unresolvedChannelText(id: string): string {
  return looksLikeChannel(id) ? PRIVATE_CHANNEL : `#${id}`;
}

const PRIVATE_CHANNEL = "Private channel";

/**
 * A channel mention no resolver names: Slack's `c-missing_channel--private` pill, with a hover card
 * saying why its name isn't shown (extra/fidelity/rich-text-channel/mixed@hover-mention-1).
 */
export function PrivateChannel({ label = PRIVATE_CHANNEL }: { label?: ReactNode }) {
  return (
    <HoverCard
      className="sbk-hover-card--channel"
      content="You don’t have access to this channel (ex. it’s private or in a workspace you’re not a part of), so its name isn’t shown"
    >
      <span className="sbk-mention--private">
        <LockFilledIcon className="sbk-mention__lock-icon" focusable="false" />
        {label}
      </span>
    </HoverCard>
  );
}

function renderText(value: string, style: TextStyle): ReactNode {
  const draw = (line: string) => (style.typed ? drawTypedEmoji(line, style.size) : line);
  if (!style.quoted) return drawLines(value, draw);
  return value.split("\n").map((line, i) => (
    <Fragment key={i}>
      {i > 0 && <br />}
      {draw(line)}
    </Fragment>
  ));
}

export type { InlineNode };
