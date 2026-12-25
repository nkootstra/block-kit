// @vitest-environment node
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { TRANSPORT_HEADER } from "../interactivity/guard";
import { httpTransport } from "../interactivity/transport";
import { buildBlockActionsPayload, buildViewSubmissionPayload, type ViewLike } from "../payloads";
import { createEmulator, type Emulator } from "./emulator";
import { serve } from "./node";
import { type LogEntry, ROUTES, type Snapshot } from "./protocol";
import { type ConnectionStatus, httpClient } from "./ui/client";

/**
 * What the emulator does when the app behind it misbehaves: it isn't running, never answers,
 * rejects the signature, has no route there, fails, or comes up late. Real HTTP servers stand in
 * for the app throughout.
 */

const TIMEOUT_MS = 300;
const stops: (() => Promise<void>)[] = [];
afterEach(async () => {
  while (stops.length) await stops.pop()!();
});

/**
 * A port nothing listens on. It lies below the ports a system gives out for port 0 (from 32768 on
 * Linux, 49152 on macOS and Windows): one of those, once released, can go to the emulator or to a
 * server of another test, which then answers in the place of the app that isn't running.
 */
async function closedPort(): Promise<number> {
  for (let port = 20_000 + (process.pid % 10_000); ; port++) {
    const server = createServer();
    const free = await new Promise<boolean>((r) => {
      server.once("error", () => r(false));
      server.listen(port, "127.0.0.1", () => r(true));
    });
    if (!free) continue;
    await new Promise<void>((r) => server.close(() => r()));
    return port;
  }
}

type Handler = (req: IncomingMessage, res: ServerResponse) => void;

async function startApp(handler: Handler, port = 0): Promise<{ server: Server; url: string }> {
  const server = createServer((req, res) => {
    req.resume();
    req.on("end", () => handler(req, res));
  });
  await new Promise<void>((r) => server.listen(port, "127.0.0.1", r));
  stops.push(
    () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  );
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/slack/events`;
  return { server, url };
}

async function startEmulator(requestUrl: string, port = 0, ackTimeoutMs = TIMEOUT_MS) {
  let publicUrl = "";
  const emulator = createEmulator({
    requestUrl,
    signingSecret: "secret",
    get publicUrl() {
      return publicUrl;
    },
    ackTimeoutMs,
  });
  const server = await serve(emulator.fetch, { port, host: "127.0.0.1" });
  publicUrl = `http://127.0.0.1:${server.port}`;
  stops.push(server.close);
  return { emulator, base: publicUrl, port: server.port, close: server.close };
}

const modalView: ViewLike = {
  type: "modal",
  callback_id: "form",
  title: { type: "plain_text", text: "Form" },
  submit: { type: "plain_text", text: "Save" },
  blocks: [],
};

