import type { Option, RadioButtons as RadioButtonsElement } from "@slack/types";
import { useId, useState } from "react";
import { useConfirm } from "../confirm/useConfirm";
import { useBlockKitConfig } from "../context";
import { TextKeepingEmoji } from "../Text";
import { asObject, asString, objectsIn } from "../payloadValues";
import type { ElementProps } from "../types";
import { useInputLabelId, useRequiredProps } from "./inputBlockContext";
import { useFocusOnLoad } from "./useFocusOnLoad";
import { useDisabled } from "./disabled";
import { useClientLayoutEffect } from "../useClientLayoutEffect";

export function RadioButtons({ element, blockId }: ElementProps<RadioButtonsElement>) {
  const { setValue, dispatch } = useBlockKitConfig();
  const { ask, dialog } = useConfirm(element.confirm);
  const [selected, setSelected] = useState<Option | undefined>(() =>
    asObject<Option>(element.initial_option),
  );
  const actionId = element.action_id ?? "";
  const labelId = useInputLabelId();
  // On the group: ARIA has no required state for a single radio, though Slack sets it there.
  const required = useRequiredProps();
  // Generated per group, as Slack's is: two copies of a message carry the same IDs, and the browser
  // makes one group of all radios that share a name.
  const name = useId();
  const focusRef = useFocusOnLoad<HTMLInputElement>(element);
  const disabled = useDisabled();

  useClientLayoutEffect(() => {
    if (selected) setValue(blockId, actionId, { type: "radio_buttons", selected_option: selected });
    // Only on mount: report the initial value, exactly like Slack does when the surface loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const select = async (option: Option) => {
    if (option.value === selected?.value) return;
    if (!(await ask())) return;
    setSelected(option);
    setValue(blockId, actionId, { type: "radio_buttons", selected_option: option });
    dispatch({
      type: "radio_buttons",
      action_id: actionId,
      block_id: blockId,
      selected_option: option,
      // Slack echoes the element's initial_option back in the action.
      ...(element.initial_option !== undefined ? { initial_option: element.initial_option } : {}),
      ...(element.confirm ? { confirm: element.confirm } : {}),
    });
  };

  return (
    <div
      className="sbk-radio-buttons"
      role="radiogroup"
      aria-labelledby={labelId}
      {...required}
      {...disabled}
    >
      {objectsIn<Option>(element.options).map((option, i) => (
        <label className="sbk-radio-buttons__option" key={asString(option.value) ?? i}>
          <input
            ref={i === 0 ? focusRef : undefined}
            type="radio"
            className="sbk-radio-buttons__input"
            name={name}
            checked={option.value === selected?.value}
            onChange={() => select(option)}
            disabled={disabled !== undefined}
          />
          <span className="sbk-radio-buttons__body">
            <span className="sbk-radio-buttons__text">
              <TextKeepingEmoji text={option.text} />
            </span>
            {option.description && (
              <span className="sbk-radio-buttons__description">
                <TextKeepingEmoji text={option.description} />
              </span>
            )}
          </span>
        </label>
      ))}
      {dialog}
    </div>
  );
}
