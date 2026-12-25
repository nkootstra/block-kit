import type { AnyBlock } from "@slack/types";
import {
  type ComponentType,
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type BlockSuggestionPayload,
  buildBlockActionsPayload,
  normalizeEchoes,
  buildBlockSuggestionPayload,
  buildViewClosedPayload,
  buildViewSubmissionPayload,
  type Container,
  type OptionsResponse,
  type PayloadIdentity,
  type ViewLike,
  type ViewResponseAction,
} from "./payloads";
import { withBlockIds, withSameBlockIds } from "./blockIds";
import { buttonIdentity } from "./buttonIdentity";
import { type BlockList, isRemoved, payloadIds, type PayloadIds } from "./payloadIds";
import { knownTimeZone } from "./payloadValues";
import { Modal, type ModalView } from "./surfaces/Modal";
import { ModalLayer } from "./surfaces/ModalLayer";
import type { Json } from "./types";
import { useClientLayoutEffect } from "./useClientLayoutEffect";

/**
 * The action object Slack puts in `block_actions.actions[]`. The extra fields depend on the
 * element type (`value`, `selected_option`, `selected_date`, ...), exactly as Slack sends them.
 */
export interface BlockAction {
  type: string;
  action_id: string;
  block_id: string;
  action_ts: string;
  text?: { type: "plain_text"; text: string; emoji?: boolean };
  value?: string;
  url?: string;
  style?: "primary" | "danger";
  [field: string]: unknown;
}

/** One entry of `view.state.values[block_id][action_id]`, e.g. `{ type: "datepicker", selected_date: "2024-01-01" }`. */
export interface ElementState {
  type: string;
  [field: string]: unknown;
}

/** Slack's `state.values`: element values keyed by block_id, then action_id. */
export type StateValues = Record<string, Record<string, ElementState>>;

export type Surface = "message" | "modal" | "home";

/** What a user mention's profile card shows; everything but the name is optional. */
export interface UserProfile {
  /** Display name, shown bold at the top of the card. */
  name: string;
  /** Full name, shown under the display name when it differs. */
  realName?: string;
  title?: string;
  pronouns?: string;
  avatarUrl?: string;
  /** Custom status, e.g. `{ emoji: "palm_tree", text: "On vacation" }`. */
  status?: { emoji?: string; text?: string };
  /** IANA zone used for the card's "local time" row, e.g. `Europe/Amsterdam`. */
  timeZone?: string;
}

/** Resolves ids in mrkdwn and rich text to display names. Return undefined when unknown. */
export interface Resolvers {
  user?: (id: string) => string | undefined;
  /**
   * Profile details for the card that opens when a user mention is clicked. Falls back to the
   * name from `user` when omitted.
   */
  userProfile?: (id: string) => UserProfile | undefined;
  channel?: (id: string) => string | undefined;
  usergroup?: (id: string) => string | undefined;
  /**
   * A `slack_file` image's URL, and its size in bytes for Slack's "(N kB)" caption, e.g. from
   * `files.info`. Slack files aren't public, so without this an image block shows a placeholder.
   * A card's icon and hero image use it too; a container's icon never shows a file, as in Slack.
   */
  slackFile?: (file: { id?: string; url?: string }) => ResolvedSlackFile | undefined;
  /**
   * An `image_url` image block's size in bytes, for Slack's "(N kB)" caption. Slack shows the size
   * of the image it downloaded (not the payload's `image_bytes`); the library doesn't download it,
   * so without this the caption is left out.
   */
  imageSize?: (url: string) => number | undefined;
  /**
   * The people and channels a users, conversations or channels select lists when it opens, the way
   * Slack lists the workspace's members and channels, in the order to show them. The select filters
   * them by what's typed; when none match, Enter picks a typed Slack ID (`U0123456789`). Without it
   * the list stays empty, and Enter picks whatever is typed as an ID.
   */
  directory?: (source: "users" | "conversations" | "channels") => DirectoryEntry[] | undefined;
  /**
   * An app's icon, for the rich text `work_object_mention`s it owns (their `app_id`), e.g. from
   * `bots.info`. Without it a work object shows a placeholder square where Slack shows the icon.
   */
  app?: (id: string) => ResolvedApp | undefined;
}

/** A row in a users, conversations or channels select: a person or a channel. */
export type DirectoryEntry = DirectoryUser | DirectoryChannel;

/** A person in a users or conversations select, laid out like Slack's member rows. */
export interface DirectoryUser {
  type: "user";
  /** The user ID the select sends, e.g. `U0123456789`. */
  id: string;
  /** The display name, shown in bold. */
  name: string;
  /** The full name, shown after the presence icon when it's given. */
  realName?: string;
  /** A 20px avatar image. Without it the avatar is a grey square. */
  avatarUrl?: string;
  /** The signed-in user, marked "(you)". */
  self?: boolean;
  /** A small label after the name, e.g. `"APP"` or `"AGENT"` for an app's bot user. */
  badge?: string;
  /** A bot user, left out of a conversations select whose `filter` sets `exclude_bot_users`. */
  bot?: boolean;
  /**
   * The presence icon after the name, drawn as Slack's: `"active"` a filled dot, `"away"` a gray
   * ring, and `"snoozed"` or `"away_snoozed"` the same with notifications snoozed. `"slackbot"` is
   * Slackbot's heart. The icons are our own drawings, not copies of Slack's.
   */
  presence?: "active" | "away" | "snoozed" | "away_snoozed" | "slackbot";
}

