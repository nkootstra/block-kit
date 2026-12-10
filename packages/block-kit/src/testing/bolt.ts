import type {
  BlockKitProviderProps,
  OptionsResponse,
  ViewResponseAction,
} from "@nkootstra/block-kit";

/**
 * The part of a `@slack/bolt` `App` the helpers use: `processEvent`, which runs the app's
 * listeners for one request without its HTTP server. Typed by shape, so this entry doesn't depend on
 * Bolt.
 */
export interface BoltAppLike {
  processEvent(event: {
    body: Record<string, unknown>;
    ack: (response?: unknown) => Promise<void>;
  }): Promise<void>;
}

/**
 * Hands one interaction payload to a Bolt app, in process, as its receiver would after verifying
 * Slack's request: the app's `app.action`, `app.view` and `app.options` listeners run, and this
 * resolves with what the listener passed to `ack()` (undefined for a bare `ack()`). A listener's
 * error rejects it.
 *
 * The app needs an `authorize` function (or a token) as for any request; nothing here calls Slack.
 */
export async function sendToBolt(app: BoltAppLike, payload: unknown): Promise<unknown> {
  let acked: unknown;
  await app.processEvent({
    body: payload as Record<string, unknown>,
    ack: async (response) => {
      acked = response;
    },
  });
  return acked;
}

function isResponseAction(value: unknown): value is ViewResponseAction {
  return typeof value === "object" && value !== null && "response_action" in value;
}

/**
 * The `BlockKitProvider` callbacks that deliver every interaction to a Bolt app in process, for a
 * round trip in a test: what `app.view` acks with (`errors`, `update`, `push`, `clear`) is applied
 * to the modal, and what `app.options` acks with fills an external select.
 *
 * ```ts
 * const ui = renderView(modal, boltTransport(app));
 * ```
 */
export function boltTransport(
  app: BoltAppLike,
): Required<Pick<BlockKitProviderProps, "onPayload" | "onSubmit" | "onClose" | "onOptions">> {
  return {
    onPayload: async (payload) => {
      await sendToBolt(app, payload);
    },
    onSubmit: async (payload) => {
      const acked = await sendToBolt(app, payload);
      return isResponseAction(acked) ? acked : undefined;
    },
    // Returned, though the provider ignores it, so a tester waits for it and reports its error.
    onClose: (payload) => sendToBolt(app, payload) as unknown as void,
    onOptions: async (payload) =>
      ((await sendToBolt(app, payload)) ?? { options: [] }) as OptionsResponse,
  };
}
