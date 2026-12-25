import type { MarkdownBlock } from "@slack/types";
import type {
  Blockquote,
  Code,
  Heading,
  InlineCode,
  Link,
  List,
  Nodes,
  ListItem,
  Paragraph,
  PhrasingContent,
  RootContent,
  Table,
  TableCell,
  TableRow,
  Text,
} from "mdast";
import { Fragment, type ReactNode, useContext, useRef } from "react";
import { TableActions } from "../data/HoverActions";
import { NumberText } from "../data/NumberText";
import { CheckboxIcon, LinkIcon } from "../icons";
import { drawEmoji, drawTypedEmoji, EMOJI_SIZE } from "../emoji/EmojiText";
import { splitTypedEmoji } from "../emoji/typed";
// mdast has its own `Link` type.
import { Link as TextLink } from "../Link";
import type { BlockProps } from "../types";
import { asString } from "../payloadValues";
import { CodeBlock } from "./CodeBlock";
import { MarkdownBudget } from "./markdownBudget";
import { parseMarkdown, tableSource } from "./markdownParse";
import { shortUrl } from "./shortUrl";
import { LinkHoverCard } from "../HoverCard";

/**
 * Renders the (Builder-only) `markdown` block: a GitHub-flavored-markdown string that the Builder
 * converts into a run of the same building blocks used elsewhere (headers, dividers, rich-text-like
 * paragraphs, code snippets, tables). We parse with `mdast-util-from-markdown` + GFM and reuse those
 * blocks' own CSS classes so the two stay visually identical.
 */
export function Markdown({ block }: BlockProps<MarkdownBlock>) {
  const payload = useContext(MarkdownBudget);
  const tree = parseMarkdown(
    asString(block.text) ?? "",
    payload?.over.has(block) ?? false,
    payload?.slash,
  );
  return <div className="sbk-markdown">{renderBlocks(tree.children)}</div>;
}

const HEADING_TAGS = { 1: "h1", 2: "h2", 3: "h3" } as const;

function renderBlocks(children: RootContent[]): ReactNode[] {
  const nodes: ReactNode[] = [];
  let i = 0;
  let key = 0;

  while (i < children.length) {
    const node = children[i];
    if (!node) {
      i++;
      continue;
    }

    if (node.type === "paragraph") {
      const run: Paragraph[] = [];
      while (i < children.length && children[i]?.type === "paragraph") {
        run.push(children[i] as Paragraph);
        i++;
      }
      // Like a list, the block's last paragraph has no break after it.
      const last = i === children.length;
      nodes.push(
        <div key={key++} className="sbk-markdown__section">
          {run.map((p, j) => (
            <Fragment key={j}>
              {renderInline(p.children)}
              {!(last && j === run.length - 1) && <span className="sbk-rich-text__br" />}
            </Fragment>
          ))}
        </div>,
      );
      continue;
    }

    switch (node.type) {
      case "heading": {
        const heading = node as Heading;
        const depth = Math.min(heading.depth, 4);
        const Tag = HEADING_TAGS[depth as 1 | 2 | 3] ?? "h4";
        const level = depth >= 3 ? 3 : depth;
        // Slack turns it into a header block, whose text has no bold, code or link, only emoji. Only in
        // a quote it keeps those (extra/fidelity/markdown/heading-marks).
        const text = plainText(heading);
        if (text.trim())
          nodes.push(
            <Tag key={key++} className={`sbk-header sbk-header--level-${level}`}>
              <span className="sbk-plain-text" dir="auto">
                {drawEmoji(text, EMOJI_SIZE, (value) => renderSoftBreaks(value, keepSpaces))}
              </span>
            </Tag>,
          );
        break;
      }
      case "thematicBreak":
        nodes.push(<hr key={key++} className="sbk-divider" />);
        break;
      case "code":
        nodes.push(renderCode(node as Code, key++));
        break;
      case "blockquote":
        nodes.push(renderQuote(node as Blockquote, key++));
        break;
      case "list":
        nodes.push(renderList(node as List, key++, 0));
        break;
      case "table":
        nodes.push(renderTable(node as Table, key++));
        break;
      default:
        break;
    }
    // Slack separates a list, quote or code snippet from whatever follows it with the same 8px
    // paragraph break a paragraph ends with (extra/fidelity/markdown/mixed); the last node gets none
    // (catalog/markdown/inline-styles, catalog/markdown/code).
    if (SPACED_NODES.has(node.type) && i < children.length - 1) {
      nodes.push(
        <div key={key++} className="sbk-markdown__section">
          <span className="sbk-rich-text__br" />
        </div>,
      );
    }
    i++;
  }

  return nodes;
}

const SPACED_NODES = new Set<RootContent["type"]>(["list", "blockquote", "code"]);

