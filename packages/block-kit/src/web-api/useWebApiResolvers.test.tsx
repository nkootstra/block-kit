import type { WebClient } from "@slack/web-api";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type ActionContext, type BlockAction, BlockKitProvider } from "../context";
import { clickAsync } from "../elements/test-utils";
import { Message } from "../Message";
import { Modal, type ModalView } from "../surfaces/Modal";
import { useWebApiResolvers } from "./useWebApiResolvers";

afterEach(cleanup);

const client = {
  users: {
    info: vi.fn(async () => ({ ok: true, user: { id: "U0123456789", real_name: "Ada Lovelace" } })),
  },
  conversations: {
    info: vi.fn(async () => ({ ok: true, channel: { id: "C0123456789", name: "releases" } })),
  },
  usergroups: {
    list: vi.fn(async () => ({
      ok: true,
      usergroups: [{ id: "S0123456789", handle: "eng", name: "Engineering" }],
    })),
  },
} as unknown as WebClient;

function Preview() {
  const resolvers = useWebApiResolvers(client, { batchWindowMs: 0 });
  return (
    <BlockKitProvider resolvers={resolvers}>
      <Message
        blocks={[
          {
            type: "section",
            text: { type: "mrkdwn", text: "mrkdwn <#C0123456789> <!subteam^S0123456789>" },
          },
          {
            type: "rich_text",
            elements: [
              {
                type: "rich_text_section",
                elements: [
                  { type: "text", text: "rich " },
                  { type: "channel", channel_id: "C0123456789" },
                  { type: "text", text: " " },
                  { type: "usergroup", usergroup_id: "S0123456789" },
                ],
              },
            ],
          },
        ]}
      />
    </BlockKitProvider>
  );
}

describe("useWebApiResolvers through <Message>", () => {
  it("renders each mention with exactly one # or @", async () => {
    const { container } = render(<Preview />);

    await vi.waitFor(() => expect(screen.getAllByText("#releases")).toHaveLength(2));
    expect(screen.getAllByText("@eng")).toHaveLength(2);
    expect(container.textContent).not.toMatch(/##|@@/);
  });

  describe("in a modal", () => {
    // Made once, as an app's view is: only the names change between renders.
    const view: ModalView = {
      type: "modal",
      title: { type: "plain_text", text: "Owner" },
      blocks: [{ type: "section", text: { type: "mrkdwn", text: "Owned by <@U0123456789>" } }],
    };

    it("shows a name once its lookup completes", async () => {
      function App() {
        return (
          <BlockKitProvider resolvers={useWebApiResolvers(client, { batchWindowMs: 0 })}>
            <Modal view={view} />
          </BlockKitProvider>
        );
      }
      render(<App />);
      expect(await screen.findByText("@Ada Lovelace")).toBeTruthy();
    });

    it("shows it in one opened through views too", async () => {
      // One function for every render: a new one would change the provider's context by itself.
      const open = (_: BlockAction, { views }: ActionContext) => void views.open(view);
      function App() {
        return (
          <BlockKitProvider
            resolvers={useWebApiResolvers(client, { batchWindowMs: 0 })}
            onAction={open}
          >
            <Message
              blocks={[
                {
                  type: "actions",
                  elements: [
                    {
                      type: "button",
                      action_id: "open",
                      text: { type: "plain_text", text: "Open" },
                    },
                  ],
                },
              ]}
            />
          </BlockKitProvider>
        );
      }
      render(<App />);
      await clickAsync(screen.getByRole("button", { name: "Open" }));
      expect(await screen.findByText("@Ada Lovelace")).toBeTruthy();
    });
  });
});
