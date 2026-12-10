import { type PayloadIdentity, type ViewLike, viewOutput } from "../payloads";
import type { LogEntry, Snapshot, StoredMessage, StoredView, WorkspaceInfo } from "./protocol";

/** Slack keeps a modal stack at most this deep. */
export const MAX_MODALS = 3;
/** A trigger_id can open a modal for this long after the interaction that issued it. */
export const TRIGGER_TTL_MS = 3000;
const MAX_LOG = 200;

/**
 * The one-person workspace the emulator pretends to be. Every ID is a placeholder: nothing here
 * refers to a real Slack workspace.
 */
export function createWorkspaceInfo(appName: string): WorkspaceInfo {
  return {
    team: { id: "T0123456789", domain: "block-kit-dev", name: "Block Kit Dev" },
    user: { id: "U0123456789", name: "ada", realName: "Ada Lovelace" },
    app: { id: "A0123456789", name: appName, botId: "B0123456789", botUserId: "U0987654321" },
    channels: [
      { id: "C0123456789", name: "general" },
      { id: "D0123456789", name: appName, im: true },
    ],
  };
}

interface TriggerRecord {
  issuedAt: number;
  used: boolean;
}

/** What a `response_url` points at: the message an interaction came from, if any. */
export interface ResponseTarget {
  channel: string;
  messageTs?: string;
  threadTs?: string;
}

/** In-memory state: messages, the modal stack, the Home tab, and the activity log. */
export class WorkspaceState {
  readonly info: WorkspaceInfo;
  messages: StoredMessage[] = [];
  modals: StoredView[] = [];
  home: StoredView | null = null;
  log: LogEntry[] = [];
  private triggers = new Map<string, TriggerRecord>();
  private responseTargets = new Map<string, ResponseTarget>();
  private listeners = new Set<(snapshot: Snapshot) => void>();
  private lastMicros = 0;
  private logId = 0;

  constructor(
    appName: string,
    readonly requestUrl: string,
    readonly now: () => number = Date.now,
  ) {
    this.info = createWorkspaceInfo(appName);
  }

  /** What the payload builders stamp onto every payload, as this workspace. */
  get identity(): PayloadIdentity {
    const { team, user, app } = this.info;
    return {
      team: { id: team.id, domain: team.domain },
      user: { id: user.id, username: user.name, name: user.name, team_id: team.id },
      apiAppId: app.id,
      teamName: team.name,
    };
  }

  snapshot(): Snapshot {
    return {
      workspace: this.info,
      requestUrl: this.requestUrl,
      messages: this.messages,
      modals: this.modals,
      home: this.home,
      log: this.log,
    };
  }

  subscribe(listener: (snapshot: Snapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  changed(): void {
    const snapshot = this.snapshot();
    for (const listener of this.listeners) listener(snapshot);
  }

  record(entry: Omit<LogEntry, "id" | "at">): LogEntry {
    const full = { ...entry, id: ++this.logId, at: this.now() };
    this.log = [...this.log, full].slice(-MAX_LOG);
    return full;
  }

  reset(): void {
    this.messages = [];
    this.modals = [];
    this.home = null;
    this.log = [];
    this.triggers.clear();
    this.responseTargets.clear();
  }

  /** A message `ts`: seconds and microseconds, unique and increasing. */
  nextTs(): string {
    const micros = Math.max(this.now() * 1000, this.lastMicros + 1);
    this.lastMicros = micros;
    return `${Math.floor(micros / 1e6)}.${String(micros % 1e6).padStart(6, "0")}`;
  }

  channel(idOrName: unknown) {
    if (typeof idOrName !== "string") return undefined;
    // A user ID opens the app's DM with them, as chat.postMessage does.
    if (idOrName === this.info.user.id) return this.info.channels.find((c) => c.im);
    const name = idOrName.replace(/^#/, "");
    return this.info.channels.find((c) => c.id === idOrName || (!c.im && c.name === name));
  }

  findMessage(channel: string | undefined, ts: string | undefined): StoredMessage | undefined {
    return this.messages.find(
      (m) => m.ts === ts && (channel === undefined || m.channel === channel),
    );
  }

  /** A message the app's bot user sends, shaped like `chat.postMessage`'s `message`. */
  botMessage(
    channel: string,
    content: Pick<StoredMessage, "text" | "blocks" | "attachments" | "thread_ts">,
    extra: Partial<StoredMessage> = {},
  ): StoredMessage {
    const { app, team } = this.info;
    return {
      type: "message",
      channel,
      ts: this.nextTs(),
      user: app.botUserId,
      team: team.id,
      bot_id: app.botId,
      app_id: app.id,
      bot_profile: {
        id: app.botId,
        app_id: app.id,
        name: app.name,
        deleted: false,
        team_id: team.id,
      },
      ...stripUndefined(content),
      ...extra,
    };
  }

  issueTrigger(): string {
    const id = `${Math.floor(this.now() / 1000)}.${digits(10)}.${hex(32)}`;
    this.triggers.set(id, { issuedAt: this.now(), used: false });
    return id;
  }

  /** Spends a trigger_id, as `views.open`/`views.push` do. Returns Slack's error code, if any. */
  useTrigger(id: unknown): string | undefined {
    if (typeof id !== "string" || id === "") return "invalid_arguments";
    const trigger = this.triggers.get(id);
    if (!trigger) return "invalid_trigger_id";
    if (trigger.used) return "exchanged_trigger_id";
    if (this.now() - trigger.issuedAt > TRIGGER_TTL_MS) return "expired_trigger_id";
    trigger.used = true;
    return undefined;
  }

  issueResponseUrl(publicUrl: string, target: ResponseTarget): string {
    const id = `${digits(13)}/${hex(24)}`;
    this.responseTargets.set(id, target);
    return `${publicUrl}/_emulator/response/${id}`;
  }

  responseTarget(id: string): ResponseTarget | undefined {
    return this.responseTargets.get(id);
  }

  /** A view as `views.open` returns it, with a new ID and hash. */
  storeView(
    view: ViewLike,
    place: { id?: string; root?: string | null; previous?: string | null } = {},
  ): StoredView {
    const id = place.id ?? `V${digits(10)}`;
    const stored = viewOutput(
      {
        ...view,
        id,
        hash: `${Math.floor(this.now() / 1000)}.${hex(8)}`,
        root_view_id: place.root ?? id,
        previous_view_id: place.previous ?? null,
      },
      {},
      this.identity,
    );
    return { ...stored, bot_id: this.info.app.botId };
  }
}

function digits(n: number): string {
  let out = "";
  for (let i = 0; i < n; i++) out += Math.floor(Math.random() * 10);
  return out;
}

function hex(n: number): string {
  let out = "";
  for (let i = 0; i < n; i++) out += Math.floor(Math.random() * 16).toString(16);
  return out;
}

function stripUndefined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}
