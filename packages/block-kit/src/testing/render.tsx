import {
  type ActionContext,
  type ActionResult,
  type BlockAction,
  type BlockActionsPayload,
  BlockKitProvider,
  type BlockKitProviderProps,
  type BlockSuggestionPayload,
  HomeTab,
  type HomeTabView,
  type MessageApi,
  Message,
  Modal,
  type ModalView,
  type OptionsResponse,
  type PayloadContext,
  type StateValues,
  type SubmitResult,
  type ViewLike,
  type ViewsApi,
  type buildViewClosedPayload,
  buildViewSubmissionPayload,
  useLiveView,
} from "@nkootstra/block-kit";
import type { AnyBlock } from "@slack/types";
import { useLayoutEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { click, settle, settleNow, textOf } from "./dom";
import {
  clickElement,
  type DriverContext,
  deselectOptions,
  pickDate,
  pickTime,
  selectOptions,
  typeText,
} from "./drivers";
import {
  blockNode,
  describeTarget,
  expand,
  find,
  type Hit,
  isCollapsed,
  nodeOf,
  type Target,
} from "./locate";

/** Slack's `view_submission` payload, as `submit()` returns it. */
export type ViewSubmissionPayload = ReturnType<typeof buildViewSubmissionPayload>;
/** Slack's `view_closed` payload, as `close()` returns it. */
export type ViewClosedPayload = ReturnType<typeof buildViewClosedPayload>;
/** Any payload Slack would send the app for an interaction. */
export type InteractionPayload =
  | BlockActionsPayload
  | ViewSubmissionPayload
  | ViewClosedPayload
  | BlockSuggestionPayload;

/** What the app's handlers answer with, and what the surface is rendered with. */
export interface RenderOptions extends Pick<
  BlockKitProviderProps,
  | "onAction"
  | "onPayload"
  | "onSubmit"
  | "onClose"
  | "onOptions"
  | "resolvers"
  | "identity"
  | "emoji"
  | "timeZone"
> {
  /** Where to mount. Defaults to a new `<div>` appended to `document.body`. */
  container?: HTMLElement;
}

export interface RenderBlocksOptions extends RenderOptions {
  /** The message's channel, sent as `container.channel_id`. Defaults to `C0000000000`. */
  channelId?: string;
  /** The message's `ts`, sent as `container.message_ts`. Defaults to `1700000000.000100`. */
  ts?: string;
  /** Renders the message as ephemeral (`container.is_ephemeral`). */
  isEphemeral?: boolean;
}

/** Options for an interaction with an element that may ask for confirmation. */
export interface InteractOptions {
  /**
   * Whether to accept the confirmation dialog (`confirm`) the element opens. Defaults to true;
   * false presses its deny button instead, so no action is sent.
   */
  confirm?: boolean;
}

export interface SelectOptions extends InteractOptions {
  /** For an external select: what to type to make the app list the option. Defaults to the value. */
  query?: string;
}

export interface TypeOptions {
  /** Presses Enter after typing, which sends the action when the input dispatches on Enter. */
  enter?: boolean;
}

/** A rendered surface to interact with, as {@link renderBlocks} and {@link renderView} return it. */
export interface BlockKitTester {
  /** The node the surface is mounted in. */
  readonly container: HTMLElement;
  /** Every payload sent so far, oldest first. */
  readonly payloads: readonly InteractionPayload[];
  /** The last payload sent. */
  readonly lastPayload: InteractionPayload | undefined;
  /** Every action sent so far, as `block_actions.actions[0]`, oldest first. */
  readonly actions: readonly BlockAction[];
  /** The last action sent. */
  readonly lastAction: BlockAction | undefined;
  /** The surface's `state.values`, as the next payload would carry them. */
  readonly state: StateValues;
  /**
   * The view on top: a modal opened, pushed or updated by the handlers (`views.*`,
   * `response_action`), else the rendered view. Undefined for a message.
   */
  readonly view: ViewLike | undefined;
  /** The blocks on the surface on top, as the handlers last left them. */
  readonly blocks: readonly AnyBlock[];
  /** The input errors the surface on top shows, by `block_id`. */
  readonly errors: Record<string, string>;

  /** Presses a button (`button`, `workflow_button`, `icon_button`). Resolves with the payloads it sent. */
  click(target: Target, options?: InteractOptions): Promise<InteractionPayload[]>;
  /**
   * Picks options by `value` (or by their text, as in the payload or as it's drawn, or a user or
   * channel ID for those selects): in a
   * select, multi-select, overflow menu, radio buttons or checkboxes. A multi-select or checkboxes
   * adds them to what's selected. Feedback buttons take `"positive"` or `"negative"`.
   */
  select(
    target: Target,
    values: string | string[],
    options?: SelectOptions,
  ): Promise<InteractionPayload[]>;
  /** Removes options from a multi-select or unchecks checkboxes, by `value` or text. */
  deselect(
    target: Target,
    values: string | string[],
    options?: InteractOptions,
  ): Promise<InteractionPayload[]>;
  /**
   * Replaces a text, email, URL or number input's value with `text`. An input that dispatches on
   * each character sends its action once typing pauses; pass `{ enter: true }` for one that
   * dispatches on Enter.
   */
  type(target: Target, text: string, options?: TypeOptions): Promise<InteractionPayload[]>;
  /** Picks a date (`YYYY-MM-DD`) in a datepicker or datetimepicker. */
  pickDate(target: Target, date: string, options?: InteractOptions): Promise<InteractionPayload[]>;
  /** Picks a time (`HH:mm`) in a timepicker or datetimepicker. */
  pickTime(target: Target, time: string, options?: InteractOptions): Promise<InteractionPayload[]>;
  /**
   * Opens a table of more than ten rows, of which a message and the Home tab show ten, and resolves
   * with the dialog that has every row. `target` is the `table` or `markdown` block it's in; without
   * one it's the only such table on the surface. Closes a table that's still open first.
   */
  openTable(target?: Target): Promise<HTMLElement>;
  /**
   * Presses the modal's Submit button and resolves with the `view_submission` payload. Rejects
   * with a {@link SubmitBlockedError} when Slack's own checks (a required input left empty, a
   * value out of bounds) stop it from being sent, or an earlier submission is still pending.
   */
  submit(): Promise<ViewSubmissionPayload>;
  /**
   * Presses the modal's close (X) button, which closes every modal in a stack. Resolves with the
   * `view_closed` payload, if one is sent.
   */
  close(): Promise<ViewClosedPayload | undefined>;
  /**
   * Presses the button in the modal's footer that closes it (its `close` text, such as "Cancel", or "Close"):
   * a modal pushed on another goes back to that one. Resolves with the `view_closed` payload, if one
   * is sent (a stacked modal sends it only with `notify_on_close`).
   */
  back(): Promise<ViewClosedPayload | undefined>;

  /** The rendered node of a block or element, or null when it isn't rendered or is in a collapsed container. */
  findElement(target: Target): HTMLElement | null;
  /** {@link findElement}, throwing when it isn't rendered. */
  getElement(target: Target): HTMLElement;
  /** The text a user reads on the surface, or on one block or element, with whitespace collapsed. */
  getText(target?: Target): string;

  /**
   * Renders new blocks or a new view in place, as a new payload from the app would. Blocks given
   * for a rendered view replace its blocks and keep the rest of it.
   */
  rerender(content: AnyBlock[] | ViewLike): void;
  /** Unmounts the surface and removes the container it created. */
  unmount(): void;
}

/**
 * Thrown by `submit()` when Slack's own checks keep the modal from being submitted, with their
 * `errors`, or without any when `onSubmit` still has to answer an earlier submission of it.
 */
export class SubmitBlockedError extends Error {
  constructor(readonly errors: Record<string, string>) {
    super(
      `The modal wasn't submitted: ${
        Object.entries(errors)
          .map(([block, error]) => `${block}: ${error}`)
          .join("; ") || "an earlier submission is still pending."
      }`,
    );
    this.name = "SubmitBlockedError";
  }
}

const mounted = new Set<BlockKitTester>();

/** Unmounts every surface rendered by this entry. Runs after each test where `afterEach` is global. */
export function cleanup(): void {
  // Unmounting removes the tester from the set, which iteration allows.
  for (const tester of mounted) tester.unmount();
}

// Importing this entry registers `cleanup` with the runner's global `afterEach`, if it has one,
// unless BLOCK_KIT_TESTING_NO_AUTO_CLEANUP is set; then the tests call `cleanup()` themselves.
const hooks = globalThis as {
  afterEach?: (fn: () => void) => void;
  process?: { env?: Record<string, string | undefined> };
};
if (
  typeof hooks.afterEach === "function" &&
  !hooks.process?.env?.BLOCK_KIT_TESTING_NO_AUTO_CLEANUP
) {
  hooks.afterEach(cleanup);
}

/** The surface's content as the handlers last left it, so targets resolve against what's shown. */
interface Model {
  kind: "message" | "view";
  blocks: AnyBlock[];
  view?: ViewLike;
  /** Modals opened through `views`, bottom first; an id is learnt from the first payload it sends. */
  stack: Array<ViewLike & { id?: string }>;
}

/** Slack's limit on modals in a stack (`MAX_STACK` in context.tsx; a test keeps them equal). */
export const MAX_STACK = 3;

/**
 * Renders a message's blocks, ready to interact with. Actions arrive as Slack's `block_actions`
 * payload with a `message` container.
 *
 * ```ts
 * const ui = renderBlocks(blocks);
 * await ui.click("approve");
 * expect(ui.lastAction).toMatchObject({ action_id: "approve", value: "yes" });
 * ```
 */
export function renderBlocks(
  blocks: AnyBlock[],
  options: RenderBlocksOptions = {},
): BlockKitTester {
  return mount({ kind: "message", blocks, stack: [] }, options);
}

/**
 * Renders a modal or Home tab view, ready to interact with. Its actions arrive as `block_actions`
 * with a `view` container, and `submit()` sends `view_submission` with `state.values`.
 *
 * ```ts
 * const ui = renderView(modal);
 * await ui.type("title", "Printer on fire");
 * const payload = await ui.submit();
 * expect(payload.view.state.values.title_block?.title?.value).toBe("Printer on fire");
 * ```
 */
export function renderView(view: ViewLike, options: RenderOptions = {}): BlockKitTester {
  return mount({ kind: "view", blocks: view.blocks, view, stack: [] }, options);
}

/** One value or several, as a list. */
function listOf(value: string | string[]): string[] {
  return Array.isArray(value) ? value : [value];
}

/** What `run` returns, as a promise that also rejects when `run` throws before returning. */
function settled<T>(run: () => T | PromiseLike<T>): Promise<T> {
  return new Promise<T>((resolve) => resolve(run()));
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return typeof (value as PromiseLike<unknown> | undefined)?.then === "function";
}

/**
 * `view` with the `block_id`s the provider generates, as an app's payloads carry them. The model and
 * the provider then hold the same ones: the random ones can't be worked out twice.
 */
function numbered<V extends ViewLike>(view: V): V {
  const { blocks } = buildViewSubmissionPayload({ view, state: {} }).view;
  const ids = blocks as { block_id?: string }[];
  return {
    ...view,
    blocks: view.blocks.map((block, i) => ({ ...block, block_id: ids[i]?.block_id })) as AnyBlock[],
  };
}

/** The rendered modal or Home tab. `onLive` gets the view as shown, with every `block_id`. */
function LiveView({
  view,
  onLive,
}: {
  view: ViewLike;
  onLive: (live: ViewLike, update: (view: ViewLike) => void) => void;
}) {
  // Not enabled: the surface below is the one `views.update` reaches, and the tester passes it on.
  const { view: live, update } = useLiveView(view, false);
  useLayoutEffect(() => onLive(live, update));
  return live.type === "home" ? (
    <HomeTab view={live as HomeTabView} />
  ) : (
    <Modal view={live as ModalView} />
  );
}

function mount(model: Model, options: RenderBlocksOptions): BlockKitTester {
  if (typeof document === "undefined") {
    throw new Error(
      "@nkootstra/block-kit/testing renders into a DOM: run the test in jsdom or happy-dom.",
    );
  }
  const owned = !options.container;
  const container = options.container ?? document.body.appendChild(document.createElement("div"));
  // No second of rest after a press here, so a click right after another counts: elements/Button.tsx
  // reads this.
  container.dataset.sbkPressRest = "off";
  const payloads: InteractionPayload[] = [];
  const actions: BlockAction[] = [];
  const suggestions = new Map<string, OptionsResponse>();
  /**
   * `state.values` as each surface last reported it: the rendered one, and each modal in the stack.
   * A modal opened through `views` renders in a provider of its own, which reports to the same
   * `onStateChange`; it only changes while on top, so a report belongs to the top of the stack.
   */
  let baseState: StateValues = {};
  let stackStates: StateValues[] = [];
  /** Handler promises still running, which an interaction waits for. */
  const pending = new Set<PromiseLike<unknown>>();
  /** The blocks of each view whose submission the app still has to answer. */
  const answering = new Set<AnyBlock[]>();
  /** What a handler threw during the current interaction, rethrown when it ends. */
  const failures: unknown[] = [];

  const track = <T,>(result: T): T => {
    if (isThenable(result)) {
      const done: Promise<void> = Promise.resolve(result).then(
        () => {
          pending.delete(done);
        },
        (error: unknown) => {
          pending.delete(done);
          failures.push(error);
        },
      );
      pending.add(done);
    }
    return result;
  };
  const guard = <T,>(run: () => T): T | undefined => {
    try {
      return track(run());
    } catch (error) {
      failures.push(error);
      return undefined;
    }
  };

  const top = () => model.stack[model.stack.length - 1];
  /** A modal on top of the stack, starting with no state until it reports its own. */
  const pushed = (view: ViewLike & { id?: string }) => {
    model.stack.push(view);
    stackStates[model.stack.length - 1] = {};
  };

  // The handlers get these in place of the provider's, so what they change is followed here.
  const followViews = (views: ViewsApi): ViewsApi => ({
    open: (given) => {
      const view = numbered(given);
      const id = views.open(view);
      model.stack = [{ ...view, id }];
      stackStates = [{}];
      return id;
    },
    push: (given) => {
      const view = numbered(given);
      const id = views.push(view);
      if (id) pushed({ ...view, id });
      return id;
    },
    update: (given, target) => {
      const view = numbered(given);
      views.update(view, target);
      followUpdate(view, target);
    },
    close: () => {
      views.close();
      model.stack.pop();
    },
    clear: () => {
      views.clear();
      model.stack = [];
    },
    publish: (given) => {
      const view = numbered(given);
      views.publish(view);
      if (model.view?.type === "home") updateBase({ ...view, type: "home" });
    },
  });
  const followMessage = (message: MessageApi | undefined): MessageApi | undefined =>
    message && {
      update: (update) => {
        message.update(update);
        model.blocks = update.blocks ?? [];
      },
      delete: () => {
        message.delete();
        model.blocks = [];
      },
    };
  /** Changes the view {@link LiveView} shows. */
  let updateLive: ((view: ViewLike) => void) | undefined;
  const setBase = (view: ViewLike) => {
    model.view = { ...view, type: model.view?.type ?? view.type };
    model.blocks = view.blocks;
  };
  /** `views.update` or `views.publish` on the rendered view, which numbers its own copy alike. */
  const updateBase = (view: ViewLike) => {
    setBase(view);
    updateLive?.(view);
  };
  const followLive = (live: ViewLike, update: (view: ViewLike) => void) => {
    updateLive = update;
    model.blocks = live.blocks;
    if (model.view) model.view = { ...model.view, blocks: live.blocks };
  };
  const followUpdate = (view: ViewLike, target?: { viewId?: string; externalId?: string }) => {
    const index = target?.viewId
      ? model.stack.findIndex((v) => v.id === target.viewId)
      : target?.externalId
        ? model.stack.findIndex((v) => v.external_id === target.externalId)
        : model.stack.length - 1;
    const current = model.stack[index];
    if (current) model.stack[index] = { ...view, id: current.id };
    else if (model.view) updateBase(view);
  };
  /** Applies a submission's answer the way the provider does, for the modal that was on top. */
  const followSubmit = (stacked: boolean, result: SubmitResult) => {
    if (!result) {
      if (stacked) model.stack.pop();
    } else if (result.response_action === "update") {
      if (stacked) model.stack[model.stack.length - 1] = { ...result.view, id: top()?.id };
      else updateBase(result.view);
    } else if (result.response_action === "push") {
      if (model.stack.length < MAX_STACK) pushed({ ...result.view });
    } else if (result.response_action === "clear") {
      model.stack = [];
    }
  };
  /** A modal pushed by a `response_action` gets its id from the first payload it sends. */
  const learnId = (payload: { view?: { id?: string } }) => {
    const view = top();
    if (view && !view.id && payload.view?.id) view.id = payload.view.id;
  };

  const user = options;
  const onAction = (action: BlockAction, context: ActionContext): ActionResult => {
    actions.push(action);
    return guard(() =>
      user.onAction?.(action, {
        ...context,
        views: followViews(context.views),
        message: followMessage(context.message),
      }),
    );
  };
  const onPayload = (payload: BlockActionsPayload, context: PayloadContext): ActionResult => {
    payloads.push(payload);
    if ("view" in payload) learnId(payload);
    return guard(() =>
      user.onPayload?.(payload, {
        views: followViews(context.views),
        message: followMessage(context.message),
      }),
    );
  };
  const onSubmit = async (
    payload: ViewSubmissionPayload,
    context: { views: ViewsApi },
  ): Promise<SubmitResult> => {
    payloads.push(payload);
    learnId(payload);
    const stacked = model.stack.length > 0;
    const submitted = shownBlocks();
    answering.add(submitted);
    // Tracked, so `submit()` waits for the app's answer before it looks at the modal, and a handler
    // that throws, at once or later, fails it.
    const answer = settled(() => user.onSubmit?.(payload, { views: followViews(context.views) }));
    track(answer);
    const answered = await answer.finally(() => answering.delete(submitted));
    const result =
      answered && "view" in answered ? { ...answered, view: numbered(answered.view) } : answered;
    followSubmit(stacked, result);
    return result;
  };
  const onClose = (payload: ViewClosedPayload) => {
    payloads.push(payload);
    guard(() => user.onClose?.(payload));
  };
  const onOptions = user.onOptions
    ? async (payload: BlockSuggestionPayload) => {
        payloads.push(payload);
        const answer = settled(() => user.onOptions!(payload));
        track(answer);
        const response = await answer;
        suggestions.set(`${payload.block_id}\u0000${payload.action_id}`, response);
        return response;
      }
    : undefined;
  const onStateChange = (next: StateValues) => {
    if (model.stack.length > 0) stackStates[model.stack.length - 1] = next;
    else baseState = next;
  };

  const ts = options.ts ?? "1700000000.000100";
  const channelId = options.channelId ?? "C0000000000";
  const element = (content: Model) => (
    <BlockKitProvider
      onAction={onAction}
      onPayload={onPayload}
      onSubmit={onSubmit}
      onClose={onClose}
      onOptions={onOptions}
      onStateChange={onStateChange}
      resolvers={options.resolvers}
      identity={options.identity}
      emoji={options.emoji}
      timeZone={options.timeZone ?? "UTC"}
    >
      {content.kind === "message" ? (
        <Message
          blocks={content.blocks}
          ts={ts}
          channelId={channelId}
          isEphemeral={options.isEphemeral}
        />
      ) : (
        <LiveView view={content.view as ViewLike} onLive={followLive} />
      )}
    </BlockKitProvider>
  );

  let root: Root | undefined = createRoot(container);
  const render = (content: Model) => settleNow(() => root?.render(element(content)));

  /** The surface on top: the open modal, else the rendered message or view. */
  const surface = (): HTMLElement => {
    if (!root) throw new Error("The surface was unmounted.");
    const layers = container.querySelectorAll<HTMLElement>(".sbk-modal-layer__view");
    const layer = layers[layers.length - 1];
    if (layer) {
      if (layers.length !== model.stack.length) {
        throw new Error(
          `${layers.length} modals are open, but the handlers were seen opening ${model.stack.length}.`,
        );
      }
      return layer.querySelector<HTMLElement>(".sbk-root") ?? layer;
    }
    const base = [...container.querySelectorAll<HTMLElement>(".sbk-root")].find(
      (node) => !node.closest(".sbk-modal-layer"),
    );
    if (!base) throw new Error("Nothing is rendered: the message may have been deleted.");
    return base;
  };
  const shownBlocks = () => top()?.blocks ?? model.blocks;

  /** Waits for every handler the interaction started, then rethrows what one threw. */
  const flush = () => {
    flushing ??= (async () => {
      while (pending.size > 0) await settle(() => Promise.all(pending));
    })().finally(() => {
      flushing = undefined;
    });
    return flushing;
  };
  // Shared by interactions that run at once: React can't have two `act` calls that overlap, and
  // draws nothing more after them.
  let flushing: Promise<void> | undefined;
  let pressing: Promise<void> | undefined;
  /** Presses Submit, in the `act` of a press that is still under way if there is one. */
  const pressSubmit = (button: HTMLElement) => {
    if (pressing) button.click();
    else {
      pressing = click(button).finally(() => {
        pressing = undefined;
      });
    }
    return pressing;
  };
  const interact = async (
    target: Target,
    drive: (ctx: DriverContext) => Promise<void>,
    confirm = true,
  ): Promise<InteractionPayload[]> => {
    const before = payloads.length;
    failures.length = 0;
    const shown = surface();
    const hit = find(shownBlocks(), target, shown);
    if (!hit.element) throw new Error(`${describeTarget(target)} names a block, not an element.`);
    if (hit.element.disabled === true) {
      throw new Error(
        `The ${String(hit.element.type)} "${String(hit.element.action_id)}" is disabled, so nobody can use it.`,
      );
    }
    const node = await expand(shown, hit);
    let error: unknown;
    try {
      await drive({
        hit,
        node,
        resolvers: options.resolvers ?? {},
        remote: onOptions !== undefined,
        suggestions: () =>
          suggestions.get(
            `${hit.path[hit.path.length - 1]}\u0000${String(hit.element?.action_id)}`,
          ),
        confirm,
        flush,
      });
    } catch (caught) {
      error = caught;
    }
    await flush();
    // A handler's error comes first: it's why the element didn't get what the driver expected.
    if (failures.length > 0) throw failures[0];
    if (error !== undefined) throw error;
    return payloads.slice(before);
  };

  const locate = (target: Target): { hit: Hit; node?: HTMLElement } => {
    const shown = surface();
    const hit = find(shownBlocks(), target, shown);
    return { hit, node: nodeOf(shown, hit) };
  };

  const modalButton = (selector: string, name: string): HTMLElement => {
    const node = surface();
    if (!node.matches(".sbk-modal")) throw new Error(`Pressing ${name} needs a modal on top.`);
    const button = node.querySelector<HTMLElement>(selector);
    if (!button) throw new Error(`The modal on top has no ${name} button.`);
    return button;
  };

  const readErrors = (): Record<string, string> => {
    const node = surface();
    return Object.fromEntries(
      [...node.querySelectorAll<HTMLElement>(".sbk-input__error")]
        .filter((error) => !isCollapsed(error))
        .map((error) => [
          error.closest("[data-block-id]")?.getAttribute("data-block-id") ?? "",
          textOf(error),
        ]),
    );
  };

  const tester: BlockKitTester = {
    container,
    get payloads() {
      return payloads;
    },
    get lastPayload() {
      return payloads[payloads.length - 1];
    },
    get actions() {
      return actions;
    },
    get lastAction() {
      return actions[actions.length - 1];
    },
    get state() {
      return model.stack.length > 0 ? (stackStates[model.stack.length - 1] ?? {}) : baseState;
    },
    get view() {
      return top() ?? model.view;
    },
    get blocks() {
      return shownBlocks();
    },
    get errors() {
      return readErrors();
    },
    click: (target, opts) => interact(target, clickElement, opts?.confirm),
    select: (target, value, opts) =>
      interact(target, (ctx) => selectOptions(ctx, listOf(value), opts), opts?.confirm),
    deselect: (target, value, opts) =>
      interact(target, (ctx) => deselectOptions(ctx, listOf(value)), opts?.confirm),
    type: (target, text, opts) => interact(target, (ctx) => typeText(ctx, text, opts)),
    pickDate: (target, date, opts) => interact(target, (ctx) => pickDate(ctx, date), opts?.confirm),
    pickTime: (target, time, opts) => interact(target, (ctx) => pickTime(ctx, time), opts?.confirm),
    openTable: async (target) => {
      const shown = surface();
      const where =
        target === undefined ? shown : await expand(shown, find(shownBlocks(), target, shown));
      const buttons = [...where.querySelectorAll<HTMLElement>(".sbk-table__open")].filter(
        (button) => !isCollapsed(button),
      );
      if (buttons.length !== 1) {
        const place = target === undefined ? "on this surface" : `in ${describeTarget(target)}`;
        throw new Error(
          buttons.length === 0
            ? `No table of more than ten rows ${place}: one of ten or fewer, or in a modal, shows every row.${
                target === undefined
                  ? " Name one in a collapsed container by its block_id to open that too."
                  : ""
              }`
            : `${buttons.length} tables of more than ten rows ${place}. Name one by its block_id, or press its "Open full table" button.`,
        );
      }
      const open = document.querySelector<HTMLElement>(".sbk-chart-table__close");
      if (open) await click(open);
      await click(buttons[0]!);
      return document.querySelector<HTMLElement>(".sbk-chart-table")!;
    },
    submit: async () => {
      const before = payloads.length;
      failures.length = 0;
      const held = answering.has(shownBlocks());
      await pressSubmit(modalButton(".sbk-modal__footer .sbk-modal__button--primary", "Submit"));
      await flush();
      if (failures.length > 0) throw failures[0];
      const sent = payloads
        .slice(before)
        .find((p): p is ViewSubmissionPayload => p.type === "view_submission");
      if (!sent) throw new SubmitBlockedError(held ? {} : readErrors());
      return sent;
    },
    close: async () => {
      const before = payloads.length;
      failures.length = 0;
      const stacked = model.stack.length > 0;
      await click(modalButton(".sbk-modal__close", "close (X)"));
      // The X closes the whole stack of modals opened through `views`.
      if (stacked) model.stack = [];
      await flush();
      if (failures.length > 0) throw failures[0];
      return payloads.slice(before).find((p): p is ViewClosedPayload => p.type === "view_closed");
    },
    back: async () => {
      const before = payloads.length;
      failures.length = 0;
      const stacked = model.stack.length > 0;
      await click(
        modalButton(".sbk-modal__footer .sbk-modal__button--secondary", "the footer's close"),
      );
      // The footer's button takes a stacked modal off, back to the one below it.
      if (stacked) model.stack.pop();
      await flush();
      if (failures.length > 0) throw failures[0];
      return payloads.slice(before).find((p): p is ViewClosedPayload => p.type === "view_closed");
    },
    findElement: (target) => locate(target).node ?? null,
    getElement: (target) => {
      const { hit, node } = locate(target);
      if (node) return node;
      throw new Error(
        `${describeTarget(target)} isn't rendered${blockNode(surface(), hit) ? "" : ": its block isn't"}.`,
      );
    },
    getText: (target) => {
      if (target !== undefined) return textOf(tester.getElement(target));
      const node = surface();
      const list = node.querySelector(".sbk-blocks");
      if (!list) return "";
      return [...list.children].map((block) => textOf(block)).join("\n");
    },
    rerender: (content) => {
      // New blocks for a view keep the rest of it, as a new view with those blocks.
      const view = Array.isArray(content)
        ? model.view && { ...model.view, blocks: content }
        : content;
      if (view) setBase(view);
      else if (Array.isArray(content)) model.blocks = content;
      render(model);
    },
    unmount: () => {
      if (!root) return;
      const current = root;
      root = undefined;
      settleNow(() => current.unmount());
      if (owned) container.remove();
      else delete container.dataset.sbkPressRest;
      mounted.delete(tester);
    },
  };

  mounted.add(tester);
  render(model);
  return tester;
}
