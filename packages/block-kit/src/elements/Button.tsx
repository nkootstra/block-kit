import { type MouseEvent, useEffect, useRef, useState } from "react";
import { buttonIdentity } from "../buttonIdentity";
import { asObject, classModifier } from "../payloadValues";
import type { Button as ButtonElement, PlainTextElement } from "@slack/types";
import { useConfirm } from "../confirm/useConfirm";
import { useBlockKitConfig } from "../context";
import { drawLabel, SMALL_EMOJI_SIZE } from "../emoji/EmojiText";
import { safeUrl } from "../safeUrl";
import { Tooltip } from "../Tooltip";
import type { ElementProps } from "../types";
import { useDisabled } from "./disabled";
import { BUTTON_LABEL_MAX, truncate } from "./truncate";

/**
 * How long a button ignores presses after one, in milliseconds. Slack's does for a second from the
 * click, whether or not the app has answered (70 presses in Block Kit Builder, 24 December 2026:
 * medians of 1007 to 1048ms; contexts/button/accessory@press-twice). With a `confirm` it counts from
 * the press that opens the dialog, and the answer neither starts nor stops it.
 *
 * Inferred, not recorded: a button whose `value` or `url` changed is a new one, which takes a press
 * at once, also with the same `block_id` and `action_id`. One whose text changed is still the same.
 */
const PRESS_REST_MS = 1000;

/** On the surface `@nkootstra/block-kit/testing` renders, where each click counts (testing/render.tsx). */
const NO_REST = '[data-sbk-press-rest="off"]';

/**
 * `press()` tells whether a press counts; `resting` is true for {@link PRESS_REST_MS} after one, or
 * until the button's `identity` changes.
 */
function usePressRest(identity: string) {
  const [resting, setResting] = useState(false);
  // Read by the second click of a pair, which can come before React has rendered `resting`.
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(
    () => () => {
      clearTimeout(timer.current);
      timer.current = undefined;
      // Hidden in an <Activity>, a button keeps its state, and nothing would end the rest.
      setResting(false);
    },
    [identity],
  );
  const press = (button: Element) => {
    if (button.closest(NO_REST)) return true;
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

/** Slack cuts a longer address in a tooltip. */
const ADDRESS_MAX = 500;

/**
 * What the tooltip says about the address a button opens, as Block Kit Builder showed it on
 * 2 January 2027: in lower case, and for a `mailto:` a sentence with the address as written. Slack
 * shows none for a `slack:` address or one with a space in it. It refuses a `tel:` and a relative
 * one, so these get none either.
 *
 * Ours, for an address that would mislead: there is none without a host or a recipient, and a
 * character that turns text around is spelled out as the browser sends it, where Slack lets
 * "\u202Egnp.exe" read as "exe.png".
 */
function addressTip(url: string | undefined): string | undefined {
  if (url === undefined || /\s/.test(url)) return undefined;
  const shown = url.replace(/\p{Bidi_Control}/gu, encodeURIComponent);
  const email = /^mailto:([^?].*)$/.exec(shown)?.[1];
  if (email !== undefined) return `Contact ${truncate(email, ADDRESS_MAX)} in Slack`;
  return /^https?:/.test(url) && hasHost(url)
    ? truncate(shown.toLowerCase(), ADDRESS_MAX)
    : undefined;
}

/** Whether a web address leads anywhere: a browser refuses one without a host, such as `https://`. */
function hasHost(url: string): boolean {
  try {
    return new URL(url).hostname !== "";
  } catch {
    return false;
  }
}

export function Button({ element, blockId }: ElementProps<ButtonElement>) {
  const { dispatch } = useBlockKitConfig();
  const { ask, dialog, echo } = useConfirm(element.confirm);
  const disabled = useDisabled();
  // The element keeps its place on the page, and with it the focus, when another button takes it.
  const identity = buttonIdentity(element);
  const { resting, press } = usePressRest(identity);
  // Slack sends nothing for a button whose last request is still open: a press, or Yes in its
  // dialog, only starts another second of rest. Other buttons aren't held up by it.
  const open = useRef<{ identity: string }>(undefined);
  useEffect(() => {
    if (open.current?.identity !== identity) open.current = undefined;
  }, [identity]);
  const text = asObject<PlainTextElement>(element.text);
  const url = safeUrl(element.url);
  // A disabled button's tooltip is its reason (CanBeDisabled).
  const tip = disabled ? undefined : addressTip(url);
  const className = ["sbk-button", classModifier(element.style) && `sbk-button--${element.style}`]
    .filter(Boolean)
    .join(" ");

  const handleClick = async (event: MouseEvent<HTMLButtonElement>) => {
    if (!press(event.currentTarget) || !(await ask())) return;
    // A dialog can outlive the button it was opened for, so this compares, too.
    if (open.current?.identity !== identity) {
      const answer = dispatch({
        type: "button",
        action_id: element.action_id ?? "",
        block_id: blockId,
        text: { type: "plain_text", text: text?.text, emoji: text?.emoji ?? true },
        ...(element.value !== undefined ? { value: element.value } : {}),
        ...(element.url !== undefined ? { url: element.url } : {}),
        ...(element.style !== undefined ? { style: element.style } : {}),
        // Slack echoes the button's confirm dialog back in the action.
        ...echo,
      });
      if (answer) {
        const request = { identity };
        open.current = request;
        // It settles when the handler rejects, too.
        void answer.then(() => {
          if (open.current === request) open.current = undefined;
        });
      }
    }
    // The action still carries the payload's url, as Slack's does; only a safe one opens. Inferred, not
    // recorded: it also opens for a press that sends nothing because the app hasn't answered.
    if (url) window.open(url, "_blank", "noopener,noreferrer");
  };

  return (
    <>
      <Tooltip label={tip && <span dir="ltr">{tip}</span>} variant="link">
        <button
          type="button"
          className={className}
          onClick={handleClick}
          // Not `disabled`, which would take the focus away.
          aria-disabled={resting || undefined}
          aria-label={element.accessibility_label}
          {...disabled}
        >
          <span className="sbk-button__label">
            <span dir="auto">
              {drawLabel(text, SMALL_EMOJI_SIZE, (label) => truncate(label, BUTTON_LABEL_MAX))}
            </span>
          </span>
        </button>
      </Tooltip>
      {dialog}
    </>
  );
}
