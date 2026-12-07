import { asObject, asString, classModifier } from "../payloadValues";
import type { Button as ButtonElement, PlainTextElement } from "@slack/types";
import type { MouseEvent } from "react";
import { useConfirm } from "../confirm/useConfirm";
import { useBlockKitConfig } from "../context";
import { safeUrl } from "../safeUrl";
import type { ElementProps } from "../types";
import { BUTTON_LABEL_MAX, truncate } from "./truncate";

export function Button({ element, blockId }: ElementProps<ButtonElement>) {
  const { dispatch } = useBlockKitConfig();
  const { ask, dialog } = useConfirm(element.confirm);
  const text = asObject<PlainTextElement>(element.text);
  const className = ["sbk-button", classModifier(element.style) && `sbk-button--${element.style}`]
    .filter(Boolean)
    .join(" ");

  const handleClick = async (event: MouseEvent<HTMLButtonElement>) => {
    // Slack leaves nothing focused once a plain button is pressed, with a click
    // (interactive/update-message@click-button-1) or with Enter or Space (@enter-button-2,
    // @space-button-2, contexts/button/accessory@enter-button-1); Tab still moves on from it
    // (extra/fidelity/actions/many-items@tab-button-1). A confirm dialog takes the focus and gives
    // it back to the button, so that one keeps it.
    if (!element.confirm) event.currentTarget.blur();
    if (!(await ask())) return;
    dispatch({
      type: "button",
      action_id: element.action_id ?? "",
      block_id: blockId,
      text: { type: "plain_text", text: text?.text, emoji: text?.emoji ?? true },
      ...(element.value !== undefined ? { value: element.value } : {}),
      ...(element.url !== undefined ? { url: element.url } : {}),
      ...(element.style !== undefined ? { style: element.style } : {}),
      // Slack echoes the button's confirm dialog back in the action.
      ...(element.confirm ? { confirm: element.confirm } : {}),
    });
    // The action still carries the url, as Slack's does; only a safe one opens.
    const url = safeUrl(element.url);
    if (url) window.open(url, "_blank", "noopener,noreferrer");
  };

  return (
    <>
      <button
        type="button"
        className={className}
        onClick={handleClick}
        aria-label={element.accessibility_label}
      >
        <span className="sbk-button__label">
          {truncate(asString(text?.text) ?? "", BUTTON_LABEL_MAX)}
        </span>
      </button>
      {dialog}
    </>
  );
}
