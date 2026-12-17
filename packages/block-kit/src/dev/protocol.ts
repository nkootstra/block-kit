// What the `block-kit dev` server and its browser UI say to each other. Types and constants only,
// so the UI bundle can import it without pulling in server code.

import type { AnyBlock } from "@slack/types";
import type { SlackAttachment } from "../Message";
import type { viewOutput } from "../payloads";

/** Routes the UI uses. Everything else on the server is the fake Web API or the UI's page. */
export const ROUTES = {
  events: "/_emulator/events",
  relay: "/_emulator/relay",
  compose: "/_emulator/compose",
  homeOpened: "/_emulator/home-opened",
  reset: "/_emulator/reset",
  /** The package's dist/ files the page loads, and the fonts, under this prefix. */
  assets: "/_emulator/",
  responseUrl: "/_emulator/response/",
} as const;

/**
 * The page's import map. The page's own code (dist/dev-page.js) and the package's browser files
 * (dist/index.js and its chunks, dist/transport.js) keep their bare imports, and the browser
 * resolves them here: React from the installed react and react-dom (see commonjs.ts), the parser
 * chunk's and the code highlighter's dependencies from their installed packages (see esm.ts), and the package from its own
 * dist files. `vendor.test.ts` checks it covers every runtime dependency and points only at files
 * the emulator serves.
 */
export const IMPORT_MAP: Record<string, string> = {
  react: `${ROUTES.assets}react.js`,
  "react/jsx-runtime": `${ROUTES.assets}react-jsx-runtime.js`,
  "react-dom": `${ROUTES.assets}react-dom.js`,
  "react-dom/client": `${ROUTES.assets}react-dom-client.js`,
  "mdast-util-from-markdown": `${ROUTES.assets}mdast-util-from-markdown.js`,
  "mdast-util-gfm": `${ROUTES.assets}mdast-util-gfm.js`,
  "micromark-extension-gfm": `${ROUTES.assets}micromark-extension-gfm.js`,
  "shiki/core": `${ROUTES.assets}shiki-core.js`,
  "shiki/engine/javascript": `${ROUTES.assets}shiki-engine-javascript.js`,
  "shiki/langs": `${ROUTES.assets}shiki-langs.js`,
  "@nkootstra/block-kit": `${ROUTES.assets}index.js`,
  "@nkootstra/block-kit/transport": `${ROUTES.assets}transport.js`,
};

/**
 * The Fontsource packages the page uses for code when they're installed, and the stylesheets it
 * loads. Lato isn't here: the page always loads the package's own Lato 3 (`PACKAGE_FONTS`).
 */
export const FONTS: Record<string, string[]> = {
  "roboto-mono": ["400.css"],
};

/** Where the page loads the package's `fonts.css` and the files it names from, under `ROUTES.assets`. */
export const PACKAGE_FONTS = "package-fonts/";

/** A view as the emulator stores it: what `views.open` and `views.publish` answer with. */
export type StoredView = ReturnType<typeof viewOutput>;

export interface StoredMessage {
  type: "message";
  channel: string;
  ts: string;
  text?: string;
  blocks?: AnyBlock[];
  attachments?: SlackAttachment[];
  /** The sender: the developer's user, or the app's bot user. */
  user: string;
  team: string;
  bot_id?: string;
  app_id?: string;
  bot_profile?: { id: string; app_id: string; name: string; deleted: false; team_id: string };
  username?: string;
  icon_url?: string;
  icon_emoji?: string;
  thread_ts?: string;
  /** Shown only to the developer's user, with Slack's "Only visible to you". */
  ephemeral?: boolean;
}

export interface WorkspaceInfo {
  team: { id: string; domain: string; name: string };
  user: { id: string; name: string; realName: string };
  app: { id: string; name: string; botId: string; botUserId: string };
  channels: { id: string; name: string; im?: boolean }[];
}

export interface LogEntry {
  id: number;
  /** Milliseconds since the epoch. */
  at: number;
  /** `to-app`: the emulator sent it to the app. `from-app`: the app called the emulator. */
  direction: "to-app" | "from-app";
  /** The payload type or event (`block_actions`, `app_home_opened`) or Web API method. */
  name: string;
  ok: boolean;
  /** One line, e.g. the error code or the app's HTTP status, or what to do about a failure. */
  summary: string;
  /**
   * Why a delivery to the app failed: it wasn't running, didn't answer in time, rejected the
   * signature, has no route at the request URL, failed, or answered with a body that isn't JSON.
   */
  problem?: "unreachable" | "timeout" | "rejected" | "not_found" | "http_error" | "invalid_body";
  request?: unknown;
  response?: unknown;
}

/** Everything the UI shows, sent whole on every change. */
export interface Snapshot {
  workspace: WorkspaceInfo;
  requestUrl: string;
  messages: StoredMessage[];
  /** The open modals, bottom first. Only the last one is visible. */
  modals: StoredView[];
  home: StoredView | null;
  log: LogEntry[];
}

/** The body of a `POST ROUTES.compose`: a message or slash command typed into the composer. */
export interface ComposeRequest {
  channel: string;
  text: string;
  thread_ts?: string;
}