/** A channel in a channels or conversations select. */
export interface DirectoryChannel {
  type: "channel";
  /** The channel ID the select sends, e.g. `C0123456789`. */
  id: string;
  /** The name, without `#`. */
  name: string;
  /** Shows the lock icon instead of `#`. */
  private?: boolean;
}

/** What {@link Resolvers.slackFile} returns for a file it knows. */
export interface ResolvedSlackFile {
  /** A URL the browser can load, e.g. the file's `url_private` behind your own proxy. */
  url: string;
  /** The file's size in bytes. */
  size?: number;
}

/** What {@link Resolvers.app} returns for an app it knows. */
export interface ResolvedApp {
  /** A URL the browser can load for the app's icon, shown at 16px. */
  iconUrl?: string;
}

export interface EmojiOptions {
  /**
   * Builds the image URL for a unified code point sequence such as `1f44d-1f3fd`. Defaults to the
   * Apple set on jsDelivr, and to the Google set for ♀, ♂ and ⚕, which the Apple set lacks.
   */
  imageUrl?: (unified: string) => string;
  /** Workspace custom emoji: name → image URL, or `alias:<name>`. */
  custom?: Record<string, string>;
}

/** A modal opened through {@link ViewsApi}, with the validation errors last returned for it. */
export interface StackedView {
  view: ViewLike & { id: string };
  errors: Record<string, string>;
}

/**
 * Slack's `views.*` calls, for answering an interaction the way an app would: open a modal from a
 * button, push a second one on top, or update one in place (e.g. after a `dispatch_action` input).
 * Opened modals render on top of the provider's children, up to Slack's limit of 3.
 */
export interface ViewsApi {
  /** `views.open`: replaces any open modals with this one. Returns the new view's id. */
  open: (view: ViewLike) => string;
  /** `views.push`: stacks a modal on top of the current one. Returns the new view's id. */
  push: (view: ViewLike) => string;
  /**
   * `views.update`: swaps a modal's content, keeping its id and any input values whose
   * `block_id`/`action_id` are unchanged. Targets `viewId` or `externalId`, else the top modal.
   */
  update: (view: ViewLike, target?: { viewId?: string; externalId?: string }) => void;
  /** Closes the top modal, returning to the one below it. */
  close: () => void;
  /** Closes every open modal. */
  clear: () => void;
  /** `views.publish`: replaces the content of the `<HomeTab>` rendered under this provider. */
  publish: (view: ViewLike) => void;
}

/** New content for a message, as an app would send with `chat.update` or a `response_url`. */
export interface MessageUpdate {
  blocks?: AnyBlock[];
  text?: string;
}

/**
 * Answers an interaction by changing the message it came from, like posting to its `response_url`
 * with `replace_original` / `delete_original`, or calling `chat.update` / `chat.delete`.
 */
export interface MessageApi {
  /** Replaces the message's blocks and fallback text. */
  update: (message: MessageUpdate) => void;
  /** Removes the message. */
  delete: () => void;
}

/** What an interaction happened in: the message/view it came from, and a handle to change the message. */
export interface SurfaceScopeValue {
  container: Container;
  message?: MessageApi;
  /** The surface's own `state.values`. The provider's, of every surface under it, when left out. */
  state?: StateValues;
}

export interface ActionContext {
  /** State of every input on the surface at the time of the action, like `state.values`. */
  state: StateValues;
  /** Opens, pushes or updates modals in response, like an app calling `views.*`. */
  views: ViewsApi;
  /** Set for actions in a `<Message>`: replaces or deletes that message. */
  message?: MessageApi;
}

/** The second argument of `onPayload`. */
export interface PayloadContext {
  views: ViewsApi;
  /** Set for actions in a `<Message>`: replaces or deletes that message. */
  message?: MessageApi;
}

/**
 * What `onAction` and `onPayload` may return. A promise (any thenable) marks the action as waiting
 * on the app: its block shows a spinner, as Slack does, until the promise settles. Anything else is
 * ignored, so handlers written to return nothing, or a value, keep working.
 */
export type ActionResult = void | PromiseLike<unknown> | unknown;

/** What `onSubmit` may return: Slack's `response_action` ack, or nothing to just close the modal. */
export type SubmitResult = ViewResponseAction | undefined | void;

/** What block-kit passes to a `linkComponent`: an anchor's props, ready to spread. */
export interface LinkProps {
  href: string;
  className?: string;
  target?: string;
  rel?: string;
  /** The open card of a citation, which describes its link. */
  "aria-describedby"?: string | undefined;
  children?: ReactNode;
}

/** A resolved mention, as `mentionHref` gets it. */
export interface MentionRef {
  type: "user" | "channel" | "usergroup";
  /** Slack id, e.g. `U0123ABC`, `C0123ABC` or `S0123ABC`. */
  id: string;
}

