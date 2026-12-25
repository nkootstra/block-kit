import type { Definition, Nodes, Paragraph, PhrasingContent, Root, Table, Text } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { COMMENTS } from "./markdownComment";

/*
 * micromark takes time quadratic in how deep emphasis or lists nest: a run of 6,000 `*` around a
 * word, or a line of 6,000 `- `, takes seconds to parse, which stalls the page or the server
 * render. Nothing renders that deep, so before parsing the middle of each long `*` or `_` run, and
 * the list markers past the 32nd on a line, are set aside behind a placeholder, and put back as
 * literal text in the parsed tree. Code, URLs and thematic breaks come out exactly as written.
 *
 * The placeholder is EN QUAD, the index, EN QUAD. EN QUAD is Unicode whitespace, so the runs on
 * either side of a placeholder can't open or close emphasis, as a fill-in blank of underscores
 * between spaces can't. An EN QUAD already in the text is set aside the same way, so every one the
 * parser sees belongs to a placeholder.
 */

const MARK = "\u2000";
const PLACEHOLDER = /\u2000(\d+)\u2000/g;

/** A `*` or `_` run longer than this keeps its first and last `RUN_EDGE` characters. */
const MAX_RUN = 64;
const RUN_EDGE = 32;
const LONG_RUN = new RegExp(`([*_])\\1{${MAX_RUN},}`, "g");

/** How many list or block quote markers a line keeps before the rest are text. */
const MAX_MARKERS = 32;
const MARKER = /[ \t]*(?:(?:[-*+]|\d{1,9}[.)])(?:[ \t]+|$)|>[ \t]?)/y;
const THEMATIC_BREAK = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*\r?$/;

/**
 * Slack's limit for the text of a markdown block ("The cumulative limit for all `markdown` blocks
 * in a single payload is 12,000 characters"). Slack refuses a longer one; here it shows as plain
 * text, unparsed, so its length costs only its length. The limit is shared by a payload's blocks
 * (see `MarkdownBudget`); this is also what one block has on its own.
 */
export const MAX_MARKDOWN_LENGTH = 12_000;

/*
 * micromark also takes time quadratic in the emphasis delimiters and brackets of a paragraph that
 * never close: 12,000 characters of `*a_` take a second to parse, and `_a* ` half of one. From the
 * delimiter past the `MAX_DELIMITERS`th in a paragraph, the rest of the paragraph is set aside as
 * text behind one placeholder, up to the next line that starts a block (a fence, quote, list item,
 * heading, setext underline, thematic break, table or HTML block), so a block that interrupts the
 * paragraph stays a block. A placeholder per delimiter, or per line, would make the text longer,
 * and an unclosed `[` costs time in how much text follows it. Matched delimiters count too, so the
 * cap is far above what a paragraph uses: 500 is 250 bold words. A table cell has a cap of its own.
 */
const MAX_DELIMITERS = 500;
const DELIMITER = /([*_~])\1*|[[\]]/g;
/**
 * A line that always ends the paragraph before it: a blank line, a heading, or a list item that
 * may interrupt a paragraph (a bullet with text, or an ordered item numbered 1). Anything else may
 * continue the paragraph above it, so its delimiters count toward the same cap.
 */
