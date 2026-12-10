import type { AnyBlock } from "@slack/types";
import type { ViewLike } from "../payloads";
import type { StoredMessage } from "./protocol";
import { MAX_MODALS, type WorkspaceState } from "./state";

/** What a Web API method answers: Slack's JSON, always with HTTP 200, `ok: false` on an error. */
export type ApiResult = { ok: true; [key: string]: unknown } | ApiError;
interface ApiError {
  ok: false;
  error: string;
  response_metadata?: { messages: string[] };
}

type Args = Record<string, unknown>;
type Method = (args: Args, state: WorkspaceState) => ApiResult;

function fail(error: string, hint?: string): ApiError {
  return hint
    ? { ok: false, error, response_metadata: { messages: [`[ERROR] ${hint}`] } }
    : { ok: false, error };
}

/** Thrown by an argument reader; becomes the method's error answer. */
class ArgError extends Error {
  constructor(readonly result: ApiError) {
    super(result.error);
  }
}

/**
 * Slack's SDKs send objects as JSON strings in a form body (`blocks=[...]`), and plain HTTP
 * clients as JSON. Either way, this reads the argument as a value.
 */
function json(args: Args, key: string, error = "invalid_arguments"): unknown {
  const value = args[key];
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    throw new ArgError(fail(error, `${key} isn't valid JSON`));
  }
}

function text(args: Args, key: string): string | undefined {
  const value = args[key];
  return typeof value === "string" ? value : typeof value === "number" ? String(value) : undefined;
}

function blocksArg(args: Args): AnyBlock[] | undefined {
  const blocks = json(args, "blocks", "invalid_blocks_format");
  if (blocks === undefined || blocks === null || blocks === "") return undefined;
  if (!Array.isArray(blocks)) {
    throw new ArgError(fail("invalid_blocks_format", "blocks must be an array"));
  }
  if (blocks.length > 50) {
    throw new ArgError(fail("invalid_blocks", "a message can have at most 50 blocks"));
  }
  return blocks as AnyBlock[];
}

function attachmentsArg(args: Args): StoredMessage["attachments"] {
  const attachments = json(args, "attachments", "invalid_attachments");
  if (attachments === undefined || attachments === null || attachments === "") return undefined;
  if (!Array.isArray(attachments)) throw new ArgError(fail("invalid_attachments"));
  return attachments as StoredMessage["attachments"];
}

function channelArg(args: Args, state: WorkspaceState) {
  const channel = state.channel(args.channel);
  if (!channel) {
    throw new ArgError(
      fail(
        "channel_not_found",
        `block-kit dev knows ${state.info.channels.map((c) => c.id).join(", ")} and the user ${state.info.user.id}`,
      ),
    );
  }
  return channel;
}

/** The message as Slack answers with it: no emulator-only fields. */
function wire(message: StoredMessage): Omit<StoredMessage, "channel" | "ephemeral"> {
  const { channel: _channel, ephemeral: _ephemeral, ...rest } = message;
  return rest;
}

function viewArg(args: Args, type: "modal" | "home"): ViewLike {
  const view = json(args, "view") as ViewLike | undefined;
  if (typeof view !== "object" || view === null || Array.isArray(view)) {
    throw new ArgError(fail("invalid_arguments", "missing required field: view"));
  }
  if (view.type !== type) {
    throw new ArgError(fail("invalid_arguments", `view.type must be "${type}"`));
  }
  if (!Array.isArray(view.blocks)) {
    throw new ArgError(fail("invalid_arguments", "missing required field: blocks"));
  }
  if (view.blocks.length > 100) {
    throw new ArgError(fail("invalid_arguments", "a view can have at most 100 blocks"));
  }
  if (type === "modal") {
    if (!view.title) throw new ArgError(fail("invalid_arguments", "missing required field: title"));
    if (view.title.text.length > 24) {
      throw new ArgError(
        fail(
          "invalid_arguments",
          "must be less than 25 characters [json-pointer:/view/title/text]",
        ),
      );
    }
    const needsSubmit = view.blocks.some((b) => (b as { type?: string }).type === "input");
    if (needsSubmit && !view.submit) {
      throw new ArgError(
        fail("invalid_arguments", "must provide a submit property when using input blocks"),
      );
    }
  }
  return view;
}