export interface BlockKitContextValue {
  surface: Surface;
  /** The provider's `theme`. Popovers, tooltips and dialogs render outside its wrapper, so they set it themselves. */
  theme?: "light" | "dark";
  onAction?: (action: BlockAction, context: ActionContext) => ActionResult;
  /** Same actions as `onAction`, wrapped in the full Slack `block_actions` payload (team/user/container/...). */
  onPayload?: (
    payload: ReturnType<typeof buildBlockActionsPayload>,
    context: PayloadContext,
  ) => ActionResult;
  /** Called with a `view_submission` payload when a `<Modal>`'s Submit button is pressed. */
  onSubmit?: (
    payload: ReturnType<typeof buildViewSubmissionPayload>,
    context: { views: ViewsApi },
  ) => SubmitResult | Promise<SubmitResult>;
  /** Called with a `view_closed` payload when a `<Modal>`'s close (X) button is pressed. */
  onClose?: (payload: ReturnType<typeof buildViewClosedPayload>) => void;
  resolvers: Resolvers;
  /** Renders links from the payload; an `<a>` unless the provider's `linkComponent` says otherwise. */
  linkComponent?: ComponentType<LinkProps>;
  /** The app's page for a mention, if it has one. */
  mentionHref?: (mention: MentionRef) => string | undefined;
  emoji: EmojiOptions;
  /** Validation errors keyed by block_id, as returned in `response_action: "errors"`. */
  errors: Record<string, string>;
  /** IANA zone for `<!date>` tokens and date elements. Undefined means the viewer's zone. */
  timeZone?: string;
  state: StateValues;
  /** Records an element's current value. Elements call this on every change. */
  setValue: (blockId: string, actionId: string, value: ElementState | undefined) => void;
  /** Records `value` only when the element has none yet: an input block's empty state in a view. */
  seedValue: (blockId: string, actionId: string, value: ElementState) => void;
  /**
   * Reports an action, passing the current state along. `scope` is the surface it happened in;
   * surfaces bind it for their elements, so elements never pass it themselves. Returns a promise
   * while `onAction` or `onPayload` is still handling the action.
   */
  dispatch: (
    action: Partial<Pick<BlockAction, "action_ts">> & Omit<BlockAction, "action_ts">,
    scope?: SurfaceScopeValue,
  ) => void | Promise<void>;
  /** Identity fields (team/user/trigger_id/...) used to build full Slack payloads. */
  identity: PayloadIdentity;
  /**
   * Registers the message/view a surface is rendering, so `dispatch` can build a full
   * `block_actions` payload for `onPayload`. Surfaces call this via `useContainer`; not meant to
   * be called directly.
   */
  setContainer: (container: Container | undefined) => void;
  views: ViewsApi;
  /**
   * Asks the app for an `external_select`'s options with a `block_suggestion` payload. Resolves
   * to undefined when there's no `onOptions` handler or no known container.
   */
  loadOptions?: (
    actionId: string,
    blockId: string,
    value: string,
    scope?: SurfaceScopeValue,
  ) => Promise<OptionsResponse | undefined>;
  /** Set on a modal opened through `views`: the stack entry it renders. */
  stackedView?: StackedView;
  /** Applies a submit's `response_action` (or closes) for a stacked modal. */
  respond?: (viewId: string, result: SubmitResult) => void;
}

const noop = () => {};

/**
 * One promise for the handlers still working on an action, or undefined when none returned one.
 * It never rejects: a failed handler only ends the wait.
 */
function settled(results: ActionResult[]): Promise<void> | undefined {
  const pending = results.filter(
    (r): r is PromiseLike<unknown> =>
      typeof (r as PromiseLike<unknown> | undefined)?.then === "function",
  );
  if (pending.length === 0) return undefined;
  return Promise.allSettled(pending).then(() => {});
}
const noopId = () => "";
const noopViews: ViewsApi = {
  open: noopId,
  push: noopId,
  update: noop,
  close: noop,
  clear: noop,
  publish: noop,
};

/** Everything in {@link BlockKitContextValue} but `state`, which changes on every input change. */
type BlockKitConfig = Omit<BlockKitContextValue, "state">;

// Two contexts, so a change to one input's value re-renders only what reads `state`. Elements keep
// their own value and read only the config, which stays the same while the user interacts.
const BlockKitContext = createContext<BlockKitConfig>({
  surface: "message",
  resolvers: {},
  emoji: {},
  errors: {},
  setValue: noop,
  seedValue: noop,
  dispatch: noop,
  identity: {},
  setContainer: noop,
  views: noopViews,
});
const StateContext = createContext<StateValues>({});
/** Tells the provider a surface's state, or that the surface is gone. */
const ReportStateContext =
  createContext<(surface: object, state: StateValues | undefined) => void>(noop);

/** `state` with one element's value recorded, or taken out when `value` is undefined. */
function withValue(
  state: StateValues,
  blockId: string,
  actionId: string,
  value: ElementState | undefined,
): StateValues {
  const block = { ...state[blockId] };
  if (value === undefined) delete block[actionId];
  // Kept as Slack reports it in state.values: option and placeholder text with `emoji: true`.
  else block[actionId] = normalizeEchoes(value);
  return { ...state, [blockId]: block };
}