function renderCode(code: Code, key: number): ReactNode {
  if (code.lang) return <CodeBlock key={key} language={code.lang} code={code.value} />;
  return (
    <pre key={key} className="sbk-rich-text__pre">
      {code.value}
    </pre>
  );
}

/**
 * Slack draws each paragraph as a quote of its own, 4px apart, unless there is a list or code block
 * among them: then one quote holds them all (extra/fidelity/markdown/quotes). A divider in a quote
 * doesn't show.
 */
function renderQuote(quote: Blockquote, key: number): ReactNode {
  const parts = quotedBlocks(quote.children).filter((node) => !HIDDEN_NODES.has(node.type));
  if (parts.some((node) => node.type === "list" || node.type === "code"))
    return (
      <blockquote key={key} className="sbk-rich-text__quote sbk-rich-text__quote--group">
        {parts.map((node, i) => {
          if (node.type === "list") return renderList(node, i, 0);
          if (node.type === "code") return renderCode(node, i);
          return (
            <div key={i} className="sbk-rich-text__quote-text">
              {renderQuotedText(node)}
            </div>
          );
        })}
      </blockquote>
    );

  const quotes = parts.map((node, i) => (
    <blockquote key={i} className="sbk-rich-text__quote">
      {renderQuotedText(node)}
    </blockquote>
  ));
  // In a box of their own, where the margins between them collapse.
  return quotes.length > 1 ? (
    <div key={key}>{quotes}</div>
  ) : (
    <Fragment key={key}>{quotes}</Fragment>
  );
}

const HIDDEN_NODES = new Set<RootContent["type"]>(["thematicBreak", "definition", "html"]);

/** The blocks of a quote, with those of a quote inside it in its place. */
function quotedBlocks(children: RootContent[], depth = 0): RootContent[] {
  return children.flatMap((node): RootContent[] => {
    if (node.type !== "blockquote") return [node];
    if (depth < MAX_DEPTH) return quotedBlocks(node.children, depth + 1);
    return [{ type: "paragraph", children: [{ type: "text", value: plainText(node) }] }];
  });
}

/** A heading is bold text in a quote; the rest shows as it does in a list item. */
function renderQuotedText(node: RootContent): ReactNode {
  if (node.type === "heading") return <b>{renderInline(node.children)}</b>;
  return withBreaks(itemLines(node, PLAIN));
}

/**
 * How deep lists and inline styles nest before the rest renders as plain text. A payload can nest
 * them thousands deep (`"- ".repeat(1000)`), which would overflow the stack while rendering.
 */
const MAX_DEPTH = 32;

/** The text under `node`, read without recursion so any depth is safe. */
function plainText(node: Nodes): string {
  let text = "";
  const stack: Nodes[] = [node];
  for (let next = stack.pop(); next; next = stack.pop()) {
    if (next.type === "break") text += "\n";
    else if (next.type === "inlineCode") text += next.value.replace(/\s+/g, " ");
    else if ("value" in next && typeof next.value === "string") text += next.value;
    else if ("children" in next)
      for (let i = next.children.length - 1; i >= 0; i--) stack.push(next.children[i] as Nodes);
  }
  return text;
}

/**
 * Bullets are our own drawings, picked in CSS from the list's `data-indent` (RichText.css). One task
 * (`- [x]`) makes a checkbox of every bullet or number of its list, but not of a list inside it
 * (extra/fidelity/markdown/list-items).
 */
function renderList(list: List, key: number, depth: number): ReactNode {
  if (depth >= MAX_DEPTH) return <Fragment key={key}>{plainText(list)}</Fragment>;
  const tasks = list.children.some((item) => typeof item.checked === "boolean");
  const ordered = list.ordered && !tasks;
  const Tag = ordered ? "ol" : "ul";
  const style = tasks ? "check" : ordered ? "ordered" : "bullet";

  return (
    <Tag
      key={key}
      className={`sbk-rich-list sbk-rich-list--${style}`}
      start={ordered ? (list.start ?? 1) : undefined}
      data-indent={ordered ? undefined : depth}
      style={ordered ? { listStyleType: "decimal" } : undefined}
    >
      {list.children.map((item, i) => renderListItem(item, i, depth, tasks))}
    </Tag>
  );
}

function renderListItem(item: ListItem, key: number, depth: number, task: boolean): ReactNode {
  const look = { typed: true, struck: item.checked === true };
  const nested = item.children.filter((node): node is List => node.type === "list");
  // Slack draws all of an item's text above its nested lists, also what was written after them
  // (extra/fidelity/markdown/after-nested).
  const lines = item.children.flatMap((node) => itemLines(node, look));

  return (
    <li key={key} className="sbk-rich-list__item">
      {task && <CheckboxIcon checked={item.checked === true} />}
      {lines.length > 0 || nested.length > 0 ? withBreaks(lines) : "\u00a0"}
      {nested.map((list, i) => renderList(list, i, depth + 1))}
    </li>
  );
}

