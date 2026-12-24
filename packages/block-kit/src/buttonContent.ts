import { asObject, asString } from "./payloadValues";
import type { Json } from "./types";

const textContent = (value: unknown) => {
  const text = asObject<Json>(value);
  // Slack echoes a text without `emoji` with `emoji: true`, so a block sent back has it.
  return text && [asString(text.text), text.emoji !== false];
};

/**
 * What a press on a button sends, to compare by: a button that sends something else is another one,
 * also with the same IDs. Takes the element or the action it sent. Apps build their payloads again
 * for every update, so the objects themselves always differ.
 */
export function buttonContent(button: object): string {
  const { action_id, text, value, url, style, confirm: confirmProp } = button as Json;
  const confirm = asObject<Json>(confirmProp);
  return JSON.stringify([
    asString(action_id),
    textContent(text),
    asString(value),
    asString(url),
    asString(style),
    confirm && [
      ...[confirm.title, confirm.text, confirm.confirm, confirm.deny].map(textContent),
      asString(confirm.style),
    ],
  ]);
}
