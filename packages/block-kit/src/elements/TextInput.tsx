import { useEffect, useId, useRef, useState } from "react";
import { useBlockKitConfig } from "../context";
import { CHARACTER_DISPATCH_DELAY } from "./characterDispatch";
import { EmailIcon, LinkGlyphIcon } from "../icons";
import { shortcodeText } from "../emoji/EmojiText";
import { asString } from "../payloadValues";
import type { ElementProps, Json } from "../types";
import { FontIcon } from "./FontIcon";
import { useFocusOnLoad } from "./useFocusOnLoad";
import { useClientLayoutEffect } from "../useClientLayoutEffect";
import {
  useInputFieldId,
  useInputLabelId,
  useInvalidProps,
  useRequiredProps,
} from "./inputBlockContext";
import { isComposing } from "./isComposing";
import { useDisabled } from "./disabled";

export interface TextInputElement extends Json {
  type: "plain_text_input" | "email_text_input" | "url_text_input" | "number_input";
  action_id?: string;
  initial_value?: string;
  placeholder?: { type: "plain_text"; text: string };
  multiline?: boolean;
  min_length?: number;
  max_length?: number;
  is_decimal_allowed?: boolean;
  min_value?: string;
  max_value?: string;
  dispatch_action_config?: { trigger_actions_on?: ("on_enter_pressed" | "on_character_entered")[] };
  /** Set by the owning `input` block (Slack's block-level `dispatch_action` flag); not part of
   * the Block Kit element schema, so it's read via an internal field rather than exported. */
  __dispatchAction?: boolean;
}

/** The Builder's placeholder for a field that sets none. */
const DEFAULT_PLACEHOLDER: Record<TextInputElement["type"], string> = {
  plain_text_input: "Write something",
  email_text_input: "Enter an email address",
  url_text_input: "Enter a URL",
  number_input: "Enter a number",
};

const HTML_TYPE: Record<TextInputElement["type"], string> = {
  plain_text_input: "text",
  email_text_input: "email",
  url_text_input: "url",
  number_input: "number",
};

let measureContext: OffscreenCanvasRenderingContext2D | null | undefined;

/** The room Slack keeps for the count, shown or hidden: the number in the field's font, plus 12px each side.
 * Undefined where there's no canvas to measure with, leaving the stylesheet's 40px. */
function countRoom(field: HTMLElement, remaining: number): number | undefined {
  if (measureContext === undefined)
    measureContext =
      typeof OffscreenCanvas === "undefined" ? null : new OffscreenCanvas(0, 0).getContext("2d");
  if (!measureContext) return undefined;
  const style = getComputedStyle(field);
  measureContext.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  return measureContext.measureText(String(remaining)).width + 24;
}

/**
 * What only a number input has. Slack's is a browser number field between `min_value` and
 * `max_value` (extra/input/text-inputs), so the browser decides what each key does in it, as in
 * Slack. Its text can't be read by a script, and needn't be: a browser reports the number it shows,
 * or no value at all with `validity.badInput` (Chrome, Firefox and Safari, measured).
 */
function numberProps(element: TextInputElement) {
  const decimal = element.is_decimal_allowed === true;
  return {
    inputMode: decimal ? ("decimal" as const) : ("numeric" as const),
    min: asString(element.min_value),
    max: asString(element.max_value),
    // Without it the browser counts a decimal as invalid, and a form around the field won't submit.
    step: decimal ? "any" : undefined,
  };
}

/**
 * Whether a number field holds something no action should send: text that is no number, whose value
 * is empty, or a decimal where only whole numbers are allowed. A modal's Submit says so instead.
 */
function notItsNumber(element: TextInputElement, field: HTMLInputElement): boolean {
  if (element.type !== "number_input") return false;
  if (field.validity.badInput) return true;
  return element.is_decimal_allowed !== true && !Number.isInteger(Number(field.value));
}

/** The text a field starts with. A number input also takes a JSON number, as the number it is. */
function initialText({ type, initial_value }: TextInputElement): string | undefined {
  const given: unknown = initial_value;
  return type === "number_input" && typeof given === "number" ? String(given) : asString(given);
}