const withBreaks = (lines: ReactNode[]): ReactNode =>
  lines.map((line, i) => (
    <Fragment key={i}>
      {i > 0 && <br />}
      {line}
    </Fragment>
  ));

/**
 * What a list item holds besides its nested lists, a line each. Only the text is left of a heading,
 * quote, code block or table, and nothing of a divider (extra/fidelity/markdown/list-items) or of a
 * list in a quote, which Slack drops with its text (extra/fidelity/markdown/after-nested).
 */
function itemLines(node: RootContent, look: Look, depth = 0): ReactNode[] {
  const inside = (nodes: RootContent[]) => nodes.flatMap((n) => itemLines(n, look, depth + 1));
  if (depth >= MAX_DEPTH) return [strike(plainText(node), look.struck)];
  switch (node.type) {
    case "paragraph":
      // Outside a list a comment leaves an empty paragraph (extra/fidelity/markdown/comments).
      return plainText(node) ? [renderInline(node.children, 0, look)] : [];
    case "heading":
      return [strike(drawText(plainText(node), look.typed), look.struck)];
    case "code":
      return [renderCodeText(node.value, look.struck)];
    case "table":
      return tableSource(node).map((row) => strike(row, look.struck));
    case "blockquote":
      return inside(node.children);
    default:
      return [];
  }
}

/** Code as running text: its indent stays, and a blank line is a paragraph break. */
function renderCodeText(value: string, struck: boolean): ReactNode {
  return value.split(/(\n+)/).map((part, i) => {
    if (part === "\n") return <br key={i} />;
    if (part.startsWith("\n")) return <span key={i} className="sbk-rich-text__br" />;
    const indented = part.replace(/^ +/, (spaces) => "\u00a0".repeat(spaces.length));
    return <Fragment key={i}>{strike(indented, struck)}</Fragment>;
  });
}

const strike = (text: ReactNode, struck: boolean): ReactNode => (struck ? <s>{text}</s> : text);

function renderTable(table: Table, key: number): ReactNode {
  return <MarkdownTable key={key} table={table} />;
}