export interface BlockKitProviderProps {
  children: ReactNode;
  surface?: Surface;
  /**
   * Called with every action a user takes (a button press, a selection, ...). Return a promise
   * while the app handles it, e.g. the request to its server: the action's block shows a spinner,
   * as Slack does while it waits for the app, until the promise settles.
   */
  onAction?: (action: BlockAction, context: ActionContext) => ActionResult;
  /**
   * Same actions as `onAction`, wrapped in the full Slack `block_actions` payload (team, user,
   * container, response_url, ...) that an app's request URL would receive. Requires the surface
   * being rendered (`<Message>`, `<Modal>`, `<HomeTab>`) to know its container, which they do
   * automatically. A returned promise shows the spinner, as with `onAction`.
   */
  onPayload?: (
    payload: ReturnType<typeof buildBlockActionsPayload>,
    context: PayloadContext,
  ) => ActionResult;
  /**
   * Called with a `view_submission` payload when a `<Modal>`'s Submit button is pressed. For a
   * modal opened through `views`, return a `response_action` (`errors`, `update`, `push`,
   * `clear`) to react as Slack would, or nothing to close it. If it throws or rejects (the app
   * couldn't be reached), the modal stays open.
   */
  onSubmit?: (
    payload: ReturnType<typeof buildViewSubmissionPayload>,
    context: { views: ViewsApi },
  ) => SubmitResult | Promise<SubmitResult>;
  /** Called with a `view_closed` payload when a `<Modal>`'s close (X) button is pressed. */
  onClose?: (payload: ReturnType<typeof buildViewClosedPayload>) => void;
  /**
   * Answers an `external_select`'s `block_suggestion` request with options, as an app's options
   * load URL would. Without it, external selects accept a typed value on Enter instead.
   */
  onOptions?: (payload: BlockSuggestionPayload) => OptionsResponse | Promise<OptionsResponse>;
  /**
   * Called whenever an input value changes, with the values of every message and view rendered under
   * the provider. A modal opened through `views` calls it with its own values only.
   */
  onStateChange?: (state: StateValues) => void;
  resolvers?: Resolvers;
  /**
   * Renders every link that comes from the payload, e.g. a router's `<Link>` for client-side
   * navigation or a component that rewrites URLs: links in mrkdwn, rich text, markdown and dates,
   * data tables, plan and task card sources, video titles, attachment authors and titles, and
   * mentions linked by `mentionHref`. It gets an anchor's props to spread: `href`, `className`,
   * `children`, and `target`/`rel` for links that open a new tab, as Slack's do.
   */
  linkComponent?: ComponentType<LinkProps>;
  /**
   * Links resolved mentions to the app's own pages: return a URL for a user, channel or user
   * group, or `undefined` to leave it unlinked. Mention links open in the same tab and render
   * through `linkComponent`.
   */
  mentionHref?: (mention: MentionRef) => string | undefined;
  emoji?: EmojiOptions;
  errors?: Record<string, string>;
  timeZone?: string;
  /** Team/user/trigger_id/... stamped onto payloads built for `onPayload`/`onSubmit`/`onClose`. */
  identity?: PayloadIdentity;
  /** Sets `data-theme` on a wrapper div so Slack's dark-mode CSS variables (Message.css) apply. */
  theme?: "light" | "dark";
}

const NO_ERRORS: Record<string, string> = {};

/** Slack allows at most 3 views in a modal stack. */
const MAX_STACK = 3;

function newViewId(): string {
  return `V${Math.random().toString(36).slice(2, 12).toUpperCase().padEnd(10, "0")}`;
}

function newHash(): string {
  return `${Math.floor(Date.now() / 1000)}.${Math.random().toString(36).slice(2, 10)}`;
}

