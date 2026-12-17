import { postSigned } from "../interactivity/client";
import { isCrossSite, readCapped, TRANSPORT_HEADER } from "../interactivity/guard";
import { encodeInteraction } from "../interactivity/transport";
import type { ViewLike } from "../payloads";
import {
  type ComposeRequest,
  FONTS,
  PACKAGE_FONTS,
  IMPORT_MAP,
  ROUTES,
  type Snapshot,
  type StoredMessage,
} from "./protocol";
import { MAX_MODALS, type ResponseTarget, WorkspaceState } from "./state";
import { callMethod, readArgs, requestToken } from "./webApi";

export interface EmulatorOptions {
  /** The app's request URL, where interactions, events and slash commands go. */
  requestUrl: string;
  /** The signing secret the app verifies requests with. */
  signingSecret: string;
  /**
   * The bot token the app sends to the fake Web API. When unset, any `xoxb-`/`xoxp-` token is
   * accepted.
   */
  botToken?: string;
  /** Where the app reaches the emulator, for the `response_url`s it hands out. No trailing slash. */
  publicUrl: string;
  /**
   * The address the server listens on (`--host`). Requests must name it, or a loopback name, as
   * their `Host`, so a DNS-rebound site can't reach the emulator. On a wildcard address (`0.0.0.0`,
   * `::`) any `Host` is accepted. Defaults to 127.0.0.1.
   */
  host?: string;
  /** The app's display name in the UI. */
  appName?: string;
  /**
   * Reads a file the page loads, by its path under `ROUTES.assets`: an ES module of an installed
   * package the import map points at (`react.js`, `mdast-util-gfm.js`, `esm-3.js`, ...), one of the
   * package's dist/ files (`dev-page.js`, `index.js` and its chunks, `transport.js`, `styles.css`),
   * `package-fonts/<file>` from the package's own fonts directory, or `fonts/<package>/<file>`
   * from an installed `@fontsource` package. Only paths that pass `assetPath` reach it. `undefined` is a 404.
   */
  readAsset?: (path: string) => Promise<Uint8Array<ArrayBuffer> | undefined>;
  /** The font packages that are installed (`lato`, `roboto-mono`), whose stylesheets the page links. */
  fonts?: string[];
  /** How long the app has to answer. Defaults to Slack's 3 seconds; shorter in tests. */
  ackTimeoutMs?: number;
  /** Injectable for tests; defaults to the global `fetch`. */
  fetch?: typeof fetch;
  now?: () => number;
}

export interface Emulator {
  /** Answers every route: the UI, the fake Web API and `response_url`s. */
  fetch: (request: Request) => Promise<Response>;
  state: WorkspaceState;
  snapshot: () => Snapshot;
}

/** Slack's own limit on a payload body. */
const MAX_BODY_BYTES = 1024 * 1024;
/** Slack gives up on an app that hasn't acknowledged within this long. */
export const ACK_TIMEOUT_MS = 3000;

/** Why a delivery to the app failed, each with what to do about it. */
export type ProblemKind =
  | "unreachable"
  | "timeout"
  | "rejected"
  | "not_found"
  | "http_error"
  | "invalid_body";

interface Delivery {
  ok: boolean;
  status?: number;
  text: string;
  json?: unknown;
  problem?: { kind: ProblemKind; message: string };
}

function snippet(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > 80 ? `${line.slice(0, 80)}…` : line;
}

/** The connection error's code (`ECONNREFUSED`) under fetch's generic "fetch failed". */
function errorCode(error: unknown): string | undefined {
  for (let e = error as { code?: unknown; cause?: unknown } | undefined; e; e = e.cause as never) {
    if (typeof e.code === "string") return e.code;
  }
  return undefined;
}

/**
 * A local stand-in for Slack: serves a browser UI, sends the UI's interactions to the app signed
 * like Slack does, and answers the app's Web API calls so its replies show up in the UI.
 */