export function TextInput({ element, blockId }: ElementProps<TextInputElement>) {
  const { setValue, dispatch, surface } = useBlockKitConfig();
  // Slack's Builder uses a taller "medium" control (36px, more horizontal padding) for a modal
  // or Home tab form; the message-surface preview uses a smaller 28px control.
  const medium = surface !== "message";
  const sizeClass = medium ? " sbk-text-input--medium" : "";
  const [value, setLocalValue] = useState(initialText(element) ?? "");
  // Slack counts only once the text has been edited: an untouched initial_value shows no count.
  const [edited, setEdited] = useState(false);
  const invalid = useInvalidProps();
  const disabled = useDisabled();
  const required = useRequiredProps();
  const focusRef = useFocusOnLoad<HTMLInputElement & HTMLTextAreaElement>(
    element as { focus_on_load?: boolean },
  );
  const actionId = element.action_id ?? "";
  const dispatchEnabled = element.__dispatchAction === true;
  const configured = element.dispatch_action_config?.trigger_actions_on;
  const triggers = Array.isArray(configured) ? configured : ["on_enter_pressed"];

  // When it mounts, and when `views.update` makes it another kind of text field, which keeps its text.
  useClientLayoutEffect(() => {
    if (value === "" && initialText(element) === undefined) return;
    // A number field stays empty for text that is no number to the browser, such as "5." or "1,5".
    const refused = element.type === "number_input" && focusRef.current?.value === "";
    if (refused) {
      clearTimeout(typing.current);
      setLocalValue("");
    }
    report(refused ? "" : value);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [element.type]);

  function report(next: string) {
    setValue(blockId, actionId, { type: element.type, value: next });
  }

  function fire(next: string) {
    clearTimeout(typing.current);
    dispatch({ type: element.type, action_id: actionId, block_id: blockId, value: next });
  }

  // on_character_entered: one action with the full value once typing pauses, as Slack coalesces
  // keystrokes. An Enter dispatch sends at once and drops the pending one.
  const typing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(typing.current), []);
  function fireAfterPause(next: string) {
    clearTimeout(typing.current);
    typing.current = setTimeout(() => fire(next), CHARACTER_DISPATCH_DELAY);
  }

  function onChange(next: string, sendable = true) {
    setLocalValue(next);
    setEdited(true);
    report(next);
    if (!sendable) clearTimeout(typing.current);
    else if (dispatchEnabled && triggers.includes("on_character_entered")) fireAfterPause(next);
  }

  // Slack doesn't cut typing off at max_length: it counts the characters left inside the field,
  // below zero past the limit, and marks the field invalid there or under min_length (once
  // something is typed). Enter sends nothing while the text is out of bounds.
  // The length is JavaScript's own, as in the check on Submit (validation.ts): a plain emoji takes 2,
  // one with a skin tone and a flag 4, a joined one more (extra/modal/emoji-length@count-*).
  const length = value.length;
  const tooLong = element.max_length !== undefined && length > element.max_length;
  const tooShort = element.min_length !== undefined && length > 0 && length < element.min_length;
  const outOfBounds = tooLong || tooShort;
  const remaining =
    element.max_length !== undefined && length > 0 ? element.max_length - length : undefined;
  // Slack reserves the count's room and points aria-describedby at it from the start, but leaves
  // the count itself (and its "N characters remaining" text) out until the text is edited. The
  // stylesheet hides the count while the field doesn't have the focus.
  const showCount = remaining !== undefined && edited;
  // Slack widens the field's right padding to the count's room, so text never runs under it: 12px
  // either side of the number in the field's own font, with the count shown or not (32.7px for "8" in
  // a 15px field, extra/modal/emoji-length@count-joined; 41.4px for "20", extra/fidelity/
  // plain-text-input/long-content), so an untouched value wraps where Slack's does.
  const [countWidth, setCountWidth] = useState<number | undefined>(undefined);
  useClientLayoutEffect(() => {
    const measure = () => {
      const field = focusRef.current;
      setCountWidth(remaining !== undefined && field ? countRoom(field, remaining) : undefined);
    };
    measure();
    // A canvas measures in a fallback font until the web font arrives.
    let current = true;
    void document.fonts?.ready.then(() => current && measure());
    return () => {
      current = false;
    };
  }, [remaining]);
  const countId = useId();

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    if (
      e.key === "Enter" &&
      !isComposing(e) &&
      !element.multiline &&
      dispatchEnabled &&
      triggers.includes("on_enter_pressed") &&
      !outOfBounds &&
      !notItsNumber(element, e.currentTarget as HTMLInputElement)
    ) {
      fire(value);
    }
  }

  // Slack's Builder preview shows a default placeholder for any text-like input that doesn't
  // specify its own, rather than leaving the field visually empty.
  // Slack leaves a disabled field's out, its own too (extra/modal/disabled-more-inputs).
  const placeholder = disabled
    ? ""
    : (shortcodeText(element.placeholder) ?? DEFAULT_PLACEHOLDER[element.type]);

  const labelId = useInputLabelId();
  const fieldId = useInputFieldId();
  const described = [disabled?.["aria-describedby"], invalid["aria-describedby"]].filter(Boolean);
  const commonProps = {
    id: fieldId,
    className: `sbk-text-input${sizeClass}${remaining !== undefined ? " sbk-text-input--counted" : ""}`,
    value,
    placeholder,
    onKeyDown,
    ref: focusRef,
    // In an input block Slack labels the field by the block's label.
    ...(labelId ? { "aria-labelledby": labelId } : { "aria-label": element.action_id }),
    ...required,
    ...invalid,
    ...(disabled && { ...disabled, readOnly: true, "aria-describedby": described.join(" ") }),
    ...(outOfBounds ? { "aria-invalid": true as const } : {}),
    ...(remaining !== undefined
      ? {
          "aria-describedby": [...described, countId].join(" "),
          style: countWidth !== undefined ? { paddingInlineEnd: countWidth } : undefined,
        }
      : {}),
  };

  // The visible count is the bare number; screen readers get "N characters remaining" through
  // aria-describedby, as in Slack.
  const count =
    remaining !== undefined && showCount ? (
      <>
        <span
          className={`sbk-text-input__count${remaining < 0 ? " sbk-text-input__count--over" : ""}`}
          aria-hidden="true"
        >
          {remaining}
        </span>
        <span id={countId} className="sbk-visually-hidden">
          {`${remaining} characters remaining`}
        </span>
      </>
    ) : null;

  // Slack's Builder prefixes email/url inputs with a small leading icon (envelope / link) inside
  // the closed control, before the placeholder or value.
  const iconClass = `sbk-text-input__icon${medium ? " sbk-text-input__icon--medium" : ""}`;
  const leadingIcon =
    element.type === "email_text_input" ? (
      <FontIcon className={iconClass} icon="envelope">
        <EmailIcon />
      </FontIcon>
    ) : element.type === "url_text_input" ? (
      <FontIcon className={`${iconClass} sbk-text-input__icon--link`} icon="link">
        <LinkGlyphIcon />
      </FontIcon>
    ) : null;

  if (element.multiline) {
    const textarea = (
      <textarea
        {...commonProps}
        className={`${commonProps.className} sbk-text-input--multiline`}
        onChange={(e) => onChange(e.target.value)}
      />
    );
    // Wrapped whenever there's a limit, so the field isn't remounted (losing focus) when the
    // counter first appears.
    return element.max_length !== undefined ? (
      <div className="sbk-text-input__wrap sbk-text-input__wrap--multiline">
        {textarea}
        {count}
      </div>
    ) : (
      textarea
    );
  }

  const input = (
    <input
      {...commonProps}
      type={HTML_TYPE[element.type]}
      {...(element.type === "number_input" ? numberProps(element) : {})}
      onChange={(e) => onChange(e.target.value, !notItsNumber(element, e.target))}
      onInput={(e) => {
        // React calls no onChange while the value stays "", as between no text and a lone "-".
        const field = e.currentTarget;
        if (element.type === "number_input" && field.value === "" && value === "")
          onChange("", !notItsNumber(element, field));
      }}
    />
  );

  if (!leadingIcon && element.max_length === undefined) return input;

  return (
    <div className={`sbk-text-input__wrap${leadingIcon ? " sbk-text-input__wrap--icon" : ""}`}>
      {leadingIcon}
      {input}
      {count}
    </div>
  );
}