export function BlockKitProvider(props: BlockKitProviderProps) {
  const {
    children,
    surface = "message",
    onAction,
    onPayload,
    onSubmit,
    onClose,
    onOptions,
    onStateChange,
    resolvers,
    linkComponent,
    mentionHref,
    emoji,
    errors,
    timeZone,
    identity,
    theme,
  } = props;
  const [state, setState] = useState<StateValues>({});
  // Actions read the latest state synchronously, even when fired in the same tick as a change.
  const stateRef = useRef(state);
  // The message/view currently rendered, registered by `useContainer`. A ref (not state): it's
  // read only from event handlers, so updating it should never trigger a re-render.
  const containerRef = useRef<Container | undefined>(undefined);

  // A modal opened through `views` renders in a nested provider (so it gets its own state); that
  // provider shares the root's stack instead of starting its own.
  const parent = useContext(StackContext);
  const [stack, setStack] = useState<StackedView[]>([]);
  const stackRef = useRef(stack);
  const commitStack = useCallback((next: StackedView[]) => {
    stackRef.current = next;
    setStack(next);
  }, []);

  // Views rendered outside the stack (`<HomeTab>`, a standalone `<Modal>`), so `views.update`
  // and `views.publish` can reach them.
  const handlesRef = useRef<ViewHandle[]>([]);
  const register = useCallback((handle: ViewHandle) => {
    handlesRef.current = [...handlesRef.current, handle];
    return () => {
      handlesRef.current = handlesRef.current.filter((h) => h !== handle);
    };
  }, []);

  const ownViews = useMemo<ViewsApi>(() => {
    const stamp = (view: ViewLike, below: StackedView | undefined): StackedView["view"] => {
      const id = newViewId();
      return {
        ...view,
        blocks: withBlockIds(view.blocks),
        id,
        hash: newHash(),
        root_view_id: below?.view.root_view_id ?? id,
        previous_view_id: below?.view.id ?? null,
      };
    };
    const findIndex = (target?: { viewId?: string; externalId?: string }) => {
      const views = stackRef.current;
      if (target?.viewId) return views.findIndex((v) => v.view.id === target.viewId);
      if (target?.externalId) {
        return views.findIndex((v) => v.view.external_id === target.externalId);
      }
      return views.length - 1;
    };
    return {
      open: (view) => {
        const next = { view: stamp(view, undefined), errors: {} };
        commitStack([next]);
        return next.view.id;
      },
      push: (view) => {
        const views = stackRef.current;
        if (views.length >= MAX_STACK) {
          console.warn(`views.push: Slack allows at most ${MAX_STACK} views in a stack.`);
          return "";
        }
        const next = { view: stamp(view, views[views.length - 1]), errors: {} };
        commitStack([...views, next]);
        return next.view.id;
      },
      update: (view, target) => {
        const i = findIndex(target);
        const current = stackRef.current[i];
        if (!current) {
          const handles = handlesRef.current;
          const handle = target?.viewId
            ? handles.find((h) => h.current().id === target.viewId)
            : target?.externalId
              ? handles.find((h) => h.current().external_id === target.externalId)
              : handles[handles.length - 1];
          handle?.update(view);
          return;
        }
        const next = [...stackRef.current];
        next[i] = {
          view: {
            ...view,
            blocks: withBlockIds(view.blocks),
            id: current.view.id,
            hash: newHash(),
            root_view_id: current.view.root_view_id,
            previous_view_id: current.view.previous_view_id,
          },
          errors: {},
        };
        commitStack(next);
      },
      close: () => commitStack(stackRef.current.slice(0, -1)),
      clear: () => commitStack([]),
      publish: (view) => {
        const homes = handlesRef.current.filter((h) => h.current().type === "home");
        if (homes.length === 0) console.warn("views.publish: no <HomeTab> is rendered.");
        for (const home of homes) home.update(view);
      },
    };
  }, [commitStack]);

  const views = parent?.views ?? ownViews;

  const ownRespond = useCallback(
    (viewId: string, result: SubmitResult) => {
      const i = stackRef.current.findIndex((v) => v.view.id === viewId);
      if (i < 0) return;
      if (!result) {
        commitStack(stackRef.current.filter((v) => v.view.id !== viewId));
      } else if (result.response_action === "errors") {
        const next = [...stackRef.current];
        next[i] = { ...(next[i] as StackedView), errors: { ...result.errors } };
        commitStack(next);
      } else if (result.response_action === "update") {
        ownViews.update(result.view, { viewId });
      } else if (result.response_action === "push") {
        ownViews.push(result.view);
      } else if (result.response_action === "clear") {
        ownViews.clear();
      }
    },
    [commitStack, ownViews],
  );

  const respond = parent?.respond ?? ownRespond;

  // The state of each surface under this provider, the last one changed last, and under this ref
  // itself what elements outside any surface reported. `state` is all of them in one object.
  const surfacesRef = useRef(new Map<object, StateValues>());
  const onStateChangeRef = useRef(onStateChange);
  onStateChangeRef.current = onStateChange;
  const reportState = useCallback((surface: object, surfaceState: StateValues | undefined) => {
    const surfaces = surfacesRef.current;
    if (surfaces.get(surface) === surfaceState) return;
    surfaces.delete(surface);
    if (surfaceState) surfaces.set(surface, surfaceState);
    const blocks = new Map<string, StateValues[string]>();
    for (const values of surfaces.values()) {
      for (const [blockId, block] of Object.entries(values)) {
        blocks.set(blockId, { ...blocks.get(blockId), ...block });
      }
    }
    // Defines each ID as an own key, also one such as `__proto__`.
    const next: StateValues = Object.fromEntries(blocks);
    stateRef.current = next;
    setState(next);
    // A surface that leaves the page isn't a change the user made.
    if (surfaceState) onStateChangeRef.current?.(next);
  }, []);

  const setValue = useCallback(
    (blockId: string, actionId: string, value: ElementState | undefined) => {
      const own = surfacesRef.current.get(surfacesRef) ?? {};
      reportState(surfacesRef, withValue(own, blockId, actionId, value));
    },
    [reportState],
  );

  const seedValue = useCallback(
    (blockId: string, actionId: string, value: ElementState) => {
      if (stateRef.current[blockId]?.[actionId] === undefined) setValue(blockId, actionId, value);
    },
    [setValue],
  );

  const setContainer = useCallback((container: Container | undefined) => {
    containerRef.current = container;
  }, []);

  const dispatch = useCallback<BlockKitContextValue["dispatch"]>(
    (action, scope) => {
      // onAction and the block_actions payload get the same action, normalized as Slack sends it.
      const full = normalizeEchoes({
        ...action,
        action_ts: action.action_ts ?? actionTs(),
      } as BlockAction);
      const message = scope?.message;
      const results: ActionResult[] = [
        onAction?.(full, { state: scope?.state ?? stateRef.current, views, message }),
      ];
      const container = scope?.container ?? containerRef.current;
      if (onPayload && container) {
        results.push(
          onPayload(
            buildBlockActionsPayload({
              action: full,
              state: scope?.state ?? stateRef.current,
              container,
              identity,
            }),
            { views, message },
          ),
        );
      }
      return settled(results);
    },
    [onAction, onPayload, identity, views],
  );

  // Read through a ref so an inline `onOptions` (a new function every render) doesn't change
  // loadOptions' identity and re-fire the select's options request after every parent render.
  const optionsRef = useRef({ onOptions, identity });
  optionsRef.current = { onOptions, identity };
  const loadOptions = useCallback<NonNullable<BlockKitContextValue["loadOptions"]>>(
    async (actionId, blockId, value, scope) => {
      const { onOptions, identity } = optionsRef.current;
      const container = scope?.container ?? containerRef.current;
      if (!onOptions || !container) return undefined;
      return onOptions(
        buildBlockSuggestionPayload({
          actionId,
          blockId,
          value,
          container,
          state: scope?.state ?? stateRef.current,
          identity,
        }),
      );
    },
    [],
  );

  const stackedView = useContext(StackEntryContext);
  // A modal opened through `views` is inside the wrapper of the provider that opened it.
  const wrapped = useBlockKitConfig().theme === theme && stackedView !== undefined;
  const value = useMemo<BlockKitConfig>(
    () => ({
      surface,
      theme,
      onAction,
      onPayload,
      onSubmit,
      onClose,
      resolvers: resolvers ?? {},
      linkComponent,
      mentionHref,
      emoji: emoji ?? {},
      // A modal opened through `views` shows the errors its app returned itself (surfaces/Modal.tsx).
      errors: (!stackedView && errors) || NO_ERRORS,
      timeZone: knownTimeZone(timeZone),
      setValue,
      seedValue,
      dispatch,
      identity: identity ?? {},
      setContainer,
      views,
      loadOptions: onOptions ? loadOptions : undefined,
      stackedView,
      respond,
    }),
    [
      surface,
      theme,
      onAction,
      onPayload,
      onSubmit,
      onClose,
      resolvers,
      linkComponent,
      mentionHref,
      emoji,
      errors,
      timeZone,
      setValue,
      seedValue,
      dispatch,
      identity,
      setContainer,
      views,
      onOptions,
      loadOptions,
      stackedView,
      respond,
    ],
  );

  const registerView = parent?.register ?? register;
  const stackValue = useMemo(
    () => ({ views, respond, register: registerView }),
    [views, respond, registerView],
  );
  const content = (
    <>
      {children}
      {!parent && stack.length > 0 && (
        <ModalLayer
          stack={stack}
          renderEntry={(entry) => (
            <StackEntryContext.Provider value={entry}>
              <BlockKitProvider {...props} surface="modal">
                <Modal view={entry.view as ModalView} />
              </BlockKitProvider>
            </StackEntryContext.Provider>
          )}
        />
      )}
    </>
  );

  return (
    <BlockKitContext.Provider value={value}>
      <StateContext.Provider value={state}>
        <ReportStateContext.Provider value={reportState}>
          <StackContext.Provider value={stackValue}>
            {theme && !wrapped ? <div data-theme={theme}>{content}</div> : content}
          </StackContext.Provider>
        </ReportStateContext.Provider>
      </StateContext.Provider>
    </BlockKitContext.Provider>
  );
}

