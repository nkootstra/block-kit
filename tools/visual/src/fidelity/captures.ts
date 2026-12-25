/**
 * What the capture kinds beyond plain references show, as inventory evidence (inventory.ts): the
 * real-input references (`@hover-<target>`, `@focus-<target>`, names.ts), the state styles and
 * scroll containers a reference's meta records (snapshot.js), `+full` and `@scrolled-end`,
 * `@submit-errors`, and behaviour recordings (probes.ts). Pure, so it can be tested on small
 * inputs; generate.ts reads the metas and recordings.
 */
import { MULTI_SELECT, objects } from "../coverage";
import { metaJson } from "../meta";
import type { InputState } from "../names";
import { parseInputState, parseReferenceName } from "../names";
import type { Behaviour, Step } from "../probes";
import { KIND_OF_ELEMENT, type Kind, parseTarget } from "../targets";
import type { FactKind, StateId, Theme, Width } from "./axes";
import { BLOCK_KEYS, type Component } from "./components";

type Obj = Record<string, unknown>;

/** What a reference's meta adds, read by generate.ts (`referenceMeta`). */
export interface ReferenceMeta {
  /** Per control address, the pseudo-states its state styles recorded (`:hover`, `:active`). */
  stateStyles?: Record<string, string[]>;
  /** Whether the meta recorded the preview's horizontal scroll containers. */
  scrollers?: boolean;
  /**
   * Whether the meta measured how wide the content is (its scroll containers, or a `+full`
   * capture's widening), and whether anything overflowed (content wider than its box, or `+full`
   * had to widen the preview).
   */
  measured?: boolean;
  overflows?: boolean;
  /** The control addresses snapshot.js gave a data-ref (the controls whose state styles it read). */
  targets?: string[];
  /**
   * Whether the meta recorded its elements' motion (their transitions, animations and cursors),
   * transitions or not: a reference that recorded none for a component shows it has no motion.
   */
  motionFacts?: boolean;
  /** The control that had focus at the snapshot, and whether it was drawn as keyboard focus. */
  focus?: { target?: string; visible: boolean; active?: string };
  /** Whether the capture shows Slack's tooltip (`c-tooltip__tip`), over what it hovered or focused. */
  tooltip?: boolean;
}

export interface Evidence {
  component: string;
  state: StateId;
  theme: Theme | "any";
  width: Width | "any";
  fact: FactKind;
  what: string;
}

/** Reads the parts of a reference's meta the inventory counts. */
export function referenceMeta(html: string): ReferenceMeta {
  const tooltip = html.includes('data-qa="tooltip-tip"');
  const json = metaJson(html);
  if (!json) return tooltip ? { tooltip } : {};
  const meta = JSON.parse(json) as {
    stateStyles?: Record<string, { target: string; states: Record<string, unknown> }>;
    scrollers?: { scrollWidth?: number; clientWidth?: number }[];
    full?: { widenedBy?: number };
    targets?: Record<string, unknown>;
    motion?: Record<string, unknown>;
    focus?: { target?: string; visible: boolean; active?: string };
  };
  const out: ReferenceMeta = {};
  if (meta.stateStyles)
    out.stateStyles = Object.fromEntries(
      Object.values(meta.stateStyles).map((s) => [s.target, Object.keys(s.states)]),
    );
  if (meta.scrollers?.length) out.scrollers = true;
  // snapshot.js records every horizontal scroll container in the same captures that record the
  // controls' addresses (`targets`), so a meta with targets and no scrollers measured none.
  if (meta.scrollers?.length || meta.full || meta.targets) {
    out.measured = true;
    // A `+full` capture records the scrollers after widening the preview, by what they hid.
    out.overflows =
      (meta.full?.widenedBy ?? 0) > 0 ||
      (meta.scrollers ?? []).some((sc) => (sc.scrollWidth ?? 0) > (sc.clientWidth ?? 0) + 1);
  }
  if (meta.focus) out.focus = meta.focus;
  if (meta.targets && Object.keys(meta.targets).length > 0) out.targets = Object.keys(meta.targets);
  if (meta.motion && Object.keys(meta.motion).length > 0) out.motionFacts = true;
  if (tooltip) out.tooltip = true;
  return out;
}

/**
 * The component behind each control address, by kind, in document order, as targets.ts counts
 * controls: one per checkbox or radio option, two for a datetime picker (its date and its time),
 * and a modal's submit and cancel are its frame.
 */
