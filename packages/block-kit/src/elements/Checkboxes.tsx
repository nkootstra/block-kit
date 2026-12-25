import type { Checkboxes as CheckboxesElement, Option } from "@slack/types";
import { useState } from "react";
import { useConfirm } from "../confirm/useConfirm";
import { useBlockKitConfig } from "../context";
import { TextKeepingEmoji } from "../Text";
import { asString, objectsIn } from "../payloadValues";
import type { ElementProps } from "../types";
import { useInputLabelId, useRequiredProps } from "./inputBlockContext";
import { useFocusOnLoad } from "./useFocusOnLoad";
import { useDisabled } from "./disabled";
import { useClientLayoutEffect } from "../useClientLayoutEffect";

/** Two options are "the same" option when their values match, as Slack compares them. */
function sameOption(a: Option, b: Option) {
  return a.value === b.value;
}

export function Checkboxes({ element, blockId }: ElementProps<CheckboxesElement>) {
  const { setValue, dispatch } = useBlockKitConfig();
  const { ask, dialog } = useConfirm(element.confirm);
  const [selected, setSelected] = useState<Option[]>(() =>
    objectsIn<Option>(element.initial_options),
  );
  const actionId = element.action_id ?? "";
  const required = useRequiredProps();
  const labelId = useInputLabelId();
  const focusRef = useFocusOnLoad<HTMLInputElement>(element);
  const disabled = useDisabled();

  useClientLayoutEffect(() => {
    setValue(blockId, actionId, { type: "checkboxes", selected_options: selected });
    // Only on mount: report the initial value, exactly like Slack does when the surface loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = async (option: Option) => {
    // Slack asks both ways, and the box stays as it was until the answer
    // (extra/actions/select-confirm@uncheck-asks).
    if (!(await ask())) return;
    const isSelected = selected.some((o) => sameOption(o, option));
    const next = isSelected
      ? selected.filter((o) => !sameOption(o, option))
      : [...selected, option];
    setSelected(next);
    setValue(blockId, actionId, { type: "checkboxes", selected_options: next });
    dispatch({
      type: "checkboxes",
      action_id: actionId,
      block_id: blockId,
      selected_options: next,
      // Slack echoes the confirm dialog back in the action, as for a button.
      ...(element.confirm ? { confirm: element.confirm } : {}),
    });
  };

  return (
    <div className="sbk-checkboxes" role="group" aria-labelledby={labelId}>
      {objectsIn<Option>(element.options).map((option, i) => {
        const checked = selected.some((o) => sameOption(o, option));
        return (
          <label className="sbk-checkboxes__option" key={asString(option.value) ?? i}>
            <input
              ref={i === 0 ? focusRef : undefined}
              type="checkbox"
              className="sbk-checkboxes__input"
              checked={checked}
              onChange={() => toggle(option)}
              {...required}
              {...disabled}
            />
            {checked && <CheckboxMark />}
            <span className="sbk-checkboxes__body">
              <span className="sbk-checkboxes__text">
                <TextKeepingEmoji text={option.text} />
              </span>
              {option.description && (
                <span className="sbk-checkboxes__description">
                  <TextKeepingEmoji text={option.description} />
                </span>
              )}
            </span>
          </label>
        );
      })}
      {dialog}
    </div>
  );
}

/** The mark in a checked box. Our own drawing, tuned against Slack's pixels. */
function CheckboxMark() {
  return (
    <svg
      className="sbk-checkboxes__mark"
      viewBox="0 0 14 14"
      width="14"
      height="14"
      aria-hidden="true"
    >
      <path
        d="M4 7.5L6 9.5L10 4.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
