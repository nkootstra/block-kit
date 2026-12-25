// Browser entry of the server rendering tests (serverStyles.browser.ts): it writes the HTML of a
// message, a modal or a Home tab as a server would, and hydrates that HTML on another page.
import {
  type AnyView,
  BlockKitProvider,
  Message,
  type SlackMessageLike,
  View,
} from "@nkootstra/block-kit";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";

/** A fixture as it stands in its file: a view, or a message with its blocks and attachments. */
export type ServerPayload = AnyView | (SlackMessageLike & { type?: undefined });

declare global {
  interface Window {
    serverHtml(payload: ServerPayload): string;
    /** Hydrates `#root` and answers with what React reports about the HTML it found. */
    hydrate(payload: ServerPayload): string[];
  }
}

const drawing = (payload: ServerPayload) => (
  <BlockKitProvider timeZone="UTC" theme="light" surface={payload.type ?? "message"}>
    {payload.type ? (
      <View view={payload} />
    ) : (
      <Message message={payload} app={{ name: "Your App" }} ts={43_200} timeZone="UTC" />
    )}
  </BlockKitProvider>
);

window.serverHtml = (payload) => renderToString(drawing(payload));
window.hydrate = (payload) => {
  const errors: string[] = [];
  hydrateRoot(document.getElementById("root")!, drawing(payload), {
    onRecoverableError: (error) => errors.push(String(error)),
  });
  return errors;
};