export function controlComponents(payload: unknown): Partial<Record<Kind, string[]>> {
  return Object.fromEntries(
    Object.entries(controlNodes(payload)).map(([kind, list]) => [kind, list.map((c) => c.id)]),
  );
}

/** A counted control: its component, and the payload object that makes it. */
export interface ControlNode {
  id: string;
  node: Obj;
  /** The key the object sits under (`accessory`, `sources`…). */
  key: string | undefined;
}

/** controlComponents, with the payload object behind each address. */
export function controlNodes(payload: unknown): Partial<Record<Kind, ControlNode[]>> {
  const out: Partial<Record<Kind, ControlNode[]>> = {};
  let o: Obj = {};
  let key: string | undefined;
  const push = (kind: Kind, id: string, times = 1) => {
    for (let i = 0; i < times; i++) (out[kind] ??= []).push({ id, node: o, key });
  };
  for ([o, key] of objects(payload)) {
    const type = typeof o.type === "string" ? o.type : "";
    // Links and mentions in rich text, and in mrkdwn and markdown text in the order they appear.
    if (type === "link") push("link", "rich_text.link");
    if (MENTIONS.has(type)) push("mention", `rich_text.${type}`);
    // Slack draws an attachment mention, a citation, a work object and a linked date as links,
    // and a file, canvas, list record, message, work object or workflow as a pill (`entity`).
    if (RICH_LINKS.has(type) || (type === "date" && o.url)) push("link", `rich_text.${type}`);
    if (type === "date" && !o.url) push("date", "rich_text.date");
    if (ENTITIES.has(type) && (type !== "file" || "file_id" in o))
      push("entity", `rich_text.${type}`);
    if (type === "emoji") push("emoji", "rich_text.emoji");
    if (type === "rich_text_preformatted") push("copy", "rich_text.rich_text_preformatted");
    if (
      ((type === "plain_text" && o.emoji !== false) || type === "mrkdwn" || type === "markdown") &&
      typeof o.text === "string"
    )
      // Shortcodes in text, outside `<…>` (a URL's colon); a skin tone belongs to the emoji before.
      push(
        "emoji",
        "text-emoji",
        o.text
          .replace(/<[^>]*>/g, "")
          .replace(/::skin-tone-\d:/g, ":")
          .match(SHORTCODE)?.length ?? 0,
      );
    if ((type === "mrkdwn" || type === "markdown") && typeof o.text === "string") {
      // Each fenced code block has a copy button.
      push("copy", "code-fence", Math.floor((o.text.match(/```/g)?.length ?? 0) / 2));
      for (const [m] of o.text.matchAll(INLINE))
        if (m.startsWith("<!date^"))
          // `<!date^ts^format^link|fallback>`: a link when it carries a URL, a date otherwise.
          push(m.split("|")[0]!.split("^").length > 3 ? "link" : "date", "mrkdwn-date");
        // Any other `<…>` is consumed so the URL inside isn't counted as a bare link.
        else if (
          m.startsWith("<") &&
          !/^<(@|#|!subteam\^|!here|!channel|!everyone|https?:|mailto:)/.test(m)
        )
          continue;
        else if (!m.startsWith("<@") && !m.startsWith("<#") && !m.startsWith("<!"))
          push("link", "rich_text.link");
        else
          push(
            "mention",
            m.startsWith("<@")
              ? "rich_text.user"
              : m.startsWith("<#")
                ? "rich_text.channel"
                : m.startsWith("<!subteam")
                  ? "rich_text.usergroup"
                  : "rich_text.broadcast",
          );
    }
    if (type === "card") push("card", "card");
    if (type === "plan" || type === "task_card") push("pill", type);
    if (type === "url" && key === "sources") push("source", "url_source");
    // A multi-select's chips: one per initial option, user, conversation or channel.
    if (type.startsWith("multi_") && key !== "accessory")
      for (const field of [
        "initial_options",
        "initial_users",
        "initial_conversations",
        "initial_channels",
      ])
        if (Array.isArray(o[field])) push("chip", type, (o[field] as unknown[]).length);
    if (BLOCK_KEYS.has(key) && (type === "image" || type === "data_visualization"))
      push("menu", type);
    const kind = KIND_OF_ELEMENT[type];
    if (!kind) continue;
    const options = Array.isArray(o.options) ? o.options.length : 1;
    push(
      kind,
      type,
      kind === "checkbox" || kind === "radio"
        ? options
        : type === "datetimepicker" || type === "feedback_buttons"
          ? 2
          : 1,
    );
  }
  const view = payload as Obj | null;
  o = view ?? {};
  key = undefined;
  if (view?.type === "modal") {
    if (view.submit) push("submit", "modal-frame");
    if (view.close) push("cancel", "modal-frame");
  }
  return out;
}

/** Blocks Slack draws collapsed, showing their insides only after a click on their pill. */
const COLLAPSED = new Set(["plan", "task_card"]);

/**
 * The pill to click before a control exists: a plan or a task card starts collapsed in Slack (and
 * in ours), and draws its tasks, sources and the links in their text only once its pill is
 * clicked. undefined for a control that's there at rest.
 */
export function revealedBy(payload: unknown, address: string): string | undefined {
  const target = parseTarget(address);
  if (!target) return undefined;
  const nodes = controlNodes(payload);
  const pills = nodes.pill ?? [];
  // A plan's task headers are counted by kind, not by the payload: they're the first plan's.
  if (target.kind === "task") {
    const i = pills.findIndex((p) => p.node.type === "plan");
    return i >= 0 ? `pill-${i + 1}` : undefined;
  }
  if (target.kind === "pill") return undefined;
  const node = nodes[target.kind]?.[target.index - 1]?.node;
  if (!node) return undefined;
  const i = pills.findIndex(
    (p) => COLLAPSED.has(String(p.node.type)) && [...objects(p.node)].some(([o]) => o === node),
  );
  return i >= 0 ? `pill-${i + 1}` : undefined;
}

const MENTIONS = new Set(["user", "channel", "usergroup", "broadcast", "canvas_user_mention"]);
const RICH_LINKS = new Set(["attachment_mention", "citation", "work_object_mention"]);
const ENTITIES = new Set([
  "file",
  "canvas",
  "list_record",
  "message_mention",
  "work_object_mention",
  "workflow_mention",
]);
/** An emoji shortcode: `:name:` with a letter or a sign in it (`:+1:`), so a time's `:30:` isn't one. */
const SHORTCODE = /:[a-z0-9_+-]*[a-z+-][a-z0-9_+-]*:/g;
/**
 * mrkdwn's `<@U…>`, `<#C…>`, `<!subteam^…>`, `<!here>`, `<https://…>` and bare URLs (which Slack links
 * too), markdown's `[a](b)`, in the order they appear.
 */
const INLINE =
  /<@[UW][^>]*>|<#C[^>]*>|<!subteam\^[^>]*>|<!(?:here|channel|everyone)[^>]*>|<(?:https?:|mailto:)[^>]*>|<[^>]*>|\]\((?:https?:|mailto:)[^)]*\)|\bhttps?:\/\/[^\s<>|)]+/g;

/**
 * Kinds that only one component has: an address of the kind is that component wherever the
 * fixture has it (a data table's column headers and pages, a carousel's arrows, a list's options and
 * a menu's items).
 */
const ONLY: Partial<Record<Kind, [string, (root: Obj, nodes: Obj[]) => boolean]>> = {
  column: ["data_table", (_, n) => n.some((o) => o.type === "data_table")],
  page: ["data_table", (_, n) => n.some((o) => o.type === "data_table")],
  arrow: ["carousel", (_, n) => n.some((o) => o.type === "carousel")],
  more: ["show-more", (_, n) => n.some((o) => o.type === "section")],
  action: ["message-actions", (root) => root.type !== "modal" && root.type !== "home"],
  option: ["option", (_, n) => n.some((o) => Array.isArray(o.options))],
  menuitem: ["option", (_, n) => n.some((o) => Array.isArray(o.options))],
  // The close button of a chart's "View as table" modal.
  close: ["chart-table-modal", (_, n) => n.some((o) => o.type === "data_visualization")],
  collapse: ["container", (_, n) => n.some((o) => o.type === "container")],
  task: ["plan", (_, n) => n.some((o) => o.type === "plan")],
  contact: ["contact_card", (_, n) => n.some((o) => o.type === "contact_card")],
  expand: ["image", (_, n) => n.some((o) => o.type === "image" && !!o.title)],
  sender: ["message-header", (root) => root.type !== "modal" && root.type !== "home"],
  time: ["message-header", (root) => root.type !== "modal" && root.type !== "home"],
  video: ["video", (_, n) => n.some((o) => o.type === "video")],
  // The tooltip a card, a chart, an emoji, a feedback button or an icon button shows.
  tooltip: [
    "tooltip",
    (_, n) =>
      n.some((o) =>
        ["card", "data_visualization", "feedback_buttons", "icon_button", "emoji"].includes(
          o.type as string,
        ),
      ),
  ],
};
const SCROLLING = ["carousel", "data_table", "table", "data_visualization"];

const componentAt = (payload: unknown, address: string): string | undefined => {
  const target = parseTarget(address);
  if (!target) return undefined;
  const only = ONLY[target.kind];
  // A block that scrolls itself: the fixture's first carousel, data table, table or chart.
  if (target.kind === "scroller")
    return [...objects(payload)].map(([o]) => o.type as string).find((t) => SCROLLING.includes(t));
  // A confirm dialog's buttons, or else the selection dialog's: Slack draws both dialogs' Cancel
  // and confirm buttons alike, and so do our addresses (targets.ts).
  if (target.kind === "confirm" || target.kind === "deny") {
    const nodes = [...objects(payload)];
    if (nodes.some(([o]) => "confirm" in o)) return "confirm";
    return nodes.some(([o, key]) => key === "accessory" && MULTI_SELECT.test(o.type as string))
      ? "select-dialog"
      : undefined;
  }
  if (only)
    return only[1](
      (payload ?? {}) as Obj,
      [...objects(payload)].map(([o]) => o),
    )
      ? only[0]
      : undefined;
  return controlComponents(payload)[target.kind]?.[target.index - 1];
};

/** Whether the field at `address` lists its options in option groups. */
const groupsOptions = (payload: unknown, address: string) => {
  const t = parseTarget(address);
  return Array.isArray(t && controlNodes(payload)[t.kind]?.[t.index - 1]?.node.option_groups);
};

/** The chart menu item that opens a chart's table modal, in Slack's menu and ours. */
const TABLE = "View as table";

/** Whether the field at `address` is a section accessory's multi-select, which opens a dialog. */
export const opensDialog = (payload: unknown, address: string) => {
  const t = parseTarget(address);
  const c = t && controlNodes(payload)[t.kind]?.[t.index - 1];
  return c?.key === "accessory" && MULTI_SELECT.test(String(c.node.type));
};

/** The components a fixture holds that have `state`. */
function withState(payload: unknown, components: Component[], state: StateId): string[] {
  const root = (payload ?? {}) as Obj;
  const found = new Set<string>();
  for (const [node, key] of objects(payload))
    for (const c of components)
      if (c.states.includes(state) && c.match(node, key, root)) found.add(c.id);
  return [...found];
}

/** Kinds a click opens a layer from, and kinds a click toggles. */
const OPENERS = new Set<Kind>(["field", "overflow", "menu", "column"]);
const TOGGLERS = new Set<Kind>(["more", "collapse", "pill", "task", "expand", "arrow", "page"]);

const PSEUDO: Record<string, StateId> = {
  ":hover": "hover",
  ":active": "pressed",
  ":focus-visible": "focus-visible",
};
const INPUT: Record<InputState["input"], StateId> = { hover: "hover", focus: "focus-visible" };

/** What a reference shows beyond the payload states inventory.ts already reads from its name. */
export function referenceEvidence(
  name: string,
  payload: unknown,
  components: Component[],
  meta: ReferenceMeta = {},
  /** For a probe's snapshot (probes.ts probeSnapshots): the steps that led there. */
  steps?: Step[],
): Evidence[] {
  const { interaction, theme, mobile, full } = parseReferenceName(name);
  const width: Width = mobile ? "mobile" : "desktop";
  const has = (id: string, state: StateId) =>
    components.some((c) => c.id === id && c.states.includes(state));
  const out: Evidence[] = [];
  const styles = (component: string, state: StateId, what: string) => {
    if (has(component, state)) out.push({ component, state, theme, width, fact: "styles", what });
  };

  let input: InputState | undefined;
  try {
    input = parseInputState(interaction);
  } catch {
    input = undefined;
  }
  if (input) {
    const component = componentAt(payload, `${input.target.kind}-${input.target.index}`);
    if (component) styles(component, INPUT[input.input], `reference ${name}`);
    // The tooltip the hovered or focused control shows, drawn in the same capture.
    if (meta.tooltip) styles("tooltip", INPUT[input.input], `tooltip in ${name}`);
  }
  if (interaction === "submit-errors")
    for (const id of withState(payload, components, "validation-error"))
      styles(id, "validation-error", `reference ${name}`);
  if (full)
    for (const id of withState(payload, components, "full-content"))
      styles(id, "full-content", `reference ${name}`);
  if (interaction === "scrolled-end")
    for (const id of withState(payload, components, "scrolled-end"))
      styles(id, "scrolled-end", `reference ${name}`);

  if (steps) {
    const what = `reference ${name}`;
    const opened = new Set<string>();
    let dialog = false;
    let last: string | undefined;
    let pressed: string | undefined;
    for (const step of steps) {
      pressed = "press" in step && typeof step.press === "string" ? step.press : undefined;
      const t = "click" in step ? step.click : "hover" in step ? step.hover : undefined;
      // A chart menu's "View as table" opens the chart's table modal.
      if ("click" in step && typeof t === "object" && t.role === "menuitem" && t.name === TABLE)
        styles("chart-table-modal", "open", what);
      if (typeof t !== "string") continue;
      const kind = parseTarget(t)?.kind;
      const id = componentAt(payload, t);
      if ("click" in step && kind && OPENERS.has(kind) && id) {
        opened.add(id);
        // A list of option groups shows its groups as it opens.
        if (groupsOptions(payload, t)) opened.add("option_group");
      }
      // A section accessory's multi-select opens the selection dialog, which shows what's picked
      // in its list until Confirm.
      if ("click" in step && kind === "field" && opensDialog(payload, t)) dialog = true;
      // Picking an option or a menu item closes what it was in, and selects.
      if ("click" in step && (kind === "option" || kind === "menuitem")) {
        for (const o of opened) styles(o, "selected", what);
        // The dialog's list stays open after a pick, showing the option chosen.
        if (dialog) {
          styles("select-dialog", "selected", what);
          styles("option", "selected", what);
        }
        opened.clear();
      }
      if ("click" in step && kind && TOGGLERS.has(kind) && id) styles(id, "toggled", what);
      last = "hover" in step ? t : undefined;
    }
    for (const id of opened) styles(id, "open", what);
    if (last) {
      const id = componentAt(payload, last);
      if (id) styles(id, "hover", what);
    }
    // A press is held through the snapshot right after it.
    const held = pressed && componentAt(payload, pressed);
    if (held) styles(held, "pressed", what);
  }

  // Keyboard focus at the snapshot (snapshot.js records the focused control): what a probe's
  // arrow keys or Tab reached, an option in an open list, a confirm dialog's button, a chip.
  if (meta.focus?.visible) {
    const id = meta.focus.target && componentAt(payload, meta.focus.target);
    if (id) styles(id, "focus-visible", `keyboard focus in ${name}`);
    // The option the arrow keys highlighted while focus stayed on the field.
    const active = meta.focus.active && componentAt(payload, meta.focus.active);
    if (active) styles(active, "focus-visible", `keyboard highlight in ${name}`);
  }

  for (const [address, states] of Object.entries(meta.stateStyles ?? {})) {
    const component = componentAt(payload, address);
    if (!component) continue;
    for (const pseudo of states)
      if (PSEUDO[pseudo]) styles(component, PSEUDO[pseudo], `state styles in ${name}`);
  }
  // A plain capture reads the state rules of every control it addressed. Pressed can't be held
  // through a snapshot, so this is the only capture of it: a control with no :active rule there
  // shows Slack draws no pressed style for it (users, conversations and channels selects, mentions).
  if (!interaction && !full)
    for (const address of meta.targets ?? []) {
      if (meta.stateStyles?.[address]?.includes(":active")) continue;
      const component = componentAt(payload, address);
      if (component) styles(component, "pressed", `no :active rule for ${address} in ${name}`);
    }
  if (meta.scrollers && !full)
    for (const id of withState(payload, components, "scrolled-end"))
      out.push({
        component: id,
        state: "scrolled-end",
        theme: "any",
        width,
        fact: "behaviour",
        what: `scroll containers in ${name}`,
      });
  return out;
}

/** The control addresses a probe's steps act on. */
const addressesOf = (steps: Step[]) =>
  steps.flatMap((s) => {
    const t = "click" in s ? s.click : "hover" in s ? s.hover : "press" in s ? s.press : undefined;
    return typeof t === "string" ? [t] : [];
  });

/** A submission includes empty fields, even when a different field has a selection. */
function showsSelection(action: unknown, id: string): boolean {
  type Values = Record<string, Record<string, Obj>>;
  const payload = action as { type?: string; view?: { state?: { values?: Values } } };
  if (payload?.type !== "view_submission") return Boolean(action);
  for (const block of Object.values(payload.view?.state?.values ?? {})) {
    for (const field of Object.values(block)) {
      for (const [key, value] of Object.entries(field)) {
        if (!key.startsWith("selected_") || value == null || value === "") continue;
        if (Array.isArray(value) && !value.length) continue;
        if (
          field.type === id ||
          (id === "option" && (key === "selected_option" || key === "selected_options"))
        )
          return true;
      }
    }
  }
  return false;
}

/**
 * What a behaviour recording shows: behaviour of the components its steps act on, at rest and
 * under keyboard focus, plus open when a layer opened, selected when a payload shows a selection, and
 * validation-error for `@submit-errors`.
 */
export function behaviourEvidence(
  name: string,
  payload: unknown,
  components: Component[],
  recording: Behaviour,
): Evidence[] {
  const { interaction } = parseReferenceName(name);
  const { steps, observations } = recording;
  const states: StateId[] = ["default", "focus-visible"];
  // A hover step: the hover's behaviour (a tooltip and its delay, a toolbar appearing).
  if (steps.some((s) => "hover" in s)) states.push("hover");
  // A click: what a press does.
  if (steps.some((s) => "click" in s || "press" in s)) states.push("pressed");
  if (observations.some((o) => o.layers?.length > 0)) states.push("open");
  // Check selections per component below.
  states.push("selected");
  if (observations.some((o) => o.busy)) states.push("loading");
  // A list or a menu that scrolled: many items.
  if (observations.some((o) => o.layers?.some((l) => l.scrollTop > 0))) states.push("many-items");
  // A control whose expanded, pressed, sort or label state changed between observations.
  const toggles = (key: string) =>
    new Set(observations.map((o) => JSON.stringify(o.controls?.[key] ?? null))).size > 1;
  const changed = [...new Set(observations.flatMap((o) => Object.keys(o.controls ?? {})))].filter(
    toggles,
  );
  if (changed.some((a) => !/^(field|input|scroller)-/.test(a))) states.push("toggled");
  // A block that scrolled itself (a scroll step, or arrows that scroll it): many items.
  if (
    changed.some((a) => a.startsWith("scroller-")) &&
    observations.some((o) =>
      Object.entries(o.controls ?? {}).some(
        ([a, c]) =>
          a.startsWith("scroller-") && (Number(c.scrollLeft) > 0 || Number(c.scrollTop) > 0),
      ),
    ) &&
    !states.includes("many-items")
  )
    states.push("many-items");
  const ids = new Set(
    [...addressesOf(steps), ...changed].flatMap((a) => componentAt(payload, a) ?? []),
  );
  // A tooltip the steps brought up (observe.js records its text).
  if (observations.some((o) => o.tooltip)) ids.add("tooltip");
  // A list of option groups the steps opened.
  if (addressesOf(steps).some((a) => a.startsWith("field-") && groupsOptions(payload, a)))
    ids.add("option_group");
  // Typing into an input or rich text field and pressing Enter (or a configured character) is what
  // an input block's dispatch_action configuration acts on.
  if (
    steps.some((s) => "type" in s || ("key" in s && s.key === "Enter")) &&
    addressesOf(steps).some((a) => /^(input|richtext)-/.test(a)) &&
    [...objects(payload)].some(([o]) => o.dispatch_action === true)
  )
    ids.add("dispatch_action_config");
  if (interaction === "submit-errors") {
    states.push("validation-error");
    for (const id of withState(payload, components, "validation-error")) ids.add(id);
  }
  const out: Evidence[] = [];
  // A fixture written to show a component's many items (extra/fidelity/<component>/many-items), and
  // a recording that moves through them: Tab or the arrow keys pressed more than once.
  const [extra, fidelity, dir, state] = name.split("@")[0]!.split("/");
  const moves = steps.filter(
    (s) => "key" in s && /^(Shift\+)?Tab$|^Arrow(Up|Down|Left|Right)$/.test(s.key),
  ).length;
  if (extra === "extra" && fidelity === "fidelity" && state === "many-items" && moves > 1)
    for (const c of components)
      if (c.id.replaceAll(".", "-").replaceAll("_", "-") === dir && c.states.includes("many-items"))
        out.push({
          component: c.id,
          state: "many-items",
          theme: "any",
          width: "any",
          fact: "behaviour",
          what: `behaviour recording ${name}`,
        });
  for (const id of ids)
    for (const state of states)
      if (
        components.some((c) => c.id === id && c.states.includes(state)) &&
        (state !== "selected" || observations.some((o) => showsSelection(o.action, id)))
      )
        out.push({
          component: id,
          state,
          theme: "any",
          width: "any",
          fact: "behaviour",
          what: `behaviour recording ${name}`,
        });
  return out;
}
