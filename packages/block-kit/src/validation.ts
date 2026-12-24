import { layoutBlocks } from "./blocks/layoutItems";
import type { ElementState, StateValues } from "./context";
import { asObject, asString, blockIdOf, MAX_BLOCK_DEPTH, objectsIn, own } from "./payloadValues";
import type { Json } from "./types";

/**
 * The checks Slack's client runs on a modal before it sends `view_submission`: required inputs,
 * text length, number format/range, and email/URL format. A failing field shows its message under
 * the input and the submission never reaches the app.
 *
 * Slack doesn't document the exact wording; these follow its client's phrasing as closely as we
 * know it and live here so they can be adjusted in one place.
 */
export const VALIDATION_MESSAGES = {
  required: "Please complete this required field.",
  minLength: (n: number) => `Please enter at least ${n} character${n === 1 ? "" : "s"}.`,
  maxLength: (n: number) => `Please enter no more than ${n} character${n === 1 ? "" : "s"}.`,
  number: "Please enter a number.",
  wholeNumber: "Please enter a whole number.",
  minValue: (min: string) => `Please enter a number greater than or equal to ${min}.`,
  maxValue: (max: string) => `Please enter a number less than or equal to ${max}.`,
  email: "Please enter a valid email address.",
  url: "Please enter a valid URL.",
};

/** Same rule as `<input type="email">`: something@something, no spaces. */
const EMAIL = /^[^\s@]+@[^\s@]+$/;

/** Whether a rich_text value holds any non-blank text, or anything that isn't text (a mention, emoji…). */
function hasText(node: unknown): boolean {
  if (!node || typeof node !== "object") return false;
  const { type, text, elements } = node as Json;
  if (type === "text") return typeof text === "string" && text.trim() !== "";
  if (Array.isArray(elements)) return elements.some(hasText);
  return type !== "rich_text" && !(typeof type === "string" && type.startsWith("rich_text_"));
}

function isEmpty(state: ElementState | undefined): boolean {
  if (!state) return true;
  return Object.entries(state).every(([key, value]) => {
    if (key === "type") return true;
    if (value === null || value === undefined || value === "") return true;
    if (Array.isArray(value)) return value.length === 0;
    // rich_text_input: a rich_text block whose sections hold no text at all.
    if (typeof value === "object" && (value as Json).type === "rich_text") {
      return !hasText(value);
    }
    return false;
  });
}

function isUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function checkValue(element: Json, value: string): string | undefined {
  switch (element.type) {
    case "plain_text_input": {
      if (typeof element.min_length === "number" && value.length < element.min_length) {
        return VALIDATION_MESSAGES.minLength(element.min_length);
      }
      if (typeof element.max_length === "number" && value.length > element.max_length) {
        return VALIDATION_MESSAGES.maxLength(element.max_length);
      }
      return undefined;
    }
    case "email_text_input":
      return EMAIL.test(value) ? undefined : VALIDATION_MESSAGES.email;
    case "url_text_input":
      return isUrl(value) ? undefined : VALIDATION_MESSAGES.url;
    case "number_input": {
      const n = Number(value);
      if (value.trim() === "" || Number.isNaN(n)) return VALIDATION_MESSAGES.number;
      if (!element.is_decimal_allowed && !Number.isInteger(n)) {
        return VALIDATION_MESSAGES.wholeNumber;
      }
      if (element.min_value !== undefined && n < Number(element.min_value)) {
        return VALIDATION_MESSAGES.minValue(String(element.min_value));
      }
      if (element.max_value !== undefined && n > Number(element.max_value)) {
        return VALIDATION_MESSAGES.maxValue(String(element.max_value));
      }
      return undefined;
    }
    default:
      return undefined;
  }
}

/** The blocks a container, callout or layout draws, in the order their generated IDs count. */
function heldBlocks(block: Json): Json[] {
  return block.type === "container" || block.type === "callout"
    ? objectsIn<Json>(block.child_blocks)
    : layoutBlocks(block);
}

/**
 * Validates a view's `input` blocks against `state.values` the way Slack's client does before a
 * submission. Returns errors keyed by block_id (the shape of `response_action: "errors"`); empty
 * when the view may be submitted.
 */
export function validateView(
  blocks: readonly Json[] | readonly unknown[],
  state: StateValues,
): Record<string, string> {
  const errors: Record<string, string> = {};
  // Defined, not assigned: a block_id of `__proto__` stays an own key, as `response_action` JSON has it.
  const setError = (blockId: string, error: string) =>
    Object.defineProperty(errors, blockId, {
      value: error,
      enumerable: true,
      writable: true,
      configurable: true,
    });
  // Own keys only: a block_id or action_id such as `constructor` would find Object.prototype's.
  const validate = (block: Json, index: number, depth: number, parentId?: string) => {
    if (depth >= MAX_BLOCK_DEPTH) return;
    const blockId = blockIdOf(block, index, parentId);
    heldBlocks(block).forEach((child, i) => validate(child, i, depth + 1, blockId));
    const element = asObject<Json>(block.element);
    if (block.type !== "input" || !element) return;
    const row = asObject<Record<string, ElementState>>(own(state, blockId));
    const entry = row && own(row, asString(element.action_id) ?? "");

    if (isEmpty(entry)) {
      if (!block.optional) setError(blockId, VALIDATION_MESSAGES.required);
      return;
    }
    const value = entry?.value;
    if (typeof value === "string") {
      const error = checkValue(element, value);
      if (error) setError(blockId, error);
    }
  };
  objectsIn<Json>(blocks).forEach((block, index) => validate(block, index, 0));
  return errors;
}