function MarkdownTable({ table }: { table: Table }) {
  const [headerRow, ...bodyRows] = table.children;
  const align = table.align ?? [];
  const tableRef = useRef<HTMLTableElement>(null);

  return (
    <div className="sbk-hover-actions-host">
      <div className="sbk-markdown__table-wrap">
        <table className="sbk-markdown__table" ref={tableRef}>
          {headerRow && (
            <thead>
              <tr>
                {headerRow.children.map((cell, i) => (
                  <th key={i} style={{ textAlign: align[i] ?? undefined }}>
                    <NumberText text={plainText(cell)}>
                      {renderInline(cell.children, 0, IN_TABLE)}
                    </NumberText>
                  </th>
                ))}
              </tr>
            </thead>
          )}
          <tbody>
            {bodyRows.map((row: TableRow, i) => (
              <tr key={i}>
                {row.children.map((cell: TableCell, j) => (
                  <td key={j} style={{ textAlign: align[j] ?? undefined }}>
                    <NumberText text={plainText(cell)}>
                      {renderInline(cell.children, 0, IN_TABLE)}
                    </NumberText>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <TableActions tableRef={tableRef} />
    </div>
  );
}

/** How inline text is drawn, besides its own markdown. */
interface Look {
  /**
   * Draw emoji typed as characters. Slack does in a heading, paragraph, list and quote, and leaves
   * them in a link's text and a table (extra/fidelity/markdown/typed-emoji).
   */
  typed: boolean;
  /**
   * Strike the text through, as a done task's is. Slack strikes each piece on its own, so the line
   * through inline code has the code's color.
   */
  struck: boolean;
}
const PLAIN: Look = { typed: true, struck: false };
const IN_TABLE: Look = { typed: false, struck: false };

/**
 * A web address without a text of its own, which Slack draws as a chip: typed bare, in angle
 * brackets, or as the text of a link to it. `www.` alone is one too, linked with `http://`.
 */
function isBareUrl({ url, children }: Link): boolean {
  const [text] = children;
  if (children.length !== 1 || text?.type !== "text" || !/^https?:/i.test(url)) return false;
  return text.value === url || `http://${text.value}` === url;
}

/**
 * An address that is a host with a port, without `http://`. A browser reads a name before the `:` as
 * a scheme, so the link opens nothing, but Slack draws its card on it all the same
 * (extra/fidelity/markdown/link-addresses@hover-link-8). An IP address matches too, but doesn't need
 * this for its card: a scheme can't start with a digit, so `safeUrl` keeps it as a relative URL. A
 * host without a dot is only `localhost`, so `javascript:1` and `data:80` aren't taken for one.
 */
const HOST_WITH_PORT = /^(?:localhost|[a-z0-9-]+(?:\.[a-z0-9-]+)+):\d{1,5}(?:[/?#]|$)/i;

/** Slack leaves a bare address with a user name in it as text (extra/fidelity/markdown/short-links). */
const URL_WITH_USER = /^https?:\/\/[^/?#]*@/i;
/** Such an address without a colon or a typed emoji, so drawing it as text finds no emoji in it. */
const joinsText = (link: Link) =>
  isBareUrl(link) &&
  URL_WITH_USER.test(link.url) &&
  !link.url.includes(":", link.url.indexOf(":") + 1) &&
  splitTypedEmoji(plainText(link)).every((piece) => typeof piece === "string");

function renderInline(nodes: PhrasingContent[], depth = 0, look = PLAIN): ReactNode {
  if (depth >= MAX_DEPTH) return strike(nodes.map(plainText).join(""), look.struck);
  return joinText(nodes).map((node, i) => (
    <Fragment key={i}>{renderInlineNode(node, depth, look)}</Fragment>
  ));
}

/** The nodes with an address that stays text joined to the text around it, as Slack draws them. */
function joinText(nodes: PhrasingContent[]): PhrasingContent[] {
  const joined: PhrasingContent[] = [];
  for (const node of nodes) {
    const text = node.type === "text" || (node.type === "link" && joinsText(node));
    const last = joined.at(-1);
    if (text && last?.type === "text")
      joined[joined.length - 1] = { type: "text", value: last.value + plainText(node) };
    else joined.push(text ? { type: "text", value: plainText(node) } : node);
  }
  return joined;
}

function renderInlineNode(node: PhrasingContent, depth: number, look: Look): ReactNode {
  switch (node.type) {
    case "text":
      return strike(drawText((node as Text).value, look.typed), look.struck);
    case "strong":
      return <b>{renderInline(node.children, depth + 1, look)}</b>;
    case "emphasis":
      return <i>{renderInline(node.children, depth + 1, look)}</i>;
    case "delete":
      return <s>{renderInline(node.children, depth + 1, look)}</s>;
    case "inlineCode":
      // The code keeps every space, so a line break has to become one.
      return (
        <code className="sbk-mrkdwn__code">
          {strike((node as InlineCode).value.replace(/\r?\n/g, " "), look.struck)}
        </code>
      );
    case "link": {
      const link = node as Link;
      // Slack shows one without an address as text, in an element of its own
      // (extra/fidelity/markdown/link-addresses and one-word-alone).
      if (!link.url)
        return <span>{renderInline(link.children, depth + 1, { ...look, typed: false })}</span>;
      if (isBareUrl(link)) {
        if (URL_WITH_USER.test(link.url)) return strike(plainText(link), look.struck);
        return (
          // The icon isn't part of the link, nor of what the hover card is centered on.
          <span className="sbk-rich-text__slug sbk-rich-text__slug--url">
            <LinkIcon />
            <LinkHoverCard url={link.url}>
              <TextLink
                className="sbk-link sbk-rich-text__entity-link"
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {strike(shortUrl(link.url), look.struck)}
              </TextLink>
            </LinkHoverCard>
          </span>
        );
      }
      return (
        <LinkHoverCard url={link.url} whenDropped={HOST_WITH_PORT.test(link.url)}>
          <TextLink className="sbk-link" href={link.url} target="_blank" rel="noopener noreferrer">
            {renderInline(link.children, depth + 1, { ...look, typed: false })}
          </TextLink>
        </LinkHoverCard>
      );
    }
    case "break":
      return <br />;
    default:
      return strike(plainText(node), look.struck);
  }
}

/**
 * Slack keeps spaces next to each other in a heading: all but the first don't collapse, and the line
 * can break after them (extra/fidelity/markdown/heading-marks).
 */
const keepSpaces = (line: string): ReactNode =>
  line.split(/(?<= {2})(?! )/).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {drawTypedEmoji(part.replace(/(?<= ) +$/, (spaces) => "\u00a0".repeat(spaces.length)))}
    </Fragment>
  ));

/** Text with its emoji codes, line breaks and, when `typed`, its emoji characters drawn. */
const drawText = (text: string, typed: boolean): ReactNode =>
  drawEmoji(text, EMOJI_SIZE, (value) =>
    renderSoftBreaks(value, typed ? drawTypedEmoji : (line) => line),
  );

/** A GFM "lazy continuation" line within a paragraph/blockquote is a literal `\n` in the text
 * node's value; render each as a visual line break rather than letting it collapse to a space. */
function renderSoftBreaks(value: string, draw: (line: string) => ReactNode): ReactNode {
  const lines = value.split("\n");
  return lines.map((line, i) => (
    <Fragment key={i}>
      {i > 0 && <br />}
      {draw(line)}
    </Fragment>
  ));
}
