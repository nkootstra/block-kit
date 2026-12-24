import { asString } from "./payloadValues";
import type { Json } from "./types";

/**
 * Tells a button from another one in the same block, for the element and for the action it sent. An
 * update that only changes its text, `style` or `confirm`, such as "Save" to "Saving…", leaves it the
 * same button.
 */
export function buttonIdentity(button: object): string {
  const { action_id, value, url } = button as Json;
  // The action of a button without an `action_id` has an empty one.
  return JSON.stringify([asString(action_id) ?? "", asString(value), asString(url)]);
}
