// @vitest-environment node
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { App } from "@slack/bolt";
import { WebClient } from "@slack/web-api";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildBlockActionsPayload,
  buildViewClosedPayload,
  buildViewSubmissionPayload,
  type ViewLike,
} from "../payloads";
import { TRANSPORT_HEADER } from "../interactivity/guard";
import { httpTransport } from "../interactivity/transport";
import { createEmulator, type Emulator } from "./emulator";
import { serve } from "./node";
import { ROUTES, type StoredMessage } from "./protocol";

/**
 * Drives a real `@slack/bolt` App through the emulator, the way the browser UI does: interactions
 * go in through the UI's relay route, and everything the app does comes back through the fake Web
 * API and `response_url`s into the emulator's state.
 */
describe("block-kit dev against a real @slack/bolt App", () => {
  const signingSecret = "test-signing-secret-for-the-emulator";
  const botToken = "xoxb-block-kit-dev-test";
  let emulator: Emulator;
  let base: string;
  let appUrl = "";
  let app: App | undefined;
  let stopEmulator: () => Promise<void>;

  beforeEach(async () => {
    let publicUrl = "";
    emulator = createEmulator({
      get requestUrl() {
        return appUrl;
      },
      signingSecret,
      botToken,
      get publicUrl() {
        return publicUrl;
      },
      appName: "Test app",
    });
    const server = await serve(emulator.fetch, { port: 0, host: "127.0.0.1" });
    publicUrl = base = `http://127.0.0.1:${server.port}`;
    stopEmulator = server.close;
  });

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    await stopEmulator();
  });

  it("loads the package's Lato 3 and not Fontsource's Lato", async () => {
    const html = await (await fetch(`${base}/`)).text();
    expect(html).toContain('href="/_emulator/package-fonts/fonts.css"');
    expect(html).not.toContain("fonts/lato/");
  });

  async function startApp(setup: (app: App) => void): Promise<void> {
    app = new App({
      token: botToken,
      signingSecret,
      clientOptions: { slackApiUrl: `${base}/api/` },
    });
    setup(app);
    const server = (await app.start({ port: 0, host: "127.0.0.1" })) as Server;
    appUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/slack/events`;
  }

  const transport = () => httpTransport({ url: `${base}${ROUTES.relay}` });
  const views = {} as never;
  const ui = (path: string, body: unknown) =>
    fetch(`${base}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", [TRANSPORT_HEADER]: "ui" },
      body: JSON.stringify(body),
    });
  const channel = "C0123456789";

  function clickInMessage(message: StoredMessage, actionId: string, blockId = "actions") {
    return transport().onPayload(
      buildBlockActionsPayload({
        action: { type: "button", block_id: blockId, action_id: actionId, action_ts: "1.0" },
        state: {},
        container: { type: "message", channelId: message.channel, messageTs: message.ts },
        identity: emulator.state.identity,
      }),
      views,
    );
  }

  it("runs a slash command, a button, a modal with errors, and the app's replies", async () => {
    await startApp((app) => {
      app.command("/deploy", async ({ ack, command, client }) => {
        await ack();
        await client.chat.postMessage({
          channel: command.channel_id,
          text: `Deploy ${command.text}?`,
          blocks: [
            {
              type: "actions",
              block_id: "actions",
              elements: [
                {
                  type: "button",
                  action_id: "approve",
                  text: { type: "plain_text", text: "Approve" },
                },
              ],
            },
          ],
        });
      });
      app.action("approve", async ({ ack, body, client }) => {
        await ack();
        if (body.type !== "block_actions" || !body.message || !body.channel) return;
        await client.views.open({
          trigger_id: body.trigger_id,
          view: {
            type: "modal",
            callback_id: "approve_modal",
            private_metadata: JSON.stringify({ channel: body.channel.id, ts: body.message.ts }),
            title: { type: "plain_text", text: "Approve" },
            submit: { type: "plain_text", text: "Approve" },
            blocks: [
              {
                type: "input",
                block_id: "reason",
                label: { type: "plain_text", text: "Reason" },
                element: { type: "plain_text_input", action_id: "value" },
              },
            ],
          },
        });
      });
      app.view("approve_modal", async ({ ack, view, body, client }) => {
        const reason = view.state.values.reason?.value?.value;
        if (reason === "no") {
          await ack({ response_action: "errors", errors: { reason: "Give a real reason" } });
          return;
        }
        await ack();
        const { channel, ts } = JSON.parse(view.private_metadata) as {
          channel: string;
          ts: string;
        };
        await client.chat.update({ channel, ts, text: `Approved: ${reason}`, blocks: [] });
        await client.chat.postEphemeral({ channel, user: body.user.id, text: "Thanks!" });
      });
    });

    await ui(ROUTES.compose, { channel, text: "/deploy v1.2.3" });
    const posted = await until(() =>
      emulator.state.messages.find((m) => m.text === "Deploy v1.2.3?"),
    );
    expect(posted).toMatchObject({ user: "U0987654321", bot_id: "B0123456789" });

    await clickInMessage(posted, "approve");
    const modal = await until(() => emulator.state.modals[0]);
    expect(modal).toMatchObject({ type: "modal", callback_id: "approve_modal" });

    const submit = (value: string) =>
      transport().onSubmit(
        buildViewSubmissionPayload({
          view: modal as ViewLike,
          state: { reason: { value: { type: "plain_text_input", value } } },
          identity: emulator.state.identity,
        }),
        { views },
      );
    // The app's errors come back for the UI to show, and the modal stays open.
    expect(await submit("no")).toEqual({
      response_action: "errors",
      errors: { reason: "Give a real reason" },
    });
    expect(emulator.state.modals).toHaveLength(1);

    // An empty ack closes it; the app then edits the message and posts an ephemeral reply.
    expect(await submit("ship it")).toBeUndefined();
    expect(emulator.state.modals).toHaveLength(0);
    const updated = await until(() =>
      emulator.state.messages.find((m) => m.ts === posted.ts && m.text === "Approved: ship it"),
    );
    expect(updated.blocks).toBeUndefined();
    const ephemeral = await until(() => emulator.state.messages.find((m) => m.ephemeral));
    expect(ephemeral).toMatchObject({ text: "Thanks!", channel });

    const names = emulator.state.log.map((e) => `${e.direction} ${e.name} ${e.summary}`);
    expect(names).toEqual(
      expect.arrayContaining([
        "to-app /deploy 200",
        "from-app chat.postMessage ok",
        "to-app block_actions 200",
        "from-app views.open ok",
        "to-app view_submission 200",
        "from-app chat.update ok",
        "from-app chat.postEphemeral ok",
      ]),
    );
  });

  it("publishes the Home tab, then pushes, updates and clears modals from it", async () => {
    const modal = (text: string, extra: object = {}) => ({
      type: "modal" as const,
      title: { type: "plain_text" as const, text },
      blocks: [
        {
          type: "actions",
          block_id: "actions",
          elements: [
            { type: "button", action_id: "push", text: { type: "plain_text", text: "Push" } },
          ],
        },
      ],
      ...extra,
    });
    const closed: { is_cleared: boolean }[] = [];
    await startApp((app) => {
      app.event("app_home_opened", async ({ event, client }) => {
        await client.views.publish({
          user_id: event.user,
          view: {
            type: "home",
            blocks: [
              {
                type: "actions",
                block_id: "actions",
                elements: [
                  { type: "button", action_id: "open", text: { type: "plain_text", text: "Open" } },
                ],
              },
            ],
          },
        });
      });
      app.action("open", async ({ ack, body, client }) => {
        await ack();
        if (body.type === "block_actions") {
          await client.views.open({ trigger_id: body.trigger_id, view: modal("First") });
        }
      });
      app.action("push", async ({ ack, body, client }) => {
        await ack();
        if (body.type === "block_actions") {
          await client.views.push({
            trigger_id: body.trigger_id,
            view: modal("Second", {
              callback_id: "second",
              notify_on_close: true,
              submit: { type: "plain_text", text: "Next" },
            }),
          });
        }
      });
      app.view("second", async ({ ack }) => {
        await ack({ response_action: "update", view: modal("Second, updated") });
      });
      app.view({ type: "view_closed" }, async ({ ack, body }) => {
        await ack();
        closed.push({ is_cleared: "is_cleared" in body && body.is_cleared });
      });
    });

    await ui(ROUTES.homeOpened, { tab: "home" });
    const home = await until(() => emulator.state.home);
    expect(home.type).toBe("home");

    const clickInView = (view: ViewLike, actionId: string) =>
      transport().onPayload(
        buildBlockActionsPayload({
          action: { type: "button", block_id: "actions", action_id: actionId, action_ts: "1.0" },
          state: {},
          container: { type: "view", view },
          identity: emulator.state.identity,
        }),
        views,
      );

    await clickInView(home as ViewLike, "open");
    const first = await until(() => emulator.state.modals[0]);
    await clickInView(first as ViewLike, "push");
    const second = await until(() => emulator.state.modals[1]);
    expect(second).toMatchObject({ previous_view_id: first.id, root_view_id: first.id });

    await transport().onSubmit(
      buildViewSubmissionPayload({ view: second as ViewLike, state: {} }),
      { views },
    );
    expect(emulator.state.modals.map((v) => v.title?.text)).toEqual(["First", "Second, updated"]);
    expect(emulator.state.modals[1]!.id).toBe(second.id);

    // The X on a stack of two clears it. The updated view no longer asks for view_closed.
    transport().onClose(
      buildViewClosedPayload({
        view: emulator.state.modals[1] as ViewLike,
        state: {},
        isCleared: true,
      }),
    );
    await until(() => emulator.state.modals.length === 0);
    expect(closed).toEqual([]);
  });

  it("answers a message event, and replaces and deletes through response_url", async () => {
    await startApp((app) => {
      app.message("hello", async ({ message, say }) => {
        await say({
          text: `Hi <@${"user" in message ? message.user : ""}>`,
          blocks: [
            {
              type: "actions",
              block_id: "actions",
              elements: [
                { type: "button", action_id: "edit", text: { type: "plain_text", text: "Edit" } },
                { type: "button", action_id: "drop", text: { type: "plain_text", text: "Drop" } },
              ],
            },
          ],
        });
      });
      app.action("edit", async ({ ack, respond }) => {
        await ack();
        await respond({ replace_original: true, text: "Edited" });
      });
      app.action("drop", async ({ ack, respond }) => {
        await ack();
        await respond({ delete_original: true });
      });
    });

    await ui(ROUTES.compose, { channel, text: "hello there" });
    const reply = await until(() =>
      emulator.state.messages.find((m) => m.text === "Hi <@U0123456789>"),
    );
    expect(emulator.state.messages.find((m) => m.text === "hello there")?.user).toBe("U0123456789");

    await clickInMessage(reply, "edit");
    await until(() =>
      emulator.state.messages.find((m) => m.ts === reply.ts && m.text === "Edited"),
    );

    await clickInMessage(reply, "drop");
    await until(() => !emulator.state.messages.some((m) => m.ts === reply.ts));
  });

  it("answers Web API calls with Slack's errors", async () => {
    const client = new WebClient(botToken, { slackApiUrl: `${base}/api/` });
    await expect(client.apiCall("files.list")).rejects.toMatchObject({
      data: { ok: false, error: "unknown_method" },
    });
    await expect(
      new WebClient("xoxb-some-other-token", { slackApiUrl: `${base}/api/` }).auth.test(),
    ).rejects.toMatchObject({ data: { error: "invalid_auth" } });
    await expect(
      client.chat.postMessage({ channel: "C0000000000", text: "hi" }),
    ).rejects.toMatchObject({ data: { error: "channel_not_found" } });
    await expect(
      client.views.open({
        trigger_id: "made.up.trigger",
        view: { type: "modal", title: { type: "plain_text", text: "Hi" }, blocks: [] },
      }),
    ).rejects.toMatchObject({ data: { error: "invalid_trigger_id" } });

    const auth = await client.auth.test();
    expect(auth).toMatchObject({ ok: true, user_id: "U0987654321", team_id: "T0123456789" });

    // A user ID posts to the app's DM with them, as in Slack.
    const posted = await client.chat.postMessage({ channel: "U0123456789", text: "Hello" });
    expect(posted).toMatchObject({ ok: true, channel: "D0123456789", message: { text: "Hello" } });

    const published = await client.views.publish({
      user_id: "U0123456789",
      view: { type: "home", blocks: [] },
    });
    await expect(
      client.views.update({
        view_id: published.view!.id!,
        hash: "stale",
        view: { type: "home", blocks: [] },
      }),
    ).rejects.toMatchObject({ data: { error: "hash_conflict" } });
  });

  it("expires a trigger_id after 3 seconds", () => {
    let now = 1_000_000;
    const local = createEmulator({
      requestUrl: "http://127.0.0.1:1/slack/events",
      signingSecret,
      publicUrl: "http://127.0.0.1:2",
      now: () => now,
    });
    const trigger = local.state.issueTrigger();
    now += 3001;
    expect(local.state.useTrigger(trigger)).toBe("expired_trigger_id");
  });

  it("refuses the UI's routes from another site", async () => {
    const res = await fetch(`${base}${ROUTES.compose}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ channel, text: "hi" }),
    });
    expect(res.status).toBe(403);
  });
});

/** Polls until `get` returns something truthy, for the app's replies that land after its ack. */
async function until<T>(get: () => T | undefined | null | false, timeoutMs = 3000): Promise<T> {
  const start = Date.now();
  for (;;) {
    const value = get();
    if (value) return value;
    if (Date.now() - start > timeoutMs) throw new Error("timed out waiting for the app");
    await new Promise((r) => setTimeout(r, 10));
  }
}