/** What the page does: a click, a submit, a slash command and opening the Home tab. */
function page(emulator: Emulator, base: string) {
  const transport = httpTransport({ url: `${base}${ROUTES.relay}` });
  const post = (path: string, body: unknown) =>
    fetch(`${base}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", [TRANSPORT_HEADER]: "ui" },
      body: JSON.stringify(body),
    });
  return {
    click: () =>
      transport.onPayload(
        buildBlockActionsPayload({
          action: { type: "button", block_id: "b", action_id: "go", action_ts: "1.0" },
          state: {},
          container: { type: "message", channelId: "C0123456789", messageTs: "1.000001" },
          identity: emulator.state.identity,
        }),
        {} as never,
      ),
    /** Opens a modal as the app would have, then submits it. Resolves to the response_action. */
    submit: () => {
      const view = emulator.state.storeView(modalView);
      emulator.state.modals = [view];
      return transport.onSubmit(
        buildViewSubmissionPayload({ view: view as ViewLike, state: {} }),
        {} as never,
      );
    },
    command: () => post(ROUTES.compose, { channel: "C0123456789", text: "/deploy now" }),
    openHome: () => post(ROUTES.homeOpened, { tab: "home" }),
  };
}

const toApp = (emulator: Emulator): LogEntry[] =>
  emulator.state.log.filter((entry) => entry.direction === "to-app");

/** How long `work` takes, in ms. */
async function timed(work: () => unknown): Promise<number> {
  const start = Date.now();
  await Promise.resolve(work()).catch(() => {});
  return Date.now() - start;
}

describe("block-kit dev when the app misbehaves", () => {
  it("says the app isn't running for a click, a submit, a slash command and the Home tab", async () => {
    const requestUrl = `http://127.0.0.1:${await closedPort()}/slack/events`;
    // A long ack timeout, so a busy test machine can't pass for one that waited it out.
    const ackTimeout = 5000;
    const { emulator, base } = await startEmulator(requestUrl, 0, ackTimeout);
    const ui = page(emulator, base);

    // None of them waits: a refused connection fails at once.
    expect(await timed(ui.click)).toBeLessThan(ackTimeout);
    await expect(ui.submit()).rejects.toMatchObject({ result: { status: 502 } });
    expect(await timed(ui.command)).toBeLessThan(ackTimeout);
    expect(await timed(ui.openHome)).toBeLessThan(ackTimeout);

    const entries = toApp(emulator);
    expect(entries.map((e) => e.name)).toEqual([
      "block_actions",
      "view_submission",
      "/deploy",
      "app_home_opened",
    ]);
    for (const entry of entries) {
      expect(entry).toMatchObject({ ok: false, problem: "unreachable" });
      expect(entry.summary).toBe(
        `Couldn't reach ${requestUrl}. Is your app running? (ECONNREFUSED)`,
      );
    }
    // The modal stays open to try again, and the command gets Slack's own error.
    expect(emulator.state.modals).toHaveLength(1);
    expect(emulator.state.messages.at(-1)).toMatchObject({
      text: '/deploy failed with the error "dispatch_failed"',
      ephemeral: true,
    });
  });

  it("gives up on an app that never answers after the ack timeout, and leaves the modal open", async () => {
    const { url } = await startApp(() => {
      // Never answers.
    });
    const { emulator, base } = await startEmulator(url);
    const ui = page(emulator, base);

    const clickTook = await timed(ui.click);
    expect(clickTook).toBeGreaterThanOrEqual(TIMEOUT_MS - 20);
    expect(clickTook).toBeLessThan(TIMEOUT_MS + 1000);
    await expect(ui.submit()).rejects.toMatchObject({ result: { status: 504 } });
    await ui.command();

    expect(emulator.state.modals).toHaveLength(1);
    for (const entry of toApp(emulator)) {
      expect(entry).toMatchObject({ ok: false, problem: "timeout" });
      expect(entry.summary).toMatch(/didn't answer .* within 0\.3 seconds.*Call ack\(\) first/);
    }
    expect(emulator.state.messages.at(-1)?.text).toBe(
      '/deploy failed with the error "operation_timeout"',
    );
  });

  it.each([401, 403])("names the signing secret when the app answers %i", async (status) => {
    const { url } = await startApp((_req, res) => res.writeHead(status).end("invalid signature"));
    const { emulator, base } = await startEmulator(url);
    await page(emulator, base).click();
    const [entry] = toApp(emulator);
    expect(entry).toMatchObject({ ok: false, problem: "rejected" });
    expect(entry!.summary).toContain(`answered ${status}`);
    expect(entry!.summary).toContain("--signing-secret, or SLACK_SIGNING_SECRET");
  });

  it("hints at Bolt's path when the app answers 404", async () => {
    const { url } = await startApp((_req, res) => res.writeHead(404).end());
    const { emulator, base } = await startEmulator(url.replace("/slack/events", "/events"));
    await page(emulator, base).click();
    const [entry] = toApp(emulator);
    expect(entry).toMatchObject({ ok: false, problem: "not_found" });
    expect(entry!.summary).toBe(
      "Your app answered 404 for /events. Bolt listens on /slack/events by default: check --request-url, or pass --app-port.",
    );
  });

  it("reports a 500 with the start of its body, and keeps the modal open", async () => {
    const { url } = await startApp((_req, res) =>
      res.writeHead(500).end("TypeError: x is undefined"),
    );
    const { emulator, base } = await startEmulator(url);
    await expect(page(emulator, base).submit()).rejects.toMatchObject({ result: { status: 502 } });
    const [entry] = toApp(emulator);
    expect(entry).toMatchObject({ ok: false, problem: "http_error" });
    expect(entry!.summary).toBe(
      "Your app answered 500 to view_submission: TypeError: x is undefined. Check its logs.",
    );
    expect(emulator.state.modals).toHaveLength(1);
  });

  it("reports a view_submission reply that isn't JSON, and keeps the modal open", async () => {
    const { url } = await startApp((_req, res) =>
      res.writeHead(200, { "content-type": "text/html" }).end("<html>ok</html>"),
    );
    const { emulator, base } = await startEmulator(url);
    const ui = page(emulator, base);
    await expect(ui.submit()).rejects.toMatchObject({ result: { status: 502 } });
    expect(toApp(emulator)[0]).toMatchObject({ ok: false, problem: "invalid_body" });
    expect(toApp(emulator)[0]!.summary).toContain("with a body that isn't JSON (<html>ok</html>)");
    expect(emulator.state.modals).toHaveLength(1);

    // A block_actions reply is never read, so the same body is fine there.
    await ui.click();
    expect(toApp(emulator)[1]).toMatchObject({ ok: true, summary: "200" });
  });

  it("reaches an app that comes up, or restarts, after the emulator did", async () => {
    const port = await closedPort();
    const { emulator, base } = await startEmulator(`http://127.0.0.1:${port}/slack/events`);
    const ui = page(emulator, base);

    await ui.click();
    expect(toApp(emulator).at(-1)).toMatchObject({ ok: false, problem: "unreachable" });

    const first = await startApp((_req, res) => res.writeHead(200).end(), port);
    await ui.click();
    expect(toApp(emulator).at(-1)).toMatchObject({ ok: true, summary: "200" });

    // Restarted: down for one click, then back on the same port.
    await new Promise<void>((r) => {
      first.server.closeAllConnections();
      first.server.close(() => r());
    });
    await ui.click();
    expect(toApp(emulator).at(-1)).toMatchObject({ problem: "unreachable" });
    await startApp((_req, res) => res.writeHead(200).end(), port);
    await ui.click();
    expect(toApp(emulator).at(-1)).toMatchObject({ ok: true });
  });

  it("lets the page notice the emulator is gone, and reconnect when it's back", async () => {
    const first = await startEmulator("http://127.0.0.1:1/slack/events");
    const statuses: ConnectionStatus[] = [];
    const snapshots: Snapshot[] = [];
    const unsubscribe = httpClient(first.base, undefined, 50).subscribe(
      (snapshot) => snapshots.push(snapshot),
      (status) => statuses.push(status),
    );
    stops.push(async () => unsubscribe());

    await until(() => statuses.at(-1) === "open");
    first.emulator.state.home = first.emulator.state.storeView({ type: "home", blocks: [] });
    first.emulator.state.changed();
    await until(() => snapshots.at(-1)?.home !== null);

    await first.close();
    await until(() => statuses.at(-1) === "lost");

    // A new emulator on the same port: the page picks it up, with its (empty) state.
    await startEmulator("http://127.0.0.1:1/slack/events", first.port);
    await until(() => statuses.at(-1) === "open");
    expect(statuses).toEqual(["open", "lost", "open"]);
    expect(snapshots.at(-1)?.home).toBeNull();
  });
});

async function until(check: () => boolean, timeoutMs = 3000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 10));
  }
}