function trigger(args: Args, state: WorkspaceState): void {
  const error = state.useTrigger(args.trigger_id);
  if (error === "invalid_arguments") {
    throw new ArgError(fail(error, "missing required field: trigger_id"));
  }
  if (error === "expired_trigger_id") {
    throw new ArgError(
      fail(error, "a trigger_id expires 3 seconds after the interaction: ack() first, then open"),
    );
  }
  if (error) throw new ArgError(fail(error));
}

const methods: Record<string, Method> = {
  "api.test": (args) => ({ ok: true, args }),

  "auth.test": (_args, state) => {
    const { team, app } = state.info;
    return {
      ok: true,
      url: `https://${team.domain}.slack.com/`,
      team: team.name,
      user: app.name.toLowerCase().replace(/\s+/g, "_"),
      team_id: team.id,
      user_id: app.botUserId,
      bot_id: app.botId,
      is_enterprise_install: false,
    };
  },

  "chat.postMessage": (args, state) => {
    const channel = channelArg(args, state);
    const blocks = blocksArg(args);
    const attachments = attachmentsArg(args);
    const messageText = text(args, "text");
    if (!messageText && !blocks && !attachments) {
      return fail("no_text", "set text, blocks or attachments");
    }
    const message = state.botMessage(
      channel.id,
      { text: messageText ?? "", blocks, attachments, thread_ts: text(args, "thread_ts") },
      {
        username: text(args, "username"),
        icon_url: text(args, "icon_url"),
        icon_emoji: text(args, "icon_emoji"),
      },
    );
    state.messages = [...state.messages, message];
    return { ok: true, channel: channel.id, ts: message.ts, message: wire(message) };
  },

  "chat.postEphemeral": (args, state) => {
    const channel = channelArg(args, state);
    if (args.user !== state.info.user.id) {
      return fail("user_not_in_channel", `the only user is ${state.info.user.id}`);
    }
    const blocks = blocksArg(args);
    const attachments = attachmentsArg(args);
    const messageText = text(args, "text");
    if (!messageText && !blocks && !attachments) return fail("no_text");
    const message = state.botMessage(
      channel.id,
      { text: messageText ?? "", blocks, attachments, thread_ts: text(args, "thread_ts") },
      { ephemeral: true },
    );
    state.messages = [...state.messages, message];
    return { ok: true, message_ts: message.ts };
  },

  "chat.update": (args, state) => {
    const channel = channelArg(args, state);
    const ts = text(args, "ts");
    const message = state.messages.find(
      (m) => m.channel === channel.id && m.ts === ts && !m.ephemeral,
    );
    if (!message) return fail("message_not_found");
    if (message.user !== state.info.app.botUserId) return fail("cant_update_message");
    // Slack keeps blocks and attachments the call leaves out; an empty array removes them.
    const blocks = args.blocks === undefined ? message.blocks : blocksArg(args);
    const attachments = args.attachments === undefined ? message.attachments : attachmentsArg(args);
    const updated: StoredMessage = {
      ...message,
      text: text(args, "text") ?? message.text,
      blocks: blocks?.length ? blocks : undefined,
      attachments: attachments?.length ? attachments : undefined,
    };
    state.messages = state.messages.map((m) => (m === message ? updated : m));
    return {
      ok: true,
      channel: channel.id,
      ts: message.ts,
      text: updated.text ?? "",
      message: wire(updated),
    };
  },

  "chat.delete": (args, state) => {
    const channel = channelArg(args, state);
    const ts = text(args, "ts");
    const message = state.messages.find(
      (m) => m.channel === channel.id && m.ts === ts && !m.ephemeral,
    );
    if (!message) return fail("message_not_found");
    if (message.user !== state.info.app.botUserId) return fail("cant_delete_message");
    state.messages = state.messages.filter((m) => m !== message);
    return { ok: true, channel: channel.id, ts: message.ts };
  },

  "views.open": (args, state) => {
    const view = viewArg(args, "modal");
    trigger(args, state);
    const stored = state.storeView(view);
    state.modals = [stored];
    return { ok: true, view: stored };
  },

  "views.push": (args, state) => {
    const view = viewArg(args, "modal");
    trigger(args, state);
    const below = state.modals[state.modals.length - 1];
    if (!below) return fail("not_found", "views.push needs an open modal: use views.open first");
    if (state.modals.length >= MAX_MODALS) {
      return fail("push_limit_reached", `a modal stack holds at most ${MAX_MODALS} views`);
    }
    const stored = state.storeView(view, { root: below.root_view_id, previous: below.id });
    state.modals = [...state.modals, stored];
    return { ok: true, view: stored };
  },

  "views.update": (args, state) => {
    const viewId = text(args, "view_id");
    const externalId = text(args, "external_id");
    if (!viewId && !externalId) {
      return fail("invalid_arguments", "set view_id or external_id");
    }
    const matches = (v: { id: string; external_id: string }) =>
      viewId ? v.id === viewId : v.external_id === externalId;
    const current =
      state.modals.find(matches) ?? (state.home && matches(state.home) ? state.home : undefined);
    if (!current) return fail("not_found");
    const hash = text(args, "hash");
    if (hash && hash !== current.hash) {
      return fail("hash_conflict", "the view changed since this hash: it's stale");
    }
    const view = viewArg(args, current.type === "home" ? "home" : "modal");
    const stored = state.storeView(view, {
      id: current.id,
      root: current.root_view_id,
      previous: current.previous_view_id,
    });
    if (current === state.home) state.home = stored;
    else state.modals = state.modals.map((v) => (v === current ? stored : v));
    return { ok: true, view: stored };
  },

  "views.publish": (args, state) => {
    if (args.user_id !== state.info.user.id) {
      return fail("not_found", `the only user is ${state.info.user.id}`);
    }
    const hash = text(args, "hash");
    if (hash && state.home && hash !== state.home.hash) return fail("hash_conflict");
    const view = viewArg(args, "home");
    state.home = state.storeView(view, state.home ? { id: state.home.id } : {});
    return { ok: true, view: state.home };
  },

  "users.info": (args, state) => {
    const { user, team, app } = state.info;
    if (args.user === user.id) {
      return {
        ok: true,
        user: {
          id: user.id,
          team_id: team.id,
          name: user.name,
          real_name: user.realName,
          is_bot: false,
          profile: { real_name: user.realName, display_name: user.realName, team: team.id },
        },
      };
    }
    if (args.user === app.botUserId) {
      return {
        ok: true,
        user: {
          id: app.botUserId,
          team_id: team.id,
          name: app.name,
          real_name: app.name,
          is_bot: true,
          profile: { real_name: app.name, display_name: app.name, bot_id: app.botId },
        },
      };
    }
    return fail("user_not_found");
  },

  "conversations.info": (args, state) => {
    const channel = channelArg(args, state);
    return {
      ok: true,
      channel: channel.im
        ? { id: channel.id, is_im: true, user: state.info.user.id }
        : { id: channel.id, name: channel.name, is_channel: true, is_member: true },
    };
  },
};

