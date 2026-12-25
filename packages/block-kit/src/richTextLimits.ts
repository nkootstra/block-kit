import type { RichTextBlockElement, RichTextElement, RichTextSection } from "@slack/types";
import { asString, objectsIn } from "./payloadValues";
import { dotted, Room } from "./textLimits";

/** In a task's details or output (extra/fidelity/task-card/long-details). */
const TASK = { characters: 250, lines: 3 };

/** What is left of a section, or of another part, behind Show more. */
export interface RestLeaf {
  type: "rest";
  elements: RichTextElement[];
  /** What stands there until then when the text stops in the middle of a line: its start and "…". */
  shown?: RichTextElement;
}

/** An item of a list that waits behind Show more. */
export type RestItem = RichTextSection & { hidden?: boolean };

/** Whether a section has only emoji, which are drawn larger. */
export const isJumbo = (elements: RichTextElement[]) =>
  elements.some((el) => el.type === "emoji") &&
  elements.every(
    (el) =>
      el.type === "emoji" ||
      (el.type === "text" && (typeof el.text !== "string" || el.text.trim() === "")),
  );

const isEmpty = (elements: RichTextElement[]) =>
  elements.every((el) => el.type === "text" && !asString(el.text)?.trim());

/**
 * A task's text up to the limits, the parts after that, and whether it needs a button. In the part
 * where it stops, a {@link RestLeaf} holds what follows, and later items of a list are `hidden`.
 * `textOf` gives the text a mention or a date shows; neither is cut in two.
 */
export function cutRichText(
  parts: RichTextBlockElement[],
  textOf: (leaf: RichTextElement) => string,
): { shown: RichTextBlockElement[]; rest: RichTextBlockElement[]; cut: boolean } {
  const room = new Room(TASK);

  function leaves(elements: RichTextElement[]): RichTextElement[] {
    const out: RichTextElement[] = [];
    for (const [i, el] of elements.entries()) {
      const text = el.type === "text" || el.type === "link" ? shownText(el) : undefined;
      const at = text === undefined ? 0 : room.takeText(text, true);
      if (text === undefined) {
        // An emoji is one character, and so is what shows no text, such as an unknown person.
        if (room.takeWhole(Math.max([...textOf(el)].length, 1))) {
          out.push(el);
          continue;
        }
      } else if (at === text.length) {
        out.push(el);
        continue;
      }
      room.stopped = true;
      const rest: RestLeaf = { type: "rest", elements: elements.slice(i) };
      const head = text?.slice(0, at) ?? "";
      if (room.outOfLines()) {
        // The break after the last line goes with what follows it.
        const line = head.replace(/(\r?\n)+$/, "");
        if (line) {
          out.push({ ...el, text: line } as RichTextElement);
          rest.elements = [
            { ...el, text: text!.slice(line.length) } as RichTextElement,
            ...elements.slice(i + 1),
          ];
        }
      } else if (head) {
        rest.shown = { ...el, text: dotted(head) } as RichTextElement;
      } else {
        // Cut in front of the element: the dots go in one text with what stands before them.
        const before = out.at(-1);
        if (before?.type === "text") {
          out.pop();
          rest.elements.unshift(before);
        }
        rest.shown =
          before?.type === "text"
            ? { ...before, text: dotted(before.text) }
            : { type: "text", text: "…" };
      }
      // Only what draws a section knows of a rest.
      out.push(rest as unknown as RichTextElement);
      break;
    }
    return out;
  }

  /** One section, item, quote or code block: a line, and more with breaks in it. */
  function part<T extends { elements: unknown[] }>(from: T): T | undefined {
    const elements = objectsIn<RichTextElement>(from.elements);
    if (isEmpty(elements)) return from;
    if (room.stopped || room.full()) {
      room.stopped = true;
      return undefined;
    }
    const cut = isJumbo(elements) ? elements : leaves(elements);
    if (cut === elements) for (const _ of elements) room.take(1);
    room.endLine();
    return { ...from, elements: cut };
  }

  const shown: RichTextBlockElement[] = [];
  for (const [i, from] of parts.entries()) {
    // Lists after each other are drawn as one, so all of them stay in place.
    const continues = from.type === "rich_text_list" && shown.at(-1)?.type === "rich_text_list";
    if (room.stopped && !continues) return { shown, rest: parts.slice(i), cut: true };
    if (from.type === "rich_text_list") {
      const elements = objectsIn<RichTextSection>(from.elements).map(
        (item): RestItem => part(item) ?? { ...item, hidden: true },
      );
      shown.push({ ...from, elements });
      continue;
    }
    const drawn = part(from as { elements: unknown[] });
    if (!drawn) return { shown, rest: parts.slice(i), cut: true };
    shown.push(drawn as RichTextBlockElement);
  }
  return { shown, rest: [], cut: room.cut() };
}

const shownText = (el: { text?: unknown; url?: unknown }) =>
  asString(el.text) || asString(el.url) || "";
