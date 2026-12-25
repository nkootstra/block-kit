// Browser entry of the server rendering tests (serverStyles.browser.ts): it writes a message's HTML
// as a server would, and hydrates that HTML on another page.
import { BlockKitProvider, Message } from "@nkootstra/block-kit";
import type { ComponentProps } from "react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";

type Blocks = ComponentProps<typeof Message>["blocks"];

declare global {
  interface Window {
    serverHtml(blocks: unknown[]): string;
    /** Hydrates `#root` and answers with what React reports about the HTML it found. */
    hydrate(blocks: unknown[]): string[];
  }
}

const message = (blocks: unknown[]) => (
  <BlockKitProvider timeZone="UTC" theme="light">
    <Message blocks={blocks as Blocks} app={{ name: "Your App" }} ts={43_200} timeZone="UTC" />
  </BlockKitProvider>
);

window.serverHtml = (blocks) => renderToString(message(blocks));
window.hydrate = (blocks) => {
  const errors: string[] = [];
  hydrateRoot(document.getElementById("root")!, message(blocks), {
    onRecoverableError: (error) => errors.push(String(error)),
  });
  return errors;
};
