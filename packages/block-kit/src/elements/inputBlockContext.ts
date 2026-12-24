import { createContext, useContext } from "react";
import { useBlockKitConfig } from "../context";

/** True while rendering the element of an `input` block, where Slack lays some elements out differently. */
export const InputBlockContext = createContext(false);

export function useInInputBlock(): boolean {
  return useContext(InputBlockContext);
}

/** True while rendering the element of an `input` block marked `optional`, which Slack lets the user empty. */
export const InputOptionalContext = createContext(false);

export function useInOptionalInput(): boolean {
  return useContext(InputOptionalContext);
}

/**
 * True for an `input` block's element that Slack lets the user empty with "Clear selection": an
 * optional input, or any input on the message surface, where Slack treats inputs as optional (it
 * shows no "(optional)" suffix there either). Measured in Block Kit Builder's references.
 */
export function useInClearableInput(): boolean {
  const inInput = useContext(InputBlockContext);
  const optional = useContext(InputOptionalContext);
  const { surface } = useBlockKitConfig();
  return inInput && (optional || surface === "message");
}

/**
 * Props for the control of an `input` block that has to be filled in, so a screen reader says so, as
 * Slack's does. Not the browser's `required`, which would stop a form around it with a message of
 * its own.
 */
export function useRequiredProps(): { "aria-required"?: true } {
  const inInput = useContext(InputBlockContext);
  const clearable = useInClearableInput();
  return inInput && !clearable ? { "aria-required": true } : {};
}

/** True while rendering the elements of a modal's actions block, whose fields Slack draws small. */
export const SmallFieldContext = createContext(false);

/**
 * True where Slack draws its medium (36px) field: in modals and on App Home, except in a modal's
 * actions block (`extra/modal/actions-blocks`). Messages have the small (28px) one.
 */
export function useMediumField(): boolean {
  const small = useContext(SmallFieldContext);
  const { surface } = useBlockKitConfig();
  return surface !== "message" && !small;
}

/**
 * The id of the `input` block's label. Slack labels the block's text fields and time picker by
 * it (`aria-labelledby`), so a screen reader reads the label the user sees.
 */
export const InputLabelContext = createContext<string | undefined>(undefined);

export function useInputLabelId(): string | undefined {
  return useContext(InputLabelContext);
}

/**
 * The id for the field the `input` block's `label` element points at, so that a click on the label
 * goes to the field. Undefined outside an input block, and for an element with no single field.
 */
export const InputFieldIdContext = createContext<string | undefined>(undefined);

export function useInputFieldId(): string | undefined {
  return useContext(InputFieldIdContext);
}

/** The id of the error shown under an `input` block's element, while it has one. */
export const InputErrorContext = createContext<string | undefined>(undefined);

/**
 * Props for the element's focusable control: an `input` block with an error marks it invalid,
 * which also gives it Slack's red focus ring, and describes it with the error text.
 */
export function useInvalidProps(): { "aria-invalid"?: true; "aria-describedby"?: string } {
  const errorId = useContext(InputErrorContext);
  return errorId ? { "aria-invalid": true, "aria-describedby": errorId } : {};
}
