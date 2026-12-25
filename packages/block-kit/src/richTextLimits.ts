import type { RichTextBlockElement, RichTextElement, RichTextSection } from "@slack/types";
import { asString, objectsIn } from "./payloadValues";
import { splitTypedEmoji } from "./emoji/typed";

/**
 * How much of a task's details or output Slack shows at first (extra/fidelity/task-card/long-details,
 * long-rich). It counts otherwise than in an attachment: a character typed as an emoji has the length
 * JavaScript gives it, and an empty line is a line, also one after the last line break.
 */
const MAX_CHARACTERS = 250;
const MAX_LINES = 3;
/**
 * No more of a text than this is split into characters: what can show, its line breaks, and an emoji
 * after them in one piece.
 */
const ENOUGH = MAX_CHARACTERS + 150;
/** A letter with the accents typed after it, which stay with it. */
const LETTERS = /\P{M}\p{M}*|\p{M}+/gu;

/** What is left of a section, or of another part, behind Show more. */
export interface RestLeaf {
  type: "rest";
  elements: RichTextElement[];
  /** What stands there until then: as much as fits of the first element, and "…". */
  shown: RichTextElement[];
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

type TextLeaf = Extract<RichTextElement, { type: "text" | "link" }>;
const isText = (el: RichTextElement | undefined): el is TextLeaf =>
  el?.type === "text" || el?.type === "link";
const textIn = (el: TextLeaf) =>
  asString(el.text) || (el.type === "link" ? asString(el.url) : "") || "";

/** The emoji, letters and line breaks of a text, each whole. */
const splitText = (text: string): string[] =>
  splitTypedEmoji(text).flatMap((piece) =>
    typeof piece === "string"
      ? piece.split(/(\r?\n)/).flatMap((part, i) => (i % 2 ? part : (part.match(LETTERS) ?? [])))
      : piece.text,
  );

/**
 * A task's text up to the limits, the parts after that, and whether anything is left out. In the part
 * where it stops, a {@link RestLeaf} holds what follows, and later items of a list are `hidden`.
 * `textOf` gives the text a mention or a date shows; neither is cut in two.
 */
export function cutRichText(
  parts: RichTextBlockElement[],
  textOf: (leaf: RichTextElement) => string,
): { shown: RichTextBlockElement[]; rest: RichTextBlockElement[]; cut: boolean } {
  let characters = 0;
  let lines = 0;
  let stopped = false;

  /** Takes as much of a text as fits, and returns where that ends and whether a line does too. */
  function take(text: string): { at: number; atLine: boolean } {
    let at = 0;
    for (const one of splitText(text.slice(0, ENOUGH))) {
      const isBreak = one.endsWith("\n");
      if (isBreak && lines === MAX_LINES) return { at, atLine: true };
      if (!isBreak && characters + one.length > MAX_CHARACTERS) return { at, atLine: false };
      if (isBreak) lines++;
      else characters += one.length;
      at += one.length;
    }
    return { at, atLine: false };
  }

  function cutLeaves(elements: RichTextElement[]): RichTextElement[] {
    for (const [i, el] of elements.entries()) {
      if (!isText(el)) {
        // Shown whole when it starts within the limit. What has no text, such as an emoji, is one.
        if (characters < MAX_CHARACTERS) {
          characters += Math.max(textOf(el).length, 1);
          continue;
        }
        return stop(elements, i);
      }
      const text = textIn(el);
      const { at, atLine } = take(text);
      if (at < text.length) return stop(elements, i, text.slice(0, at), atLine);
    }
    return elements;
  }

  /** The elements up to the one at `i`, of which `head` still shows. */
  function stop(elements: RichTextElement[], i: number, head = "", atLine = false) {
    stopped = true;
    let from = i;
    let start = head;
    // Cut in front of it: what stands before it is what the dots follow.
    const before = elements[i - 1];
    if (!start && !atLine && isText(before)) {
      from = i - 1;
      start = textIn(before);
    }
    // A cut after a whole line has no dots. Others replace the spaces and periods before them.
    const dropped = atLine ? /[\r\n]/ : /[\s.]/;
    let end = start.length;
    while (end > 0 && dropped.test(start.charAt(end - 1))) end--;
    start = start.slice(0, end);
    const rest: RestLeaf = {
      type: "rest",
      elements: elements.slice(from),
      shown: [
        ...(start ? [{ ...elements[from], text: start } as RichTextElement] : []),
        ...(atLine ? [] : [{ type: "text" as const, text: "…" }]),
      ],
    };
    // Only what draws a section knows of a rest.
    return [...elements.slice(0, from), rest as unknown as RichTextElement];
  }

  /** A section, item, quote or code block: a line, and more with breaks in it. */
  function part<T extends { elements: unknown[] }>(from: T): T | undefined {
    if (stopped || lines === MAX_LINES) {
      stopped = true;
      return undefined;
    }
    lines++;
    const elements = objectsIn<RichTextElement>(from.elements);
    if (!isJumbo(elements)) return { ...from, elements: cutLeaves(elements) };
    characters += elements.length;
    return from;
  }

  const shown: RichTextBlockElement[] = [];
  for (const [i, from] of parts.entries()) {
    // Lists after each other are drawn as one, so all of them stay in place.
    const continues = from.type === "rich_text_list" && shown.at(-1)?.type === "rich_text_list";
    if (stopped && !continues) return { shown, rest: parts.slice(i), cut: true };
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
  return { shown, rest: [], cut: stopped };
}
