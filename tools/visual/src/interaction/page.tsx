// Browser entry of the interaction harness (harness.ts): bundled against the library's source and
// loaded into a blank page, where `window.mountBlockKit` draws one message or view to interact with.
import {
  type AnyView,
  BlockKitProvider,
  type DirectoryEntry,
  Message,
  type SlackMessageLike,
  View,
} from "@nkootstra/block-kit";
import type { ComponentProps } from "react";
import { createRoot } from "react-dom/client";
import type { Mount } from "./harness";

declare global {
  interface Window {
    mountBlockKit(mount: Mount): Promise<void>;
  }
}

const root = createRoot(document.getElementById("root") as HTMLElement);

window.mountBlockKit = ({
  blocks,
  attachments,
  view,
  theme = "light",
  errors,
  opens,
  unanswered,
  directory,
  slackFiles,
  users,
}) => {
  const entries = (directory ?? []) as unknown as DirectoryEntry[];
  root.render(
    <BlockKitProvider
      timeZone="UTC"
      theme={theme}
      errors={errors}
      resolvers={{
        slackFile: (file) => slackFiles?.[file.url ?? file.id ?? ""],
        ...(users && { user: (id: string) => users[id] }),
        ...(directory && {
          directory: (source) =>
            entries.filter((e) =>
              source === "users"
                ? e.type === "user"
                : source === "channels"
                  ? e.type === "channel"
                  : true,
            ),
        }),
      }}
      onAction={(_action, { views }) => {
        // How many actions the page sent, for a test to read.
        document.body.dataset.actions = String(Number(document.body.dataset.actions ?? 0) + 1);
        if (opens) views.open(opens as unknown as Parameters<typeof views.open>[0]);
        if (unanswered) return new Promise<void>(() => {});
      }}
      surface={view ? (view.type as "modal" | "home") : "message"}
    >
      <div id="sbk-render" style={{ width: "100%", maxWidth: 600 }}>
        {/* Payloads come in as plain JSON; the library validates them as it renders. */}
        {view ? (
          <View view={view as unknown as AnyView} />
        ) : (
          <Message
            blocks={(blocks ?? []) as ComponentProps<typeof Message>["blocks"]}
            message={attachments && ({ blocks, attachments } as SlackMessageLike)}
            app={{ name: "Your App" }}
            ts={43_200}
            timeZone="UTC"
          />
        )}
      </div>
    </BlockKitProvider>,
  );
  return drawn();
};

/**
 * Resolves once the drawing has stopped changing. React commits in a task of its own, and an effect
 * that measures the DOM (a chart's ResizeObserver, a label's text width) draws again a frame or
 * more later: until then a chart is laid out 406px wide and scaled to fit, so a box measured too
 * early is not where the pointer will land. A fixed number of frames is too few on a busy machine.
 */
function drawn(): Promise<void> {
  const STILL_FRAMES = 3;
  const MAX_FRAMES = 300;
  const container = document.getElementById("root") as HTMLElement;
  return new Promise((done) => {
    let last = "";
    let still = 0;
    let frames = 0;
    const frame = () => {
      const now = container.innerHTML;
      still = now !== "" && now === last ? still + 1 : 0;
      last = now;
      frames += 1;
      if (still >= STILL_FRAMES || frames >= MAX_FRAMES) done();
      else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}
