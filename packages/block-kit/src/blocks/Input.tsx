import type { InputBlock, PlainTextElement } from "@slack/types";
import { useId } from "react";
import { SuppressActions, useBlockKitConfig } from "../context";
import { Element } from "../elements/Element";
import { emptyState } from "../elements/emptyState";
import {
  InputBlockContext,
  InputLabelContext,
  InputErrorContext,
  InputFieldIdContext,
  InputOptionalContext,
} from "../elements/inputBlockContext";
import { ReturnIcon } from "../icons";
import { asArray, asObject, asString, own } from "../payloadValues";
import { Text } from "../Text";
import type { BlockProps, Json } from "../types";
import { useClientLayoutEffect } from "../useClientLayoutEffect";

/**
 * Slack trims the end of a hint and adds a period, which is part of its text, unless its last
 * character is one of these. "…", ":", ")", an emoji (extra/modal/hint-endings), a closing quote and
 * "؟", "？" and "！" do get one (extra/modal/hint-endings-scripts).
 */
const ENDED = /[.?!。]$/;

function withPeriod(hint: PlainTextElement): PlainTextElement {
  const text = asString(hint.text)?.trimEnd();
  if (!text) return hint;
  return { ...hint, text: ENDED.test(text) ? text : `${text}.` };
}

/** Slack's Builder preview adds a "Press 'enter' to submit" hint below a single-line plain text
 * input whose owning `input` block dispatches on the (default) `on_enter_pressed` trigger; with
 * the block's own `hint`, both share one line. Nothing is added for `on_character_entered`-only
 * dispatch, for multiline inputs (Enter inserts a newline there), or for number, URL and email
 * inputs, which dispatch on Enter without it (extra/payloads/dispatch-inputs). */
function dispatchHint(block: InputBlock): boolean {
  if (block.dispatch_action !== true) return false;
  const element = asObject<Json>(block.element);
  if (element?.type !== "plain_text_input") return false;
  if (element.multiline === true) return false;
  const config = asObject(element.dispatch_action_config);
  const triggers = config?.trigger_actions_on ?? ["on_enter_pressed"];
  return asArray(triggers).includes("on_enter_pressed");
}

/**
 * The elements with one field, which Slack's `label` points at. The others are a group or several
 * fields that take the label as their name (the `modal-input` references).
 */
const ONE_FIELD = new Set([
  "plain_text_input",
  "email_text_input",
  "url_text_input",
  "number_input",
  "static_select",
  "external_select",
  "users_select",
  "conversations_select",
  "channels_select",
  "datepicker",
  "timepicker",
]);

/**
 * The elements Slack names with a `legend`, which has a space before "(optional)" as well as the
 * margin that sets it off in a `label` (extra/modal/optional-inputs, extra/modal/optional-groups).
 */
const HAS_LEGEND = new Set(["file_input", "checkboxes", "radio_buttons"]);

/**
 * Slack's form field wrapper: label (+"(optional)" suffix), the element itself, an optional hint
 * below it, and a validation error (from `errors[block_id]`, as returned by `response_action:
 * "errors"`) shown in red beneath everything. Without `dispatch_action` the element sends no
 * `block_actions`, as in Slack. The flag is also stamped onto the element as an internal
 * `__dispatchAction` field, since text inputs need it to pick their triggers.
 */
export function Input({ block, blockId }: BlockProps<InputBlock>) {
  const { errors, surface, seedValue } = useBlockKitConfig();
  const blockElement = asObject<Json>(block.element) ?? ({} as Json);
  const element = { ...blockElement, __dispatchAction: block.dispatch_action === true };
  // In a view, Slack's state lists every input, an untouched one with its empty value. Effects run
  // children first, so an element's initial value is already recorded and this only fills a gap.
  const elementType = blockElement.type as string;
  const actionId = asString(blockElement.action_id) ?? "";
  useClientLayoutEffect(() => {
    if (surface === "message") return;
    const empty = emptyState(elementType);
    if (empty) seedValue(blockId, actionId, empty);
  }, [surface, elementType, blockId, actionId, seedValue]);
  const error = own(errors, blockId);
  const errorId = useId();
  const labelId = useId();
  const id = useId();
  const fieldId = ONE_FIELD.has(elementType) ? id : undefined;
  const Label = fieldId ? "label" : "div";
  const showDispatchHint = dispatchHint(block);
  // Slack's Builder preview never shows the "(optional)" suffix on the message-surface preview
  // (an `input` block there only ever appears inside a workflow step, where it's implied); it
  // only renders it for a modal/Home tab form.
  const showOptional = block.optional && surface !== "message";
  const spaceBeforeOptional = HAS_LEGEND.has(elementType);

  return (
    <div className={`sbk-input${error ? " sbk-input--error" : ""}`}>
      <Label className="sbk-input__label" id={labelId} htmlFor={fieldId}>
        <Text text={block.label} />
        {showOptional && (
          <>
            {spaceBeforeOptional ? " " : <span className="sbk-input__optional-space"> </span>}
            <span className="sbk-input__optional">(optional)</span>
          </>
        )}
      </Label>
      <div className="sbk-input__element">
        <InputBlockContext.Provider value={true}>
          <InputLabelContext.Provider value={labelId}>
            <InputFieldIdContext.Provider value={fieldId}>
              <InputOptionalContext.Provider value={block.optional === true}>
                <InputErrorContext.Provider value={error ? errorId : undefined}>
                  {block.dispatch_action === true ? (
                    <Element element={element} blockId={blockId} />
                  ) : (
                    <SuppressActions>
                      <Element element={element} blockId={blockId} />
                    </SuppressActions>
                  )}
                </InputErrorContext.Provider>
              </InputOptionalContext.Provider>
            </InputFieldIdContext.Provider>
          </InputLabelContext.Provider>
        </InputBlockContext.Provider>
      </div>
      {(block.hint || showDispatchHint) && (
        <div className="sbk-input__hint">
          {block.hint && (
            <span className="sbk-input__hint-text">
              <Text text={withPeriod(block.hint)} />
            </span>
          )}
          {showDispatchHint && (
            <>
              {block.hint && " "}
              <span className="sbk-input__hint-text sbk-input__hint-text--dispatch">
                <span className="sbk-input__hint-icon">
                  <ReturnIcon />
                </span>{" "}
                Press 'enter' to submit
              </span>
            </>
          )}
        </div>
      )}
      {error && (
        <div className="sbk-input__error" id={errorId}>
          {error}
        </div>
      )}
    </div>
  );
}
