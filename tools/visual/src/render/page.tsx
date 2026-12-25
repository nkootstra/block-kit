// Browser entry of the renderer (renderer.ts): bundled against one build of the library and loaded
// into a blank page, where `window.renderBlockKit` draws one payload.
import { BlockKitProvider, Message, View } from "@nkootstra/block-kit";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { Payload } from "./payload";
import type { Theme, ThemeVia } from "./renderer";

const MESSAGE_WIDTH = 600;

declare global {
  interface Window {
    renderBlockKit(
      payload: Extract<Payload, { ok: true }>,
      theme: Theme,
      themeVia: ThemeVia,
    ): Promise<void>;
  }
}

const root = createRoot(document.getElementById("root") as HTMLElement);

window.renderBlockKit = (payload, pageTheme, themeVia) => {
  const theme = themeVia === "provider" ? pageTheme : undefined;
  if (themeVia === "html") document.documentElement.dataset.theme = pageTheme;
  // Pinned like the playground's render page (apps/playground/src/RenderOnly.tsx), so a render
  // doesn't depend on the clock or the machine.
  // Synchronously, so the effects have run too: React otherwise gets to them when the machine lets it,
  // which can be after the frames below.
  flushSync(() =>
    root.render(
      payload.surface === "message" ? (
        <BlockKitProvider timeZone="Europe/Amsterdam" theme={theme}>
          <div id="sbk-render" style={{ width: MESSAGE_WIDTH }}>
            <Message
              blocks={payload.blocks}
              message={
                payload.attachments && { username: "Your App", attachments: payload.attachments }
              }
              app={{ name: "Your App" }}
              ts={43_200}
              timeZone="UTC"
            />
          </div>
        </BlockKitProvider>
      ) : (
        <BlockKitProvider timeZone="Europe/Amsterdam" surface={payload.surface} theme={theme}>
          <div id="sbk-render">
            <View view={payload.view} />
          </div>
        </BlockKitProvider>
      ),
    ),
  );
  // Two frames, for what effects that measure the DOM (charts, carousels) change to settle.
  return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())));
};