/** A view rendered outside the modal stack, as `views.update`/`views.publish` see it. */
interface ViewHandle {
  current: () => ViewLike;
  update: (view: ViewLike) => void;
}

const StackContext = createContext<
  | {
      views: ViewsApi;
      respond: (viewId: string, result: SubmitResult) => void;
      register: (handle: ViewHandle) => () => void;
    }
  | undefined
>(undefined);

const StackEntryContext = createContext<StackedView | undefined>(undefined);

export function useBlockKit(): BlockKitContextValue {
  const config = useContext(BlockKitContext);
  const state = useContext(StateContext);
  return useMemo(() => ({ ...config, state }), [config, state]);
}

/**
 * {@link useBlockKit} without `state`: a component using it doesn't re-render when an input's value
 * changes. The built-in elements use it; they keep their own value and report it with `setValue`.
 */
export function useBlockKitConfig(): BlockKitConfig {
  return useContext(BlockKitContext);
}

/**
 * Registers the message/view a surface (`<Message>`, `<Modal>`, `<HomeTab>`) is rendering, so
 * `dispatch` can build a full `block_actions` payload for the provider's `onPayload`. Call once
 * near the top of a surface component; re-call (it's cheap) whenever the container's identity
 * changes.
 */
export function useContainer(container: Container | undefined): void {
  const { setContainer } = useBlockKitConfig();
  useEffect(() => {
    setContainer(container);
  });
}

/**
 * Gives one surface a state of its own: two messages, or a message and a modal, can use the same
 * `block_id` and `action_id`, and each one's payloads carry only its own values. The provider gets
 * every change too, for `onStateChange` and for components outside the surface.
 */
