import { useEffect, useRef, useState } from "react";
import { asObject, classModifier } from "../payloadValues";
import type { Button as ButtonElement, PlainTextElement } from "@slack/types";
import { useConfirm } from "../confirm/useConfirm";
import { useBlockKitConfig } from "../context";
import { drawLabel, SMALL_EMOJI_SIZE } from "../emoji/EmojiText";
import { safeUrl } from "../safeUrl";
import type { ElementProps } from "../types";
import { BUTTON_LABEL_MAX, truncate } from "./truncate";

/**
 * How long a button ignores presses after one, in milliseconds. Slack disables a pressed button for
 * a moment, whether or not the app has answered, and then takes the next press
 * (contexts/button/accessory@press-twice, @click-button-1 and @enter-button-1).
 */
const PRESS_REST_MS = 500;

/** `press()` tells whether a press counts; `resting` is true for {@link PRESS_REST_MS} after one. */
function usePressRest() {
  const [resting, setResting] = useState(false);
  // Read by the second click of a pair, which can come before React has rendered `resting`.
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      timer.current = undefined;
    },
    [],
  );
  const press = () => {
    if (timer.current !== undefined) return false;
    setResting(true);
    timer.current = setTimeout(() => {
      timer.current = undefined;
      setResting(false);
    }, PRESS_REST_MS);
    return true;
  };
  return { resting, press };
}

export function Button({ element, blockId }: ElementProps<ButtonElement>) {
  const { dispatch } = useBlockKitConfig();
  const { ask, dialog } = useConfirm(element.confirm);
  const { resting, press } = usePressRest();
  const text = asObject<PlainTextElement>(element.text);
  const className = ["sbk-button", classModifier(element.style) && `sbk-button--${element.style}`]
    .filter(Boolean)
    .join(" ");

  const handleClick = async () => {
    if (!press() || !(await ask())) return;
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
        // Not `disabled`, which would take the focus away.
        aria-disabled={resting || undefined}
        aria-label={element.accessibility_label}
      >
        <span className="sbk-button__label">
          <span dir="auto">
            {drawLabel(text, SMALL_EMOJI_SIZE, (label) => truncate(label, BUTTON_LABEL_MAX))}
          </span>
        </span>
      </button>
      {dialog}
    </>
  );
}
