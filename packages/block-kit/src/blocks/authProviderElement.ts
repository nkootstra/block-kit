import type { Button, Overflow } from "@slack/types";
import { asObject, asString, optionsIn } from "../payloadValues";
import type { Json } from "../types";

const CONNECT = "auth_provider_connect";
const DISCONNECT = "auth_provider_disconnect";

/** Slack puts its own Disconnect in front of at most this many of the app's options. */
const OWN_OPTIONS_MAX = 4;

/**
 * The control Slack gives an `auth_provider` block: Connect, Disconnect, or once connected the app's
 * overflow menu with Disconnect as its first option. The action IDs, and that an option of the app's
 * with Disconnect's value is dropped, are as Slack documents them.
 */
export function authProviderElement(block: Record<string, unknown>): Button | Overflow {
  const isConnected = block.is_connected === true;
  const label = isConnected ? "Disconnect" : "Connect";
  const text = { type: "plain_text" as const, text: label, emoji: true };
  const url = asString(isConnected ? block.disconnect_url : block.auth_url);
  const accessory = isConnected && asObject<Json>(block.accessory);
  if (accessory) {
    const own = optionsIn(accessory.options).filter((option) => option.value !== DISCONNECT);
    return {
      ...(accessory as unknown as Overflow),
      type: "overflow",
      options: [
        { text, value: DISCONNECT, ...(url !== undefined ? { url } : {}) },
        ...own.slice(0, OWN_OPTIONS_MAX),
      ],
    };
  }
  const value = asString(block.value);
  return {
    type: "button",
    action_id: isConnected ? DISCONNECT : CONNECT,
    text,
    ...(value !== undefined ? { value } : {}),
    ...(url !== undefined ? { url } : {}),
    ...(isConnected ? {} : { style: "primary" as const }),
  };
}
