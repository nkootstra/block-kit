import { splitTypedEmoji } from "./emoji/typed";
import { BREAKS } from "./lineBreaks";
import type { InlineNode, MrkdwnNode, Text } from "./parser";

/**
 * How much of a text Slack shows at first. Both count what is shown: not the marks of mrkdwn or a
 * link's address, and a line break isn't a character.
 */
interface Limits {
  characters: number;
  lines: number;
}

/** In an attachment (extra/fidelity/message-attachments/text-301, lines-6). */
const ATTACHMENT: Limits = { characters: 300, lines: 5 };

/** What is left of a text, or of a piece of it, behind Show more. */
export interface Rest {
  type: "rest";
  children: DrawnNode[];
  /**
   * What stands there until then, when the text stops in the middle of a line: "…" and the text
   * before it, which `children` start with too. One text, as in Slack, so its letters are placed alike.
   */
  shown?: Text;
}

export type DrawnNode = MrkdwnNode | Rest;

/** Slack leaves no space before the dots (extra/fidelity/message-attachments/long-content). */
export const dotted = (text: string) => `${text.trimEnd()}…`;
const withDots = (text: string): Text => ({ type: "text", value: dotted(text) });

/** What the text shown so far has taken. */
export class Room {
  characters = 0;
  lines = 0;
  lineStart = true;
  stopped = false;
  constructor(private limits: Limits) {}

  /** Whether the text ends after a whole line, and so without dots. */
  outOfLines() {
    return this.lines >= this.limits.lines;
  }
  outOfCharacters() {
    return this.characters >= this.limits.characters;
  }
  full() {
    return this.outOfCharacters() || this.outOfLines();
  }
  /** Whether the text needs a button. */
  cut() {
    return this.stopped || this.outOfCharacters();
  }
  /** Takes something that is never cut in two, such as a mention, if it fits. */
  takeWhole(characters: number): boolean {
    if (this.full() || this.characters + characters > this.limits.characters) return false;
    this.take(characters);
    return true;
  }
  /** Takes as much of a text as fits, and returns where that ends. */
  takeText(value: string, breaks: boolean): number {
    let at = 0;
    for (const part of partsOf(value, breaks)) {
      const isBreak = breaks && part.endsWith("\n");
      if (this.outOfLines() || (!isBreak && this.outOfCharacters())) return at;
      if (isBreak) this.endLine();
      else this.take(1);
      at += part.length;
    }
    return at;
  }
  /** Ends the shown part at a node, of which it still shows `head`. */
  stop(node: MrkdwnNode, head = ""): Rest {
    this.stopped = true;
    return {
      type: "rest",
      children: [node],
      shown: this.outOfLines() ? undefined : withDots(head),
    };
  }
  take(characters: number) {
    this.characters += characters;
    this.lineStart = false;
  }
  /** Empty lines don't count. */
  endLine() {
    if (!this.lineStart) this.lines++;
    this.lineStart = true;
  }
}

/**
 * The nodes with everything past the limits in a {@link Rest}, and whether they need a button. As in
 * Slack that is so from 300 characters on, though nothing is hidden yet then (text-300). `nameOf`
 * gives the text a mention or a date shows; neither is cut in two.
 */
export function cutText(
  nodes: MrkdwnNode[],
  nameOf: (node: InlineNode) => string,
  { lineBreaks = true }: { lineBreaks?: boolean } = {},
): { nodes: DrawnNode[]; cut: boolean } {
  const room = new Room(ATTACHMENT);

  function list(from: MrkdwnNode[], breaks: boolean): DrawnNode[] {
    const out: DrawnNode[] = [];
    for (const [i, node] of from.entries()) {
      if (room.stopped) {
        out.push({ type: "rest", children: from.slice(i) });
        break;
      }
      const drawn = one(node, breaks);
      const [first] = drawn;
      const before = out.at(-1);
      // Cut in front of the node: the dots go in one text with what stands before them.
      if (first?.type === "rest" && first.shown && before?.type === "text") {
        out.pop();
        first.children.unshift(before);
        first.shown = withDots(before.value + first.shown.value.slice(0, -1));
      }
      out.push(...drawn);
    }
    return out;
  }

  /** `children` are cast: only what draws them knows of a {@link Rest}. */
  const inside = (from: MrkdwnNode[], breaks: boolean) => list(from, breaks) as InlineNode[];

  function one(node: MrkdwnNode, breaks: boolean): DrawnNode[] {
    if (node.type === "text") return text(node.value, breaks);
    const isBlock = node.type === "preformatted" || node.type === "quote";
    if (isBlock) room.endLine();
    if (room.full()) return [room.stop(node)];
    switch (node.type) {
      case "preformatted":
      case "quote": {
        const parts = node.type === "quote" ? node.children : codeParts(node);
        const children = inside(parts, true);
        room.endLine();
        return [{ ...node, children }];
      }
      case "bold":
      case "italic":
      case "strike":
        return [{ ...node, children: inside(node.children, breaks) }];
      case "code":
        return [{ ...node, children: inside(codeParts(node), false) }];
      case "link":
        return [
          {
            ...node,
            children: inside(node.children ?? [{ type: "text", value: node.url }], breaks),
          },
        ];
      default: {
        const length = node.type === "emoji" ? 1 : [...nameOf(node)].length;
        return room.takeWhole(length) ? [node] : [room.stop(node)];
      }
    }
  }

  function text(value: string, breaks: boolean): DrawnNode[] {
    const at = room.takeText(value, breaks);
    if (at === value.length) return [{ type: "text", value }];
    const head = value.slice(0, at);
    if (!room.outOfLines()) return [room.stop({ type: "text", value }, head)];
    return [{ type: "text", value: head }, room.stop({ type: "text", value: value.slice(at) })];
  }

  const drawn = list(nodes, lineBreaks);
  return { nodes: drawn, cut: room.cut() };
}

const codeParts = (node: { value: string; children?: InlineNode[] }): InlineNode[] =>
  node.children ?? [{ type: "text", value: node.value }];

/**
 * A text's characters, with an emoji as one. So is a run of line breaks, which is never cut in two.
 */
function partsOf(text: string, breaks: boolean): string[] {
  return splitTypedEmoji(text).flatMap((piece) => {
    if (typeof piece !== "string") return piece.text;
    if (!breaks) return [...piece];
    return piece.split(BREAKS).flatMap((part, i) => (i % 2 ? part : [...part]));
  });
}