export function SurfaceState({ children }: { children: ReactNode }) {
  const context = useBlockKitConfig();
  const reportState = useContext(ReportStateContext);
  const [state, setState] = useState<StateValues>({});
  // Read when an action is sent, which can be in the same tick as a change.
  const stateRef = useRef(state);

  useEffect(() => {
    // Strict mode runs this twice, and an <Activity> each time it's shown again.
    if (Object.keys(stateRef.current).length > 0) reportState(stateRef, stateRef.current);
    return () => reportState(stateRef, undefined);
  }, [reportState]);

  const setValue = useCallback<BlockKitContextValue["setValue"]>(
    (blockId, actionId, value) => {
      const next = withValue(stateRef.current, blockId, actionId, value);
      stateRef.current = next;
      setState(next);
      reportState(stateRef, next);
    },
    [reportState],
  );
  const seedValue = useCallback<BlockKitContextValue["seedValue"]>(
    (blockId, actionId, value) => {
      if (stateRef.current[blockId]?.[actionId] === undefined) setValue(blockId, actionId, value);
    },
    [setValue],
  );
  const value = useMemo<BlockKitConfig>(
    () => ({ ...context, setValue, seedValue }),
    [context, setValue, seedValue],
  );
  const store = useMemo<SurfaceStore>(
    () => ({
      get: () => stateRef.current,
      dropRemoved: (before, after) => {
        const kept = Object.entries(stateRef.current).flatMap(([blockId, block]) => {
          const values = Object.entries(block);
          const left = values.filter(
            ([actionId, { type }]) => !isRemoved(before, after, blockId, actionId, type),
          );
          if (left.length === values.length) return [[blockId, block] as const];
          return left.length > 0 ? [[blockId, Object.fromEntries(left)] as const] : [];
        });
        const next: StateValues = Object.fromEntries(kept);
        const same = Object.keys(next).every((id) => next[id] === stateRef.current[id]);
        if (same && kept.length === Object.keys(stateRef.current).length) return;
        stateRef.current = next;
        setState(next);
        reportState(stateRef, next);
      },
    }),
    [reportState],
  );
  return (
    <BlockKitContext.Provider value={value}>
      <SurfaceStoreContext.Provider value={store}>
        <StateContext.Provider value={state}>{children}</StateContext.Provider>
      </SurfaceStoreContext.Provider>
    </BlockKitContext.Provider>
  );
}

interface SurfaceStore {
  get: () => StateValues;
  /** Drops the values of elements that `before` had and `after` doesn't. */
  dropRemoved: (before: PayloadIds, after: PayloadIds) => void;
}

const SurfaceStoreContext = createContext<SurfaceStore | undefined>(undefined);

/**
 * Reads the values of the surface around it as they are now. `useBlockKit().state` has them as they
 * were last drawn, which a press can be ahead of. Empty outside a {@link SurfaceState}.
 */
export function useCurrentState(): () => StateValues {
  const store = useContext(SurfaceStoreContext);
  return () => store?.get() ?? {};
}

/**
 * Drops an element's value from the surface's state once the app's update leaves the element out,
 * as Slack's `state` holds only what is on the surface. Read from the payload, not from what is
 * mounted: a collapsed container's inputs aren't, and still hold what the user entered.
 *
 * Goes before the elements: layout effects run in the order of the page, and a new input reports its
 * empty value in one, only if there is none yet.
 */
function DropRemovedValues({ lists }: { lists: readonly BlockList[] }) {
  const store = useContext(SurfaceStoreContext);
  const seen = useRef<{ lists: readonly BlockList[]; ids: PayloadIds } | undefined>(undefined);
  useClientLayoutEffect(() => {
    const before = seen.current;
    if (
      before?.lists.length === lists.length &&
      before.lists.every((list, i) => list.blocks === lists[i]?.blocks)
    ) {
      return;
    }
    const ids = payloadIds(lists);
    seen.current = { lists, ids };
    if (before) store?.dropRemoved(before.ids, ids);
  });
  return null;
}

export interface SurfaceScopeProps extends Omit<SurfaceScopeValue, "state"> {
  /** Extra validation errors (by block_id) shown on top of the provider's. */
  errors?: Record<string, string>;
  children: ReactNode;
}

/**
 * Binds the elements below it to one surface: their actions and options requests carry this
 * container (and message handle), even when several surfaces share a provider. `<Message>`,
 * `<Modal>` and `<HomeTab>` render one; custom surfaces can too.
 */
export function SurfaceScope(props: SurfaceScopeProps) {
  return (
    <SurfaceState>
      <SurfaceBinding {...props} />
    </SurfaceState>
  );
}

