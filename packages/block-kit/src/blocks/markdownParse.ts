import type {
  Definition,
  Heading,
  Nodes,
  Paragraph,
  PhrasingContent,
  Root,
  Table,
  Text,
} from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { linkAddresses } from "./markdownAddresses";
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

/**
 * More punctuation in a row than any address has, `&amp;` and the like included. At each mark in an address
 * the parser reads on to see whether the address ends there, which takes time quadratic in such a run:
 * 5,000 times `!` and a letter take most of a second.
 */
const PUNCTUATION_RUN = /(?:[!"'*),.:;?\]_~]|&[a-z]+;){256}/gi;
const ADDRESS_START = /https?:\/\/|www\./i;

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
    const capped = endAddresses(capRuns(capMarkers(line, setAside), setAside), setAside);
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
  let source = lines.join("\n");
  let tree = parseSource(source);
  // Slack reads a comment as text that shows nothing, so what is right above or below it is the same
  // paragraph (extra/fidelity/markdown/hidden-html and blank-lines): an empty piece takes its place.
  const comments = blockComments(tree);
  if (comments.length > 0) {
    let end = 0;
    const kept = comments.map(([from, to]) => {
      const before = source.slice(end, from);
      end = to;
      return before + setAside("");
    });
    source = kept.join("") + source.slice(end);
    tree = parseSource(source);
  }
  keepTableSources(tree, source, asWritten);
  codeBelowDefinitions(tree, source.split("\n"));
  const blankLines = blankLinesBetween(tree, source.split("\n"));
  if (pieces.length > 0) restore(tree, pieces);
  trimTitles(tree);
  walk(tree, (node, within) => {
    // A title has no links: its addresses stay as typed.
    if (within === "heading" || within === "link" || !INLINE_PARENTS.has(node.type)) return;
    const parent = node as Paragraph;
    parent.children = linkAddresses(parent.children, source);
  });
  simplify(tree, blankLines, slash);
  return tree;
}

const parseSource = (source: string) =>
  fromMarkdown(source, {
    extensions: [gfm(), NO_FOOTNOTES, COMMENTS],
    mdastExtensions: [gfmFromMarkdown()],
  });

/**
 * Where the comments start and end that are blocks of their own, not part of a line of text. One right
 * below a table isn't among them: as text it would be a row, and no recording shows what Slack does.
 */
function blockComments(tree: Root): [from: number, to: number][] {
  const found: [number, number][] = [];
  walk(tree, (parent) => {
    if (!BLOCK_PARENTS.has(parent.type) || !("children" in parent)) return;
    /** The last line of a table and the comments right below it. */
    let tableEnd: number | undefined;
    for (const node of parent.children) {
      const { start, end } = node.position ?? {};
      if (node.type !== "html" || !node.value.startsWith("<!--")) {
        // In a list or quote a table shows as it was typed, so there a comment does go on with it.
        tableEnd = node.type === "table" && parent.type === "root" ? end?.line : undefined;
        continue;
      }
      if (start?.offset === undefined || end?.offset === undefined) continue;
      if (start.line - 1 === tableEnd) {
        tableEnd = end.line;
        continue;
      }
      // Text after the comment, on its last line, stays.
      const after = node.value.replace(FIRST_COMMENT, "").trimStart();
      found.push([start.offset, end.offset - after.length]);
    }
  });
  return found.sort(([a], [b]) => a - b);
}

/**
 * Takes the empty lines that comments leave off the edges of underlined titles. A line of dashes that
 * then underlines nothing is an empty paragraph in Slack (extra/fidelity/markdown/blank-lines and
 * table-after-comment).
 */
function trimTitles(tree: Root): void {
  walk(tree, (parent) => {
    if (!("children" in parent)) return;
    const blocks = parent.children as Nodes[];
    for (const [i, node] of blocks.entries()) {
      if (node.type !== "heading" || node.position?.start.line === node.position?.end.line)
        continue;
      const empty = node.children.every(
        (child) =>
          (child.type === "text" || child.type === "html") &&
          /^[ \n]*$/.test(child.value.replace(COMMENT, "")),
      );
      if (empty) blocks[i] = { ...paragraph([text("")]), position: node.position };
      else {
        trimStart(node);
        trimEnd(node);
      }
    }
  });
}

/**
 * In Slack an indented line right below a link's definition is code, also without a blank line
 * between them (extra/fidelity/markdown/notes-with-blocks).
 */
function codeBelowDefinitions(tree: Root, lines: string[]): void {
  for (const [i, node] of tree.children.entries()) {
    const above = tree.children[i - 1];
    if (node.type !== "paragraph" || above?.type !== "definition" || !node.position) continue;
    const { start, end } = node.position;
    const own = lines.slice(start.line - 1, end.line);
    if (start.line !== (above.position?.end.line ?? 0) + 1 || !own.every((l) => INDENT.test(l)))
      continue;
    const value = own.map((line) => line.replace(INDENT, "")).join("\n");
    tree.children[i] = { type: "code", value, position: node.position };
  }
}

/** How many blank lines there are below each block of `tree`, up to the next one or the end. */
function blankLinesBetween(tree: Root, lines: string[]): number[] {
  return tree.children.map((node, i) => {
    const next = tree.children[i + 1]?.position?.start.line;
    const between = lines.slice(node.position?.end.line, next && next - 1);
    return between.filter((line) => !line.trim()).length;
  });
}

const breaksBelow = new WeakMap<Nodes, number>();

/** How many paragraph breaks Slack draws below a block of a `markdown` block's text. */
export const breaksAfter = (node: Nodes): number => breaksBelow.get(node) ?? 0;

/**
 * The top level blocks, from what each of `nodes` shows and the blank lines below it, with their
 * {@link breaksAfter}: one for each blank line up to the next block that shows, and at least one. A
 * line with only a `<details>` tag is blank, as Slack takes those tags out first
 * (extra/fidelity/markdown/hidden-html). There are none at the start of the text, nor below a block
 * that isn't text (extra/fidelity/markdown/definitions-after-comment).
 */
function layOut(nodes: Nodes[], shown: Nodes[][], blankLines: number[]): Nodes[] {
  const blocks: Nodes[] = [];
  let lines = 0;
  let endsBlank = false;
  for (const [i, node] of nodes.entries()) {
    const [before, after] = node.type === "html" ? tagLines(node.value) : [0, 0];
    lines += before;
    for (const block of shown[i] ?? []) {
      const above = blocks.at(-1);
      const starts = !above || NO_ROOM_AFTER.has(above.type);
      if (starts && block.type === "paragraph" && !trimStart(block)) continue;
      if (above && !starts) breaksBelow.set(above, Math.max(1, lines));
      blocks.push(block);
      lines = 0;
    }
    lines += after + (blankLines[i] ?? 0);
    endsBlank = before + after + (blankLines[i] ?? 0) > 0;
  }
  const last = blocks.at(-1);
  // The last line has no line end, so it is no blank line when it is empty or only a tag.
  if (last && !NO_ROOM_AFTER.has(last.type)) breaksBelow.set(last, endsBlank ? lines - 1 : lines);
  return blocks;
}

/** How many lines at the start and the end of `html` hold only `<details>` tags. */
function tagLines(html: string): [before: number, after: number] {
  const lines = html.split("\n").map((line) => line.replace(DETAILS_TAG, "").trim());
  const first = lines.findIndex(Boolean);
  if (first === -1) return [lines.length, 0];
  let after = 0;
  while (!lines[lines.length - 1 - after]) after++;
  return [first, after];
}

/** Takes the empty lines and comments off the end of `block`. */
function trimEnd(block: Heading): void {
  for (let last = block.children.at(-1); last; last = block.children.at(-1)) {
    if (last.type === "text") last.value = last.value.replace(/\n\s*$/, "");
    else if (last.type !== "html") break;
    if (last.value.replace(COMMENT, "").trim()) break;
    block.children.pop();
  }
}

/** Takes the empty lines and comments off the start of `block`. Whether there is anything left. */
function trimStart(block: Paragraph | Heading): boolean {
  for (let first = block.children[0]; first; first = block.children[0]) {
    if (first.type === "text") first.value = first.value.replace(/^\s*\n/, "");
    else if (first.type !== "html") break;
    // A second comment on the line is still HTML here.
    if (first.value.replace(COMMENT, "").trim()) break;
    block.children.shift();
  }
  return block.children.length > 0;
}

/**
 * Rewrites what Slack doesn't draw as such into plain paragraphs, links and text:
 * - An image is a link to it (extra/fidelity/markdown/images), with its description as text, or its
 *   address without one. In a link only that text is left. In a heading only its description is, so
 *   nothing of one without. An `<img>` is one too, but reads "image" without a description.
 * - A link or image by reference gets the address of the first definition with its name.
 * - Without a `/` in the payload, a link to a single word is only its text
 *   (extra/fidelity/markdown/one-word-alone).
 * - HTML is text as it was typed, without its comments and with its entities decoded, and a
 *   `<summary>` is bold above the details (extra/fidelity/markdown/html).
 * - Slack turns the tags of a `<summary>` into `**` before it parses the text, so with blank lines
 *   between them those show as typed (extra/fidelity/markdown/html-edges).
 */
function simplify(tree: Root, blankLines: number[], slash: boolean): void {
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

    const shown = (parent.children as Nodes[]).map((node): Nodes[] => {
      switch (node.type) {
        case "image":
          return [image(node.url, node.alt || (within === "heading" ? "" : node.url))];
        case "imageReference": {
          const url = definitions.get(node.identifier)?.url;
          if (url === undefined) return [node];
          return [image(url, node.alt || (within === "heading" ? "" : url))];
        }
        case "link":
          return [{ ...node, url: address(node.url) }];
        case "linkReference": {
          const url = definitions.get(node.identifier)?.url;
          if (url === undefined) return [node];
          return [{ type: "link", url: address(url), children: node.children }];
        }
        case "definition":
          return parent.type === "root" ? [] : [node];
        case "html": {
          const html = node.value.replace(COMMENT, "").trim();
          if (!inBlocks) return withImages(html);
          const left = html.replace(DETAILS_TAG, "").trim();
          const inline = left.split(SUMMARY).flatMap((part, place): PhrasingContent[] => {
            if (place % 2 === 0) return withImages(part.replace(SUMMARY_TAG, "**"));
            const summary = withImages(part.trim());
            return summary.length > 0 ? [{ type: "strong", children: summary }] : [];
          });
          if (inline.length > 0) return [paragraph(inline)];
          return parent.type === "root" ? [] : [{ ...node, value: "" }];
        }
        default:
          return [node];
      }
    });
    const children =
      parent.type === "root"
        ? layOut(parent.children as Nodes[], shown, blankLines)
        : joinTexts(shown.flat());
    parent.children = children as typeof parent.children;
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
 * What Slack draws as a block of its own, not as part of the text
 * (extra/fidelity/markdown/definitions and definitions-after-comment).
 */
const NO_ROOM_AFTER = new Set<Nodes["type"]>(["heading", "thematicBreak", "table"]);
/**
 * An address without a `/`, `#`, `?` or `:`, which make it a link. Only `#` is recorded
 * (extra/fidelity/markdown/one-word-hash); `?` and `:` are inferred from single trials in Slack.
 */
const SINGLE_WORD = /^[^/#?:]+$/;
const INLINE_PARENTS = new Set<Nodes["type"]>([
  "paragraph",
  "strong",
  "emphasis",
  "delete",
  "tableCell",
]);
const BLOCK_PARENTS = new Set<Nodes["type"]>(["root", "blockquote", "listItem"]);
const COMMENT = /<!--(?:[\s\S]*?-->|-?>|[\s\S]*$)/g;
const FIRST_COMMENT = new RegExp(`^(?:${COMMENT.source})`);
/** The indent that makes a line code. */
const INDENT = /^(?: {4}| {0,3}\t)/;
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
      // The rows after the first still have the item's indent or the quote's marks in front. Not `\s`, which
      // takes the mark of a placeholder too.
      tableSources.set(
        node,
        rows.map((row) => asWritten(row.replace(/^[ \t>]+/, "")).trimEnd()),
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

/**
 * Ends an address in `line` where a `PUNCTUATION_RUN` in it starts: an empty piece after it reads as the
 * space that ends an address. All of the text stays, the run and what follows it as text.
 */
function endAddresses(line: string, setAside: (piece: string) => string): string {
  return line.replace(PUNCTUATION_RUN, (run, index: number) => {
    const word = line.slice(0, index).split(/\s/).at(-1) ?? "";
    return ADDRESS_START.test(word) ? run + setAside("") : run;
  });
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