export function createEmulator(options: EmulatorOptions): Emulator {
  const state = new WorkspaceState(options.appName ?? "Your app", options.requestUrl, options.now);
  const doFetch = options.fetch ?? fetch;

  const timeoutMs = options.ackTimeoutMs ?? ACK_TIMEOUT_MS;

  /** What went wrong with a reply, phrased as what the developer should check. */
  function diagnose(name: string, res: Response, text: string, expectJson: boolean) {
    const url = options.requestUrl;
    if (res.status === 401 || res.status === 403) {
      return {
        kind: "rejected" as const,
        message:
          `Your app answered ${res.status} to ${name}: it most likely rejected the request ` +
          `signature, because its signing secret isn't block-kit dev's. Give both the same one: ` +
          `--signing-secret, or SLACK_SIGNING_SECRET.`,
      };
    }
    if (res.status === 404) {
      return {
        kind: "not_found" as const,
        message:
          `Your app answered 404 for ${new URL(url).pathname}. Bolt listens on /slack/events by ` +
          `default: check --request-url, or pass --app-port.`,
      };
    }
    if (!res.ok) {
      return {
        kind: "http_error" as const,
        message: `Your app answered ${res.status} to ${name}${text ? `: ${snippet(text)}` : ""}. Check its logs.`,
      };
    }
    if (expectJson && text.trim()) {
      try {
        JSON.parse(text);
      } catch {
        return {
          kind: "invalid_body" as const,
          message: `Your app answered ${name} with a body that isn't JSON (${snippet(text)}). Slack expects JSON, or an empty body.`,
        };
      }
    }
    return undefined;
  }

  /**
   * POSTs a signed body to the app and records the exchange. Like Slack, it waits at most 3 seconds
   * for the reply, so an app that hangs can't leave the page waiting.
   */
  async function deliver(
    name: string,
    body: string,
    contentType: string,
    request: unknown,
    expectJson = false,
  ): Promise<Delivery> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeoutMs);
    let delivery: Delivery;
    try {
      const res = await postSigned({
        requestUrl: options.requestUrl,
        signingSecret: options.signingSecret,
        body,
        fetch: (url, init) =>
          doFetch(url, {
            ...init,
            headers: { ...(init?.headers as Record<string, string>), "content-type": contentType },
            signal: abort.signal,
          }),
      });
      const text = await res.text();
      let json: unknown;
      try {
        json = text ? JSON.parse(text) : undefined;
      } catch {
        json = undefined;
      }
      const problem = diagnose(name, res, text, expectJson);
      delivery = { ok: !problem, status: res.status, text, json, problem };
    } catch (error) {
      const message = abort.signal.aborted
        ? `Your app didn't answer ${name} within ${timeoutMs / 1000} seconds, so Slack would show the user an error. Call ack() first, then do the slow work.`
        : `Couldn't reach ${options.requestUrl}. Is your app running?${errorCode(error) ? ` (${errorCode(error)})` : ""}`;
      delivery = {
        ok: false,
        text: "",
        problem: { kind: abort.signal.aborted ? "timeout" : "unreachable", message },
      };
    } finally {
      clearTimeout(timer);
    }
    state.record({
      direction: "to-app",
      name,
      ok: delivery.ok,
      summary: delivery.problem?.message ?? String(delivery.status),
      problem: delivery.problem?.kind,
      request,
      response: delivery.json ?? (delivery.text || undefined),
    });
    state.changed();
    return delivery;
  }

  /** Slack only reads the reply to these two; to the rest, anything 2xx is an ack. */
  const EXPECTS_JSON = new Set(["view_submission", "block_suggestion"]);

  function deliverPayload(payload: Record<string, unknown>) {
    const type = String(payload.type);
    return deliver(
      type,
      encodeInteraction(payload),
      "application/x-www-form-urlencoded",
      payload,
      EXPECTS_JSON.has(type),
    );
  }

  function eventEnvelope(event: Record<string, unknown>) {
    const { team, app } = state.info;
    return {
      token: "verification-token",
      team_id: team.id,
      context_team_id: team.id,
      context_enterprise_id: null,
      api_app_id: app.id,
      event: { ...event, event_ts: event.event_ts ?? state.nextTs() },
      type: "event_callback",
      event_id: `Ev${Math.random().toString().slice(2, 12)}`,
      event_time: Math.floor(state.now() / 1000),
      authorizations: [
        {
          enterprise_id: null,
          team_id: team.id,
          user_id: app.botUserId,
          is_bot: true,
          is_enterprise_install: false,
        },
      ],
      is_ext_shared_channel: false,
    };
  }

  function sendEvent(event: Record<string, unknown>) {
    const body = eventEnvelope(event);
    return deliver(String(event.type), JSON.stringify(body), "application/json", body);
  }

  function responseUrl(target: ResponseTarget): string {
    return state.issueResponseUrl(options.publicUrl, target);
  }

  /** Posts what a `response_url` or a slash command's reply asks for. */
  function applyResponse(target: ResponseTarget, body: Record<string, unknown>): void {
    const original = target.messageTs
      ? state.findMessage(target.channel, target.messageTs)
      : undefined;
    if (body.delete_original === true || body.delete_original === "true") {
      state.messages = state.messages.filter((m) => m !== original);
      return;
    }
    const content = {
      text: typeof body.text === "string" ? body.text : "",
      blocks: Array.isArray(body.blocks) ? body.blocks : undefined,
      attachments: Array.isArray(body.attachments) ? body.attachments : undefined,
    };
    if ((body.replace_original === true || body.replace_original === "true") && original) {
      state.messages = state.messages.map((m) => (m === original ? { ...m, ...content } : m));
      return;
    }
    const threadTs = typeof body.thread_ts === "string" ? body.thread_ts : target.threadTs;
    const message = state.botMessage(
      target.channel,
      { ...content, thread_ts: threadTs },
      body.response_type === "in_channel" ? {} : { ephemeral: true },
    );
    state.messages = [...state.messages, message];
  }

  /** The stored view a payload refers to, with the state the UI collected. */
  function currentView(view: unknown) {
    const given = view as { id?: string; state?: unknown } | undefined;
    const stored =
      state.modals.find((v) => v.id === given?.id) ??
      (state.home?.id === given?.id ? state.home : undefined);
    return stored && { ...stored, state: given?.state ?? stored.state };
  }

  function applyResponseAction(viewId: string, delivery: Delivery): Response {
    const action = delivery.json as
      | { response_action?: string; view?: ViewLike; errors?: Record<string, string> }
      | undefined;
    const index = state.modals.findIndex((v) => v.id === viewId);
    const current = state.modals[index];
    switch (action?.response_action) {
      case "errors":
        // The UI shows these under the inputs, as the modal stays open.
        return Response.json({ response_action: "errors", errors: action.errors ?? {} });
      case "update":
        if (current && action.view) {
          const stored = state.storeView(action.view, {
            id: current.id,
            root: current.root_view_id,
            previous: current.previous_view_id,
          });
          state.modals = state.modals.map((v) => (v === current ? stored : v));
        }
        break;
      case "push":
        if (current && action.view && state.modals.length < MAX_MODALS) {
          const top = state.modals[state.modals.length - 1]!;
          state.modals = [
            ...state.modals,
            state.storeView(action.view, { root: top.root_view_id, previous: top.id }),
          ];
        }
        break;
      case "clear":
        state.modals = [];
        break;
      default:
        // An empty ack closes the submitted view.
        state.modals = state.modals.filter((v) => v.id !== viewId);
    }
    state.changed();
    return Response.json({ ok: true });
  }

  /** What the page gets when the app failed: the reason, which its banner also shows. */
  function failed(delivery: Delivery): Response {
    return Response.json(
      { error: delivery.problem?.message ?? "The app failed" },
      { status: delivery.problem?.kind === "timeout" ? 504 : 502 },
    );
  }

  /** An interaction from the UI, in `httpTransport`'s format: completed, signed and sent on. */
  async function relay(request: Request): Promise<Response> {
    const body = await readCapped(request, MAX_BODY_BYTES);
    if (body === undefined) return new Response("Payload Too Large", { status: 413 });
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(new URLSearchParams(body).get("payload") ?? "");
    } catch {
      return new Response("Expected a form-encoded `payload`", { status: 400 });
    }
    const container = payload.container as
      | { type?: string; channel_id?: string; message_ts?: string; is_ephemeral?: boolean }
      | undefined;

    switch (payload.type) {
      case "block_actions": {
        payload.trigger_id = state.issueTrigger();
        if (container?.type === "message" && container.channel_id) {
          const channel = state.channel(container.channel_id);
          const message = state.findMessage(container.channel_id, container.message_ts);
          payload.channel = {
            id: container.channel_id,
            name: channel?.im ? "directmessage" : channel?.name,
          };
          if (message && !message.ephemeral) {
            const { channel: _c, ephemeral: _e, ...wire } = message;
            payload.message = wire;
          }
          payload.response_url = responseUrl({
            channel: container.channel_id,
            messageTs: container.message_ts,
            threadTs: message?.thread_ts,
          });
        } else {
          // Actions in a view have no response_url.
          delete payload.response_url;
          const view = currentView(payload.view);
          if (view) payload.view = view;
        }
        const delivery = await deliverPayload(payload);
        return delivery.ok ? Response.json({ ok: true }) : failed(delivery);
      }
      case "view_submission": {
        const view = currentView(payload.view);
        if (!view) return new Response("That modal isn't open any more", { status: 409 });
        payload.view = view;
        payload.trigger_id = state.issueTrigger();
        const delivery = await deliverPayload(payload);
        if (!delivery.ok) return failed(delivery);
        return applyResponseAction(view.id, delivery);
      }
      case "view_closed": {
        const view = currentView(payload.view);
        if (view?.notify_on_close) {
          payload.view = view;
          await deliverPayload(payload);
        }
        // The UI marks the X on a stack of views as clearing it; the footer button closes one.
        state.modals =
          payload.is_cleared === true ? [] : state.modals.filter((v) => v.id !== view?.id);
        state.changed();
        return Response.json({ ok: true });
      }
      case "block_suggestion": {
        if (container?.type === "view") {
          const view = currentView(payload.view);
          if (view) payload.view = view;
        }
        const delivery = await deliverPayload(payload);
        if (!delivery.ok) return failed(delivery);
        return Response.json(delivery.json ?? { options: [] });
      }
      default:
        return new Response(`Unknown payload type ${String(payload.type)}`, { status: 400 });
    }
  }

  async function slashCommand(channelId: string, text: string): Promise<void> {
    const command = text.trim().split(/\s+/)[0] ?? "";
    const argText = text.trim().slice(command.length).trim();
    const channel = state.channel(channelId);
    const { team, user, app } = state.info;
    const target: ResponseTarget = { channel: channelId };
    const fields = {
      token: "verification-token",
      team_id: team.id,
      team_domain: team.domain,
      channel_id: channelId,
      channel_name: channel?.im ? "directmessage" : (channel?.name ?? ""),
      user_id: user.id,
      user_name: user.name,
      command,
      text: argText,
      api_app_id: app.id,
      is_enterprise_install: "false",
      response_url: responseUrl(target),
      trigger_id: state.issueTrigger(),
    };
    const delivery = await deliver(
      command,
      new URLSearchParams(fields).toString(),
      "application/x-www-form-urlencoded",
      fields,
    );
    if (!delivery.ok) {
      // The error codes Slack itself shows the user for a command that failed this way.
      const error =
        delivery.problem?.kind === "unreachable"
          ? "dispatch_failed"
          : delivery.problem?.kind === "timeout"
            ? "operation_timeout"
            : "http_service_error";
      state.messages = [
        ...state.messages,
        {
          ...state.botMessage(channelId, { text: `${command} failed with the error "${error}"` }),
          username: "Slackbot",
          bot_profile: undefined,
          ephemeral: true,
        },
      ];
      return;
    }
    const reply =
      typeof delivery.json === "object" && delivery.json !== null
        ? (delivery.json as Record<string, unknown>)
        : delivery.text.trim()
          ? { text: delivery.text }
          : undefined;
    if (reply?.response_type === "in_channel") {
      state.messages = [...state.messages, userMessage(channelId, text)];
    }
    if (reply) applyResponse(target, reply);
  }

  function userMessage(channel: string, text: string, threadTs?: string): StoredMessage {
    return {
      type: "message",
      channel,
      ts: state.nextTs(),
      user: state.info.user.id,
      team: state.info.team.id,
      text,
      ...(threadTs ? { thread_ts: threadTs } : {}),
    };
  }

  async function compose(request: Request): Promise<Response> {
    const body = (await request.json()) as ComposeRequest;
    const channel = state.channel(body.channel);
    if (!channel || typeof body.text !== "string" || body.text.trim() === "") {
      return new Response("Expected a channel and some text", { status: 400 });
    }
    if (body.text.startsWith("/")) {
      await slashCommand(channel.id, body.text);
      state.changed();
      return Response.json({ ok: true });
    }
    // "@Your app" mentions the bot, as picking it from Slack's autocomplete would.
    const text = body.text.replaceAll(`@${state.info.app.name}`, `<@${state.info.app.botUserId}>`);
    const message = userMessage(channel.id, text, body.thread_ts);
    state.messages = [...state.messages, message];
    state.changed();
    const event = {
      type: "message",
      channel: channel.id,
      channel_type: channel.im ? "im" : "channel",
      user: message.user,
      team: message.team,
      text: message.text,
      ts: message.ts,
      event_ts: message.ts,
      ...(message.thread_ts ? { thread_ts: message.thread_ts } : {}),
    };
    await sendEvent(event);
    if (!channel.im && text.includes(`<@${state.info.app.botUserId}>`)) {
      const { channel_type: _type, ...mention } = event;
      await sendEvent({ ...mention, type: "app_mention" });
    }
    return Response.json({ ok: true });
  }

  async function homeOpened(request: Request): Promise<Response> {
    const { tab } = (await request.json().catch(() => ({}))) as { tab?: string };
    await sendEvent({
      type: "app_home_opened",
      user: state.info.user.id,
      channel: state.info.channels.find((c) => c.im)?.id,
      tab: tab === "messages" ? "messages" : "home",
      ...(state.home && tab !== "messages" ? { view: state.home } : {}),
    });
    return Response.json({ ok: true });
  }

  async function webApi(request: Request, method: string): Promise<Response> {
    let args: Record<string, unknown>;
    try {
      args = await readArgs(request);
    } catch {
      return Response.json({ ok: false, error: "invalid_json" });
    }
    const token = requestToken(request, args);
    const { token: _token, ...logged } = args;
    let result: ReturnType<typeof callMethod>;
    if (!token) result = { ok: false, error: "not_authed" };
    else if (options.botToken ? token !== options.botToken : !/^xox[bp]-/.test(token)) {
      result = { ok: false, error: "invalid_auth" };
    } else result = callMethod(method, args, state);
    state.record({
      direction: "from-app",
      name: method,
      ok: result.ok,
      summary: result.ok ? "ok" : result.error,
      request: logged,
      response: result,
    });
    state.changed();
    return Response.json(result);
  }

  async function respondUrl(request: Request, id: string): Promise<Response> {
    const target = state.responseTarget(id);
    if (!target) return new Response("no_active_hooks", { status: 404 });
    const type = request.headers.get("content-type") ?? "";
    const text = await request.text();
    let body: Record<string, unknown>;
    try {
      body = type.includes("application/json")
        ? JSON.parse(text)
        : JSON.parse(new URLSearchParams(text).get("payload") ?? "");
    } catch {
      return new Response("invalid_payload", { status: 400 });
    }
    applyResponse(target, body);
    state.record({
      direction: "from-app",
      name: "response_url",
      ok: true,
      summary: "ok",
      request: body,
    });
    state.changed();
    return Response.json({ ok: true });
  }

  function events(request: Request): Response {
    const encoder = new TextEncoder();
    let cleanup = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const send = (snapshot: Snapshot) =>
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(snapshot)}\n\n`));
        send(state.snapshot());
        const unsubscribe = state.subscribe(send);
        // A comment now and then keeps proxies and idle timeouts from closing the stream.
        const ping = setInterval(() => controller.enqueue(encoder.encode(": ping\n\n")), 20_000);
        cleanup = () => {
          clearInterval(ping);
          unsubscribe();
        };
        request.signal.addEventListener("abort", () => {
          cleanup();
          try {
            controller.close();
          } catch {
            // Already closed.
          }
        });
      },
      cancel() {
        cleanup();
      },
    });
    return new Response(stream, {
      headers: {
        "content-type": "text/event-stream",
        "cache-control": "no-store",
        connection: "keep-alive",
      },
    });
  }

  async function asset(path: string): Promise<Response> {
    const type = assetPath(path) ? CONTENT_TYPES[path.slice(path.lastIndexOf(".") + 1)] : undefined;
    const body = type && (await options.readAsset?.(path));
    if (!type || !body) return new Response("Not found", { status: 404 });
    return new Response(body, { headers: { "content-type": type, "cache-control": "no-store" } });
  }

  const handler = async (request: Request): Promise<Response> => {
    const { hostname, pathname } = new URL(request.url);
    // A site that rebinds its own name to 127.0.0.1 is same-origin with the emulator, but its
    // requests still carry its name as the Host.
    if (!hostAllowed(hostname, options.host ?? "127.0.0.1")) {
      return new Response("Forbidden: unexpected Host", { status: 403 });
    }

    // The app's Web API calls and response_url posts carry neither Origin nor Sec-Fetch-Site; a
    // page on another site that sends one (a form post, an <img> GET) mustn't act as the app.
    const forApp =
      pathname.startsWith("/api/") ||
      (pathname.startsWith(ROUTES.responseUrl) && request.method === "POST");
    if (forApp && isCrossSite(request)) return new Response("Forbidden", { status: 403 });
    if (pathname.startsWith("/api/")) return webApi(request, pathname.slice("/api/".length));
    if (pathname.startsWith(ROUTES.responseUrl) && request.method === "POST") {
      return respondUrl(request, pathname.slice(ROUTES.responseUrl.length));
    }

    if (request.method === "GET") {
      if (pathname === "/") return page(state.info.app.name, options.fonts ?? []);
      if (pathname === ROUTES.events) return events(request);
      if (pathname.startsWith(ROUTES.assets)) return asset(pathname.slice(ROUTES.assets.length));
      return new Response("Not found", { status: 404 });
    }

    // The UI's own calls carry the transport header, which a cross-site form can't send, and a
    // cross-site fetch can't either without a CORS preflight this server never answers.
    if (request.method !== "POST") return new Response("Method Not Allowed", { status: 405 });
    if (!request.headers.has(TRANSPORT_HEADER)) return new Response("Forbidden", { status: 403 });
    switch (pathname) {
      case ROUTES.relay:
        return relay(request);
      case ROUTES.compose:
        return compose(request);
      case ROUTES.homeOpened:
        return homeOpened(request);
      case ROUTES.reset:
        state.reset();
        state.changed();
        return Response.json({ ok: true });
      default:
        return new Response("Not found", { status: 404 });
    }
  };

  return { fetch: handler, state, snapshot: () => state.snapshot() };
}

const CONTENT_TYPES: Record<string, string> = {
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  woff2: "font/woff2",
  woff: "font/woff",
};

/**
 * Whether a request whose URL names `hostname` (from its `Host` header) may reach an emulator
 * listening on `host`: a loopback name, or `host` itself. Anything goes on a wildcard address,
 * which is reached under names the emulator can't know.
 */
export function hostAllowed(hostname: string, host: string): boolean {
  if (host === "0.0.0.0" || host === "::") return true;
  if (["localhost", "127.0.0.1", "[::1]"].includes(hostname)) return true;
  try {
    // Written the way a URL's hostname is: lowercase, IPv6 bracketed and compressed.
    return new URL(`http://${host.includes(":") ? `[${host}]` : host}`).hostname === hostname;
  } catch {
    return false;
  }
}