/** {@link SurfaceScope} for a surface that already has its {@link SurfaceState}. */
export function SurfaceBinding({
  container,
  message,
  errors,
  children,
  blocks = container.type === "view" ? [{ blocks: container.view.blocks }] : [],
}: SurfaceScopeProps & {
  /** What the surface shows, for a message: a view's container has its blocks. */
  blocks?: readonly BlockList[];
}) {
  const context = useBlockKitConfig();
  const store = useContext(SurfaceStoreContext);
  const scopeRef = useRef<SurfaceScopeValue>({ container, message });
  scopeRef.current = { container, message };
  // Keeps the old container registration working for code that reads it (e.g. custom elements
  // calling the provider's dispatch directly).
  useContainer(container);
  const { dispatch, loadOptions } = context;
  // A standalone <Modal>/<HomeTab> is that surface even under a provider set up for messages.
  const surface: Surface = container.type === "view" ? container.view.type : "message";
  const scopedDispatch = useCallback<BlockKitContextValue["dispatch"]>(
    (action, scope) => dispatch(action, scope ?? { ...scopeRef.current, state: store?.get() }),
    [dispatch, store],
  );
  const scopedLoadOptions = useMemo<BlockKitContextValue["loadOptions"]>(
    () =>
      loadOptions &&
      ((actionId, blockId, value, scope) =>
        loadOptions(
          actionId,
          blockId,
          value,
          scope ?? { ...scopeRef.current, state: store?.get() },
        )),
    [loadOptions, store],
  );
  const value = useMemo<BlockKitConfig>(
    () => ({
      ...context,
      surface,
      dispatch: scopedDispatch,
      loadOptions: scopedLoadOptions,
      errors:
        errors && Object.keys(errors).length > 0
          ? { ...context.errors, ...errors }
          : context.errors,
    }),
    [context, surface, scopedDispatch, scopedLoadOptions, errors],
  );
  return (
    <BlockKitContext.Provider value={value}>
      <DropRemovedValues lists={blocks} />
      {children}
    </BlockKitContext.Provider>
  );
}

/**
 * Tracks the actions sent from the elements below it: `children` gets `true` while one of them is
 * still being handled (`onAction` or `onPayload` returned a promise that hasn't settled). The
 * actions block and a section's accessory use it to show Slack's spinner while the app works.
 *
 * `elements` are the ones below it. An action of a button that is no longer among them stops counting:
 * another block can take the place of the one it was in.
 */
export function TrackActions({
  elements,
  children,
}: {
  elements: Json[];
  children: (pending: boolean) => ReactNode;
}) {
  const context = useBlockKitConfig();
  /** The actions being handled, each with the identity of the button that sent it. */
  const [pending, setPending] = useState<{ button?: string }[]>([]);
  if (pending.length > 0) {
    const buttons = new Set(elements.filter((e) => e.type === "button").map(buttonIdentity));
    const current = pending.filter(({ button }) => button === undefined || buttons.has(button));
    if (current.length < pending.length) setPending(current);
  }
  // A message.update() or delete() in the handler can unmount the block before its promise settles.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const { dispatch } = context;
  const tracked = useCallback<BlockKitContextValue["dispatch"]>(
    (action, scope) => {
      const result = dispatch(action, scope);
      if (result) {
        const entry = action.type === "button" ? { button: buttonIdentity(action) } : {};
        setPending((entries) => [...entries, entry]);
        void result.then(() => {
          if (mounted.current) setPending((entries) => entries.filter((e) => e !== entry));
        });
      }
      return result;
    },
    [dispatch],
  );
  const value = useMemo<BlockKitConfig>(
    () => ({ ...context, dispatch: tracked }),
    [context, tracked],
  );
  return (
    <BlockKitContext.Provider value={value}>
      {children(pending.length > 0)}
    </BlockKitContext.Provider>
  );
}

/**
 * Stops the elements below it from sending `block_actions`, while their values still reach
 * `state`. An `input` block uses it: Slack only dispatches from an input's element when the block
 * sets `dispatch_action`.
 */
export function SuppressActions({ children }: { children: ReactNode }) {
  const context = useBlockKitConfig();
  const value = useMemo<BlockKitConfig>(() => ({ ...context, dispatch: noop }), [context]);
  return <BlockKitContext.Provider value={value}>{children}</BlockKitContext.Provider>;
}

/**
 * The view a `<HomeTab>` or standalone `<Modal>` should show: its `view` prop, or what the app
 * last sent with `views.update`/`views.publish`. A new `view` prop (by content) wins again.
 */
export function useLiveView<V extends ViewLike>(
  view: V,
  enabled = true,
): { view: V; update: (next: ViewLike) => void } {
  const shared = useContext(StackContext);
  const source = JSON.stringify(view);
  // Every block has its ID here, so what draws, checks and sends the view all read the same one.
  // `given` is the blocks as they came.
  const [held, setHeld] = useState(() => ({
    source,
    given: view.blocks as unknown,
    view: { ...view, blocks: withBlockIds(view.blocks) },
  }));
  // A new view ends an update for good, also when the old view comes back later.
  let current = held;
  if (held.source !== source) {
    const blocks = withSameBlockIds(view.blocks, held.given, held.view.blocks);
    current = { source, given: view.blocks, view: { ...view, blocks } };
    setHeld(current);
  }
  const live = current.view;
  const liveRef = useRef(live);
  liveRef.current = live;

  const update = useCallback(
    (next: ViewLike) => {
      const current = liveRef.current;
      setHeld({
        source,
        given: next.blocks,
        view: {
          ...next,
          blocks: withBlockIds(next.blocks),
          type: current.type,
          id: current.id,
          hash: newHash(),
          root_view_id: current.root_view_id,
          previous_view_id: current.previous_view_id,
        } as V,
      });
    },
    [source],
  );

  useEffect(() => {
    if (!enabled || !shared) return;
    return shared.register({ current: () => liveRef.current, update });
  }, [enabled, shared, update]);

  return { view: live, update };
}

/** Slack's `action_ts` format: seconds with microseconds. */
export function actionTs(now = Date.now()): string {
  return (now / 1000).toFixed(6);
}