const PARAGRAPH_START = /^(?:[ \t]*\r?$| {0,3}#{1,6}(?:[ \t]|\r?$)|[ \t]*(?:[-*+]|1[.)])[ \t]+\S)/;
/**
 * A line that starts a block (a quote, list item, heading, setext underline or HTML block; fences,
 * thematic breaks and tables are checked on their own). It is never folded into the set-aside rest
 * of the paragraph above it, so a block that interrupts the paragraph stays a block. Its
 * delimiters still count, as it may only continue the paragraph. Only real block starts: a line
 * of its own costs a placeholder of its own, which is slow after an unclosed `[`.
 */
const BLOCK_START =
  /^(?: {0,3}>| {0,3}#{1,6}(?:[ \t]|\r?$)| {0,3}(?:=+|-+)[ \t]*\r?$|[ \t]*(?:[-*+]|\d{1,9}[.)])(?:[ \t]|\r?$)| {0,3}<[A-Za-z/!?])/;
/** The pipe between two table cells: any but an escaped one. */
const CELL_SEPARATOR = /(?<!\\)\|/;
/** A table's delimiter row: the line under a table's header row. */
const TABLE_DELIMITER_ROW = /^[ \t]*\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*\r?$/;
/** The block syntax a line starts with, which stays markdown when the rest is set aside. */
const BLOCK_PREFIX =
  /^(?:[ \t]*(?:(?:[-*+]|\d{1,9}[.)])(?=[ \t]|\r?$)[ \t]*|>[ \t]?))*(?:[ \t]*(?:#{1,6}(?=[ \t]|\r?$)|=+[ \t]*\r?$))?/;
/** A code fence, after any indentation or quote markers: its marker, and what follows it. */
const FENCE = /^[ \t>]*(`{3,}|~{3,})(.*)$/;

/** Slack doesn't know footnotes: `[^1]` is text, or a link (extra/fidelity/markdown/one-word-addresses). */
const NO_FOOTNOTES = {
  disable: {
    null: ["gfmFootnoteDefinition", "gfmFootnoteCall", "gfmPotentialFootnoteCall"],
  },
};

/** The string fields of mdast nodes that carry text from the source. */
const TEXT_FIELDS = ["value", "url", "title", "alt", "lang", "meta", "label"] as const;

/**
 * Parses a `markdown` block's text as GitHub-flavored markdown. With `plain`, which a payload's
 * blocks past its shared limit have, the text comes back as written, as for a block over the limit.
 * `slash` is whether there is a `/` in the payload, without which a link to a single word is text.
 */
export function parseMarkdown(text: string, plain = false, slash = text.includes("/")): Root {
  if (plain || text.length > MAX_MARKDOWN_LENGTH) {
    return {
      type: "root",
      children: [{ type: "paragraph", children: [{ type: "text", value: text }] }],
    };
  }
  const pieces: string[] = [];
  const setAside = (piece: string) => `${MARK}${pieces.push(piece) - 1}${MARK}`;
  // A set-aside piece holds the text as written, so placeholders inside it are put back first.
  const asWritten = (piece: string) =>
    piece.replace(PLACEHOLDER, (_, index: string) => pieces[Number(index)] ?? "");

  const lines: string[] = [];
  let delimiters = 0;
  /** The piece that takes the rest of the paragraph once it has `MAX_DELIMITERS` delimiters. */
  let rest = -1;
  /** The open code fence's marker. Its lines are set aside one at a time, never folded together. */
  let fence: string | undefined;
  let table = false;
  const sourceLines = text.replaceAll(MARK, setAside).split("\n");
  for (const [index, line] of sourceLines.entries()) {
    const fenceLine = FENCE.exec(line);
    if (fenceLine) {
      const [, marker = "", after = ""] = fenceLine;
      const closes =
        fence !== undefined &&
        marker[0] === fence[0] &&
        marker.length >= fence.length &&
        after.trim() === "";
      // A backtick fence's info string can't hold a backtick, or it isn't a fence.
      const opens = fence === undefined && !(marker[0] === "`" && after.includes("`"));
      if (closes || opens) {
        fence = opens ? marker : undefined;
        delimiters = 0;
        rest = -1;
        lines.push(line);
        continue;
      }
    }
    const paragraphStart = PARAGRAPH_START.test(line) || THEMATIC_BREAK.test(line);
    if (paragraphStart) {
      delimiters = 0;
      table = false;
    }
    // A table's rows are cells of their own: from its header row to the next blank line, no row
    // is folded into another.
    if (line.includes("|") && TABLE_DELIMITER_ROW.test(sourceLines[index + 1] ?? "")) table = true;
    if (paragraphStart || table || fence !== undefined || BLOCK_START.test(line)) rest = -1;
    if (rest !== -1) {
      pieces[rest] += `\n${asWritten(line)}`;
      continue;
    }
    if (THEMATIC_BREAK.test(line)) {
      lines.push(line);
      continue;
    }
    const capped = capRuns(capMarkers(line, setAside), setAside);
    if (table) {
      // Each cell is parsed on its own, so it has a cap of its own, and the pipes stay.
      lines.push(
        capped
          .split(CELL_SEPARATOR)
          .map((cell) => {
            let count = 0;
            for (const match of cell.matchAll(DELIMITER)) {
              if (++count > MAX_DELIMITERS) {
                return cell.slice(0, match.index) + setAside(asWritten(cell.slice(match.index)));
              }
            }
            return cell;
          })
          .join("|"),
      );
      continue;
    }
    // The block syntax the line starts with stays markdown, and isn't counted.
    const prefix = BLOCK_PREFIX.exec(capped)?.[0].length ?? 0;
    let cut = -1;
    for (const match of capped.slice(prefix).matchAll(DELIMITER)) {
      if (++delimiters > MAX_DELIMITERS) {
        cut = prefix + match.index;
        break;
      }
    }
    if (cut === -1) {
      lines.push(capped);
      continue;
    }
    lines.push(capped.slice(0, cut) + setAside(asWritten(capped.slice(cut))));
    rest = pieces.length - 1;
  }
  const source = lines.join("\n");
  const tree = fromMarkdown(source, {
    extensions: [gfm(), NO_FOOTNOTES, COMMENTS],
    mdastExtensions: [gfmFromMarkdown()],
  });
  keepTableSources(tree, source, asWritten);
  if (pieces.length > 0) restore(tree, pieces);
  simplify(tree, slash);
  return tree;
}

/**
 * Rewrites what Slack doesn't draw as such into plain paragraphs, links and text:
 * - An image is a link to it (extra/fidelity/markdown/images), with its description as text, or its
 *   address without one. In a link only that text is left. In a heading only its description is, so
 *   nothing of one without. An `<img>` is one too, but reads "image" without a description.
 * - A link or image by reference gets the address of the first definition with its name. Those
 *   on lines below each other leave one empty paragraph, but not at the start or after a block that
 *   isn't text (extra/fidelity/markdown/definitions).
 * - Without a `/` in the payload, a link to a single word is only its text
 *   (extra/fidelity/markdown/one-word-alone).
 * - HTML is text as it was typed, without its comments and with its entities decoded, and a
 *   `<summary>` is bold above the details (extra/fidelity/markdown/html). A block of it with nothing
 *   left stays, empty, as Slack keeps the break before it.
 * - Slack turns the tags of a `<summary>` into `**` before it parses the text, so with blank lines
 *   between them those show as typed (extra/fidelity/markdown/html-edges).
 */
function simplify(tree: Root, slash: boolean): void {
  const definitions = new Map<string, Definition>();
  walk(tree, (node) => {
    if (node.type === "definition" && !definitions.has(node.identifier))
      definitions.set(node.identifier, node);
  });

  /** The address of a link, or none for one that Slack leaves as text. */
  const address = (url: string) => (!slash && SINGLE_WORD.test(url) ? "" : url);

  walk(tree, (parent, within) => {
    if (!("children" in parent)) return;
    const inBlocks = BLOCK_PARENTS.has(parent.type);
    const image = (url: string, label: string): PhrasingContent =>
      within === "heading" || within === "link"
        ? text(label)
        : { type: "link", url: address(url), children: [text(label)] };
    const withImages = (html: string): PhrasingContent[] =>
      html.split(IMG_TAG).flatMap((part, i) => {
        const src = i % 2 === 1 && attribute(part, "src");
        if (src) return [image(src, attribute(part, "alt") || "image")];
        return part ? [text(decode(part))] : [];
      });

    const children: Nodes[] = [];
    for (const [i, node] of (parent.children as Nodes[]).entries()) {
      switch (node.type) {
        case "image":
          children.push(image(node.url, node.alt || (within === "heading" ? "" : node.url)));
          break;
        case "imageReference": {
          const url = definitions.get(node.identifier)?.url;
          children.push(
            url === undefined ? node : image(url, node.alt || (within === "heading" ? "" : url)),
          );
          break;
        }
        case "link":
          children.push({ ...node, url: address(node.url) });
          break;
        case "linkReference": {
          const url = definitions.get(node.identifier)?.url;
          children.push(
            url === undefined ? node : { type: "link", url: address(url), children: node.children },
          );
          break;
        }
        case "definition": {
          const above = (parent.children as Nodes[])[i - 1];
          // A comment that shows nothing is no text above it; that is inferred, not recorded.
          const before = children.filter((child) => child.type !== "html").at(-1);
          if (parent.type !== "root") children.push(node);
          else if (before && !NO_ROOM_AFTER.has(before.type) && !isNextDefinition(above, node))
            children.push(paragraph([]));
          break;
        }
        case "html": {
          const html = node.value.replace(COMMENT, "").trim();
          if (!inBlocks) children.push(...withImages(html));
          else if (isOpenComment(node.value)) {
            // It leaves an empty paragraph, or an empty line of the paragraph right above it.
            const above = (parent.children as Nodes[])[i - 1];
            if (above?.type === "paragraph" && isNextLine(above, node))
              above.children.push({ type: "break" });
            else children.push(paragraph([]));
          } else {
            const shown = html.replace(DETAILS_TAG, "").trim();
            const inline = shown.split(SUMMARY).flatMap((part, place): PhrasingContent[] => {
              if (place % 2 === 0) return withImages(part.replace(SUMMARY_TAG, "**"));
              const summary = withImages(part.trim());
              return summary.length > 0 ? [{ type: "strong", children: summary }] : [];
            });
            children.push(inline.length > 0 ? paragraph(inline) : { ...node, value: "" });
          }
          break;
        }
        default:
          children.push(node);
      }
    }
    parent.children = joinTexts(children) as typeof parent.children;
  });
}

/** Makes one text of those next to each other: a browser rounds where each starts to a pixel. */
function joinTexts(nodes: Nodes[]): Nodes[] {
  const joined: Nodes[] = [];
  for (const node of nodes) {
    const before = joined.at(-1);
    if (node.type === "text" && before?.type === "text")
      joined[joined.length - 1] = text(before.value + node.value);
    else joined.push(node);
  }
  return joined;
}

/**
 * What Slack draws as a block of its own, not as part of the text. Only a heading is recorded; that a
 * divider and a table work the same is inferred.
 */
const NO_ROOM_AFTER = new Set<Nodes["type"]>(["heading", "thematicBreak", "table"]);
const isNextDefinition = (above: Nodes | undefined, node: Nodes) =>
  above?.type === "definition" && isNextLine(above, node);
/**
 * An address without a `/`, `#`, `?` or `:`, which make it a link. Only `#` is recorded
 * (extra/fidelity/markdown/one-word-hash); `?` and `:` are inferred from single trials in Slack.
 */
const SINGLE_WORD = /^[^/#?:]+$/;
const BLOCK_PARENTS = new Set<Nodes["type"]>(["root", "blockquote", "listItem"]);
const COMMENT = /<!--(?:[\s\S]*?-->|-?>|[\s\S]*$)/g;
/** A comment that a blank line ends before its `-->` (extra/fidelity/markdown/comments). */
const isOpenComment = (html: string) => /^\s*<!--/.test(html) && !html.includes("-->");
const isNextLine = (above: Nodes, below: Nodes) =>
  below.position?.start.line === (above.position?.end.line ?? 0) + 1;
const SUMMARY = /<summary(?=[\s>])[^<>]*>([\s\S]*?)<\/summary>/i;
/** One without the other, which a blank line between them leaves. */
const SUMMARY_TAG = /<summary(?=[\s>])[^<>]*>|<\/summary>/gi;
const DETAILS_TAG = /<\/?details(?=[\s>])[^<>]*>/gi;
/** Splits HTML into what is around its `<img>` tags and, at the odd places, those tags. */
const IMG_TAG = /(<img(?=[\s/>])(?:"[^"]*"|'[^']*'|[^"'<>])*>)/i;
/** A name on its own matches too, so a long one is read once, not again from each character. */
const ATTRIBUTE = /([^\s"'=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;

const text = (value: string): Text => ({ type: "text", value });
const paragraph = (children: PhrasingContent[]): Paragraph => ({ type: "paragraph", children });

const ENTITY = /&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z][a-z\d]{1,31});/gi;
/** Longer than any entity's character, so it can't be part of one. */
const BETWEEN = "a;b";

/** Decodes the entities in `html`, each of them once and all in one parse. */
function decode(html: string): string {
  const entities = [...new Set(html.match(ENTITY))];
  if (entities.length === 0) return html;
  const [line] = fromMarkdown(entities.join(BETWEEN)).children;
  const [decoded] = line?.type === "paragraph" ? line.children : [];
  const characters = decoded?.type === "text" ? decoded.value.split(BETWEEN) : [];
  const byEntity = new Map(entities.map((entity, i) => [entity, characters[i] ?? entity]));
  return html.replace(ENTITY, (entity) => byEntity.get(entity) ?? entity);
}

/** The value of the attribute `name` of `tag`, with its entities decoded. */
function attribute(tag: string, name: string): string | undefined {
  for (const [, key, double, single, bare] of tag.matchAll(ATTRIBUTE))
    if (key?.toLowerCase() === name) return decode(double ?? single ?? bare ?? "").trim();
  return undefined;
}

/**
 * What a node is or is in. A heading and a link only have text in place of an image, but a heading in
 * a quote isn't a "heading", as it keeps its links, unless there is a list around it too
 * (extra/fidelity/markdown/heading-marks).
 */
type Within = "heading" | "link" | "list" | undefined;

/** Calls `visit` for every node, a parent before its children. */
function walk(tree: Root, visit: (node: Nodes, within: Within) => void): void {
  const stack: [Nodes, Within][] = [[tree, undefined]];
  for (let next = stack.pop(); next; next = stack.pop()) {
    const [node, within] = next;
    visit(node, within);
    if ("children" in node)
      for (let i = node.children.length - 1; i >= 0; i--) {
        const child = node.children[i] as Nodes;
        let own = within;
        if (within === undefined || within === "list") {
          if (child.type === "link") own = "link";
          else if (child.type === "listItem") own = "list";
          else if (child.type === "heading" && (within === "list" || node.type !== "blockquote"))
            own = "heading";
        }
        stack.push([child, own]);
      }
  }
}

const tableSources = new WeakMap<Table, string[]>();

/** The rows of a table inside another block, such as a list item, as they were written. */
export const tableSource = (table: Table): string[] => tableSources.get(table) ?? [];

/** Remembers how the tables below the top level of `tree` were written, for `tableSource`. */
function keepTableSources(tree: Root, source: string, asWritten: (text: string) => string): void {
  const stack: Nodes[] = tree.children.filter((node) => node.type !== "table");
  for (let node = stack.pop(); node; node = stack.pop()) {
    if (node.type === "table") {
      const rows = source.slice(node.position?.start.offset, node.position?.end.offset).split("\n");
      // The rows after the first still have the item's indent or the quote's marks in front.
      tableSources.set(
        node,
        rows.map((row) => asWritten(row.replace(/^[\s>]+/, "")).trimEnd()),
      );
    } else if ("children" in node) stack.push(...node.children);
  }
}

/** Sets aside the list and block quote markers past the `MAX_MARKERS`th at the start of `line`. */
function capMarkers(line: string, setAside: (piece: string) => string): string {
  let count = 0;
  let cut = -1;
  let end = 0;
  MARKER.lastIndex = 0;
  while (end < line.length && MARKER.exec(line)) {
    end = MARKER.lastIndex;
    count += 1;
    if (count === MAX_MARKERS) cut = end;
  }
  if (cut === -1 || end === cut) return line;
  return line.slice(0, cut) + setAside(line.slice(cut, end)) + line.slice(end);
}

/** Sets aside the middle of every `*` or `_` run longer than `MAX_RUN` in `line`. */
function capRuns(line: string, setAside: (piece: string) => string): string {
  return line.replace(
    LONG_RUN,
    (run) =>
      run.slice(0, RUN_EDGE) + setAside(run.slice(RUN_EDGE, -RUN_EDGE)) + run.slice(-RUN_EDGE),
  );
}

/** Puts every set-aside piece back into the text fields of `tree`. */
function restore(tree: Root, pieces: string[]): void {
  const stack: Nodes[] = [tree];
  for (let node = stack.pop(); node; node = stack.pop()) {
    const fields = node as unknown as Record<string, unknown>;
    for (const field of TEXT_FIELDS) {
      const value = fields[field];
      if (typeof value === "string" && value.includes(MARK)) {
        fields[field] = value.replace(
          PLACEHOLDER,
          (_, index: string) => pieces[Number(index)] ?? "",
        );
      }
    }
    if ("children" in node) stack.push(...node.children);
  }
}