/** The methods the emulator answers. Anything else gets `unknown_method`. */
export const METHODS = Object.keys(methods);

/** Runs a Web API method against the workspace. Changes notify the UI. */
export function callMethod(name: string, args: Args, state: WorkspaceState): ApiResult {
  const method = methods[name];
  if (!method) {
    return fail("unknown_method", `block-kit dev doesn't emulate ${name}`);
  }
  try {
    return method(args, state);
  } catch (error) {
    if (error instanceof ArgError) return error.result;
    throw error;
  }
}

/** The bot token a request carries: the `Authorization` header, or a `token` argument. */
export function requestToken(request: Request, args: Args): string | undefined {
  const bearer = /^Bearer (.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  return bearer ?? text(args, "token");
}

/** A Web API request's arguments: query string, then a JSON, form or multipart body. */
export async function readArgs(request: Request): Promise<Args> {
  const args: Args = Object.fromEntries(new URL(request.url).searchParams);
  if (request.method !== "POST") return args;
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("multipart/form-data")) {
    for (const [key, value] of await request.formData()) {
      if (typeof value === "string") args[key] = value;
    }
    return args;
  }
  const body = await request.text();
  if (type.includes("application/json")) {
    const parsed: unknown = body ? JSON.parse(body) : {};
    if (typeof parsed === "object" && parsed !== null) Object.assign(args, parsed);
    return args;
  }
  return Object.assign(args, Object.fromEntries(new URLSearchParams(body)));
}
