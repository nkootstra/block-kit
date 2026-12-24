import { type FormEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  BlockKitProvider,
  type BlockKitProviderProps,
  HomeTab,
  type HomeTabView,
  Message,
  Modal,
  type ModalView,
  type Resolvers,
} from "../../index";
import { TRANSPORT_HEADER } from "../../interactivity/guard";
import { httpTransport } from "../../interactivity/transport";
import { type ConnectionStatus, type EmulatorClient, httpClient } from "./client";
import {
  type ComposeRequest,
  type LogEntry,
  ROUTES,
  type Snapshot,
  type StoredMessage,
} from "../protocol";
import { isComposing } from "../../elements/isComposing";

type Place = { kind: "channel"; id: string } | { kind: "app"; tab: "home" | "messages" };

type Post = (path: string, body: unknown) => void;

/** The emulator's state, kept current over its event stream, and whether the stream is up. */
function useSnapshot(client: EmulatorClient) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [status, setStatus] = useState<ConnectionStatus>("connecting");
  useEffect(() => client.subscribe(setSnapshot, setStatus), [client]);
  return { snapshot, status };
}

// Creating it connects nothing: the page subscribes once it renders.
const defaultClient = httpClient();

export function App({ client = defaultClient }: { client?: EmulatorClient }) {
  const { snapshot, status } = useSnapshot(client);
  // An interaction the emulator couldn't take at all (it's gone, or the modal closed meanwhile).
  const [pageError, setPageError] = useState<string>();
  const [chosen, setPlace] = useState<Place>();
  // Which of a modal's buttons was pressed: the X closes the whole stack, the footer button one view.
  const lastModalClick = useRef<"x" | "other">("other");
  const modalCount = snapshot?.modals.length ?? 0;
  const modalCountRef = useRef(modalCount);
  modalCountRef.current = modalCount;

  const post = useMemo<Post>(
    () => (path, body) => {
      client
        .fetch(path, {
          method: "POST",
          headers: { "content-type": "application/json", [TRANSPORT_HEADER]: "ui" },
          body: JSON.stringify(body),
        })
        .then(
          () => setPageError(undefined),
          () => setPageError("Couldn't reach block-kit dev. Is it still running?"),
        );
    },
    [client],
  );

  const transport = useMemo(() => {
    const base = httpTransport({
      url: ROUTES.relay,
      fetch: client.fetch,
      onResponse: (_payload, result) => {
        // The app's own failures show from the log; these are the emulator's.
        if (result.ok || isAppFailure(result.raw)) setPageError(undefined);
        else setPageError(`block-kit dev answered ${result.status}: ${String(result.raw ?? "")}`);
      },
      onError: (_payload, error) => {
        if (!error.result) setPageError("Couldn't reach block-kit dev. Is it still running?");
      },
    });
    return {
      ...base,
      onClose: (payload: Parameters<typeof base.onClose>[0]) =>
        base.onClose({
          ...payload,
          is_cleared: lastModalClick.current === "x" && modalCountRef.current > 1,
        }),
    };
  }, [client]);

  // The workspace never changes while the emulator runs, but every snapshot is a new object.
  const workspaceJson = snapshot ? JSON.stringify(snapshot.workspace) : "";
  const providerProps = useMemo(() => {
    if (!workspaceJson) return undefined;
    const { team, user, app, channels } = JSON.parse(workspaceJson) as Snapshot["workspace"];
    const resolvers: Resolvers = {
      user: (id) => (id === user.id ? user.realName : id === app.botUserId ? app.name : undefined),
      channel: (id) => channels.find((c) => c.id === id && !c.im)?.name,
    };
    const identity = {
      team: { id: team.id, domain: team.domain },
      user: { id: user.id, username: user.name, name: user.name, team_id: team.id },
      apiAppId: app.id,
      teamName: team.name,
    };
    return { ...transport, identity, resolvers };
  }, [workspaceJson, transport]);

  if (!snapshot || !providerProps) {
    return (
      <div className="bkd-loading" role="status">
        {status === "lost"
          ? "Can't reach block-kit dev. Is it running? Retrying…"
          : "Connecting to block-kit dev…"}
      </div>
    );
  }

  const { workspace } = snapshot;
  const dm = workspace.channels.find((c) => c.im)!;
  const place: Place = chosen ?? {
    kind: "channel",
    id: workspace.channels.find((c) => !c.im)!.id,
  };

  const open = (next: Place) => {
    setPlace(next);
    if (next.kind === "app") post(ROUTES.homeOpened, { tab: next.tab });
  };

  const channelId = place.kind === "channel" ? place.id : dm.id;
  const appProblem = lastAppProblem(snapshot.log);

  return (
    <div className="bkd-shell">
      <nav className="bkd-sidebar" aria-label="Workspace">
        <div className="bkd-team">{workspace.team.name}</div>
        <div className="bkd-section">Channels</div>
        {workspace.channels
          .filter((c) => !c.im)
          .map((c) => (
            <button
              key={c.id}
              type="button"
              className="bkd-nav"
              aria-current={place.kind === "channel" && place.id === c.id ? "page" : undefined}
              onClick={() => open({ kind: "channel", id: c.id })}
            >
              # {c.name}
            </button>
          ))}
        <div className="bkd-section">Apps</div>
        <button
          type="button"
          className="bkd-nav"
          aria-current={place.kind === "app" ? "page" : undefined}
          onClick={() => open({ kind: "app", tab: "home" })}
        >
          {workspace.app.name}
        </button>
        <div className="bkd-sidebar__foot">
          <button type="button" className="bkd-link" onClick={() => post(ROUTES.reset, {})}>
            Clear everything
          </button>
        </div>
      </nav>

      <main className="bkd-main">
        <header className="bkd-header">
          {place.kind === "channel" ? (
            <h1># {workspace.channels.find((c) => c.id === place.id)?.name}</h1>
          ) : (
            <>
              <h1>{workspace.app.name}</h1>
              <div className="bkd-tabs" role="tablist">
                {(["home", "messages"] as const).map((tab) => (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={place.tab === tab}
                    onClick={() => open({ kind: "app", tab })}
                  >
                    {tab === "home" ? "Home" : "Messages"}
                  </button>
                ))}
              </div>
            </>
          )}
        </header>
        {status === "lost" ? (
          <div className="bkd-banner bkd-banner--lost" role="alert">
            Lost the connection to block-kit dev. Is it still running? Reconnecting…
          </div>
        ) : pageError ? (
          <div className="bkd-banner" role="alert">
            {pageError}
          </div>
        ) : (
          appProblem && (
            <div className="bkd-banner" role="alert" data-problem={appProblem.problem}>
              {appProblem.summary}
            </div>
          )
        )}

        {place.kind === "app" && place.tab === "home" ? (
          <div className="bkd-home">
            {snapshot.home ? (
              <BlockKitProvider {...providerProps} surface="home">
                <HomeTab view={snapshot.home as HomeTabView} />
              </BlockKitProvider>
            ) : (
              <p className="bkd-empty">
                Opening this tab sent your app <code>app_home_opened</code>. Answer it with{" "}
                <code>views.publish</code> and the Home tab shows up here.
              </p>
            )}
          </div>
        ) : (
          <>
            <Messages
              messages={snapshot.messages.filter((m) => m.channel === channelId)}
              workspace={snapshot.workspace}
              providerProps={providerProps}
            />
            <Composer
              post={post}
              channel={channelId}
              placeholder={
                place.kind === "channel"
                  ? `Message #${workspace.channels.find((c) => c.id === channelId)?.name}, or type a /command`
                  : `Message ${workspace.app.name}, or type a /command`
              }
            />
          </>
        )}
      </main>

      <Activity log={snapshot.log} />

      {snapshot.modals.length > 0 && (
        <div
          className="sbk-modal-layer"
          onClickCapture={(event) => {
            lastModalClick.current = (event.target as Element).closest(".sbk-modal__close")
              ? "x"
              : "other";
          }}
        >
          {snapshot.modals.map((view, i) => (
            <div
              key={view.id}
              className="sbk-modal-layer__view"
              hidden={i !== snapshot.modals.length - 1}
            >
              {/* One provider per view, so each keeps its own input state, as in Slack. */}
              <BlockKitProvider {...providerProps} surface="modal">
                <Modal view={view as ModalView} />
              </BlockKitProvider>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The app's latest failure, while it's the latest thing the emulator sent the app: the next
 * delivery that works (the app came up, or was fixed) clears it.
 */
function lastAppProblem(log: LogEntry[]): LogEntry | undefined {
  const last = log.findLast((entry) => entry.direction === "to-app");
  return last?.problem ? last : undefined;
}

/** Whether a failed relay answer is the app's failure, which the emulator sends as `{ error }`. */
function isAppFailure(raw: unknown): boolean {
  return typeof raw === "object" && raw !== null && "error" in raw;
}

function Messages({
  messages,
  workspace,
  providerProps,
}: {
  messages: StoredMessage[];
  workspace: Snapshot["workspace"];
  providerProps: Omit<BlockKitProviderProps, "children">;
}) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  }, [messages.length]);
  const roots = messages.filter((m) => !m.thread_ts || m.thread_ts === m.ts);
  const replies = (ts: string) => messages.filter((m) => m.thread_ts === ts && m.ts !== ts);

  const render = (m: StoredMessage) => (
    <BlockKitProvider key={m.ts} {...providerProps}>
      <Message
        message={m}
        channelId={m.channel}
        isEphemeral={m.ephemeral}
        app={{ name: m.user === workspace.user.id ? workspace.user.realName : workspace.app.name }}
      />
    </BlockKitProvider>
  );

  return (
    <div className="bkd-messages">
      {roots.length === 0 && (
        <p className="bkd-empty">
          Nothing here yet. Post from your app with <code>chat.postMessage</code>, or type a message
          or a slash command below.
        </p>
      )}
      {roots.map((m) => (
        <div key={m.ts}>
          {render(m)}
          {replies(m.ts).length > 0 && (
            <div className="bkd-thread">{replies(m.ts).map(render)}</div>
          )}
        </div>
      ))}
      {/* Replies to a message that's gone still show, at the end. */}
      {messages
        .filter(
          (m) => m.thread_ts && m.thread_ts !== m.ts && !roots.some((r) => r.ts === m.thread_ts),
        )
        .map(render)}
      <div ref={end} />
    </div>
  );
}

function Composer({
  post,
  channel,
  placeholder,
}: {
  post: Post;
  channel: string;
  placeholder: string;
}) {
  const [text, setText] = useState("");
  const send = (event?: FormEvent) => {
    event?.preventDefault();
    if (!text.trim()) return;
    const body: ComposeRequest = { channel, text };
    post(ROUTES.compose, body);
    setText("");
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !isComposing(event)) send(event);
  };
  return (
    <form className="bkd-composer" onSubmit={send}>
      <textarea
        aria-label="Message"
        rows={2}
        value={text}
        placeholder={placeholder}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
      />
      <button type="submit" disabled={!text.trim()}>
        Send
      </button>
    </form>
  );
}

function Activity({ log }: { log: LogEntry[] }) {
  return (
    <aside className="bkd-activity" aria-label="Activity">
      <h2>Activity</h2>
      {log.length === 0 && <p className="bkd-empty">Requests to and from your app show up here.</p>}
      <ol>
        {log.toReversed().map((entry) => (
          <li key={entry.id} data-ok={entry.ok}>
            <details>
              <summary>
                <span className="bkd-dir">{entry.direction === "to-app" ? "→ app" : "← app"}</span>
                <span className="bkd-name">{entry.name}</span>
                <span className="bkd-summary">{entry.summary}</span>
              </summary>
              {entry.request !== undefined && (
                <>
                  <h3>Request</h3>
                  <pre>{JSON.stringify(entry.request, null, 2)}</pre>
                </>
              )}
              {entry.response !== undefined && (
                <>
                  <h3>Response</h3>
                  <pre>{JSON.stringify(entry.response, null, 2)}</pre>
                </>
              )}
            </details>
          </li>
        ))}
      </ol>
    </aside>
  );
}