/**
 * Whether the page may load this path under `ROUTES.assets`: a dist/ script or stylesheet (not the
 * CLI), a file of the package's own fonts, or a file of an allowed Fontsource package. No path
 * can climb out of either directory.
 */
export function assetPath(path: string): boolean {
  if (/^[\w-]+\.(js|css)$/.test(path)) return path !== "cli.js";
  const font = /^fonts\/([\w-]+)\/(?:[\w-]+\.css|files\/[\w-]+\.woff2?)$/.exec(path);
  if (font !== null) return font[1]! in FONTS;
  return new RegExp(`^${PACKAGE_FONTS}(?:fonts\\.css|[\\w-]+\\.woff2)$`).test(path);
}

function page(appName: string, fonts: string[]): Response {
  const title = `${appName} · block-kit dev`.replace(/[<>&"]/g, "");
  // The package's Lato 3, and Roboto Mono when the project has it installed; otherwise the system
  // fonts that the stylesheet falls back to.
  const fontLinks = [`${ROUTES.assets}${PACKAGE_FONTS}fonts.css`]
    .concat(
      fonts
        .filter((name) => name in FONTS)
        .flatMap((name) => FONTS[name]!.map((file) => `${ROUTES.assets}fonts/${name}/${file}`)),
    )
    .map((href) => `<link rel="stylesheet" href="${href}">`)
    .join("\n");
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title>
<script type="importmap">${JSON.stringify({ imports: IMPORT_MAP })}</script>
<link rel="stylesheet" href="${ROUTES.assets}styles.css">
${fontLinks}
</head>
<body>
<div id="root"></div>
<script type="module" src="${ROUTES.assets}dev-page.js"></script>
</body>
</html>
`;
  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}
