import type { DirectoryEntry, OptionsResponse, Resolvers } from "@nkootstra/block-kit";
import { asRead, click, focus, keyDown, textOf, typeInto, wait } from "./dom";
import type { Hit, Json } from "./locate";

// How each element type is used, the way a user would: pressing, picking from its list, typing.
// Each driver works on the rendered element, so the action it sends is the one the component
// builds, the same as in a browser.

/**
 * How long a dispatching input waits for typing to pause (`CHARACTER_DISPATCH_DELAY` in
 * elements/characterDispatch.ts), plus room for the timer. Repeated here, not imported, so this
 * entry shares no module with the main one; a test keeps the two equal.
 */
export const CHARACTER_DELAY = 300 + 50;
/** The external select's search debounce (`SUGGESTION_DEBOUNCE_MS` in elements/Select.tsx, which a test reads), plus room. */
export const SUGGESTION_DELAY = 250 + 50;
/** Slack's default `min_query_length` (`DEFAULT_MIN_QUERY_LENGTH` in elements/Select.tsx). */
export const DEFAULT_MIN_QUERY_LENGTH = 3;

/** What a directory select takes as a typed ID (`SLACK_ID` in elements/Select.tsx, which a test reads). */
export const SLACK_ID = /^[UWCGD](?=.*\d|.{8})[A-Z0-9]+$/;

export interface DriverContext {
  hit: Hit;
  /** The wrapper the element renders in. */
  node: HTMLElement;
  resolvers: Resolvers;
  /** Whether an `onOptions` handler answers external selects. */
  remote: boolean;
  /** The options the app last answered this select's `block_suggestion` with. */
  suggestions: () => OptionsResponse | undefined;
  /** Whether to accept a confirmation dialog the element opens; false denies it. */
  confirm: boolean;
  /** Waits for the handlers an interaction started (onOptions, onPayload) to settle. */
  flush: () => Promise<void>;
}

function str(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function objects(value: unknown): Json[] {
  return Array.isArray(value)
    ? value.filter((v): v is Json => typeof v === "object" && v !== null)
    : [];
}

function textOfObject(value: unknown): string | undefined {
  return typeof value === "object" && value !== null ? str((value as Json).text) : undefined;
}

function element(ctx: DriverContext): Json {
  return ctx.hit.element ?? {};
}

function typeOf(ctx: DriverContext): string {
  return String(element(ctx).type);
}

function unsupported(ctx: DriverContext, verb: string, supported: string[]): Error {
  return new Error(
    `Can't ${verb} the ${typeOf(ctx)} "${str(element(ctx).action_id) ?? ""}": ${verb} works on ${supported.join(", ")}.`,
  );
}

function within<T extends Element = HTMLElement>(node: ParentNode, selector: string): T {
  const found = node.querySelector<T>(selector);
  if (!found) throw new Error(`Expected ${selector} in the rendered element; found none.`);
  return found;
}

/** The last node matching `selector` in the document: the most recently opened popup. */
function lastInDocument(selector: string): HTMLElement | undefined {
  const all = document.querySelectorAll<HTMLElement>(selector);
  return all[all.length - 1];
}

/** Accepts or denies the confirmation dialog an element opened, if it opened one. */
async function answerConfirm(ctx: DriverContext): Promise<void> {
  if (!element(ctx).confirm) return;
  const dialog = lastInDocument('[role="alertdialog"]');
  if (!dialog) return;
  const buttons = dialog.querySelectorAll<HTMLElement>(".sbk-confirm__actions button");
  const button = ctx.confirm ? buttons[buttons.length - 1] : buttons[0];
  if (button) await click(button);
}

const CLICKABLE = ["button", "workflow_button", "icon_button"];

export async function clickElement(ctx: DriverContext): Promise<void> {
  if (!CLICKABLE.includes(typeOf(ctx))) throw unsupported(ctx, "click", CLICKABLE);
  const button = ctx.node.matches("button") ? ctx.node : within(ctx.node, "button");
  await click(button);
  await answerConfirm(ctx);
}

/** A static select's or overflow menu's options, flattened out of any option groups. */
function staticOptions(json: Json): Json[] {
  return [
    ...objects(json.options),
    ...objects(json.option_groups).flatMap((group) => objects(group.options)),
  ];
}

function responseOptions(response: OptionsResponse | undefined): Json[] {
  if (!response) return [];
  const json = response as Json;
  return [
    ...objects(json.options),
    ...objects(json.option_groups).flatMap((group) => objects(group.options)),
  ];
}

/**
 * The option a value names: by its `value`, by its text in the payload, or by its text as drawn.
 * `drawn` is what each option shows, where that isn't its text with the whitespace collapsed.
 * Throws when two options are drawn with that text.
 */
function optionFor(options: Json[], value: string, drawn?: string[]): Json | undefined {
  const written =
    options.find((o) => o.value === value) ?? options.find((o) => textOfObject(o.text) === value);
  const read = asRead(value);
  if (written || read === "") return written;
  const alike = options.filter((o, i) => optionText(o) === read || drawn?.[i] === read);
  if (alike.length > 1) {
    throw new Error(
      `${alike.length} options read "${read}": name one by its value, ${alike.map((o) => `"${String(o.value)}"`).join(", ")}.`,
    );
  }
  return alike[0];
}

/** An option's text as its row shows it. */
function optionText(option: Json): string {
  return asRead(textOfObject(option.text) ?? "");
}

/** The options a select or menu lists, in the order of its rows. */
function listedOptions(ctx: DriverContext): Json[] {
  const own = staticOptions(element(ctx));
  return own.length > 0 ? own : responseOptions(ctx.suggestions());
}

/** What a user reads on the row for `value`: the option's text, or a directory entry's name. */
function labelsFor(ctx: DriverContext, value: string, option?: Json): string[] {
  const labels = [option && textOfObject(option.text)];
  labels.push(directoryOf(ctx)?.find((e) => e.id === value)?.name);
  labels.push(value);
  return [...new Set(labels.filter((l): l is string => l !== undefined && l !== ""))];
}

/** A row's name: its text without what's hidden from assistive tech, such as an Enter keycap. */
function named(row: Element): string {
  return textOf(row, { named: true });
}

/** An option's own text in its row, without its description. */
const OPTION_TEXT = ".sbk-select__option-text, .sbk-overflow__label";

/**
 * The row in `list` a user would pick: the option's, or else the one with one of `labels`. A person's
 * row can have more after the name, such as a status.
 */
function findRow(
  list: ParentNode,
  selector: string,
  { options, option, labels }: { options: Json[]; option?: Json; labels: string[] },
): HTMLElement | undefined {
  const rows = [...list.querySelectorAll<HTMLElement>(selector)].filter(
    (row) => row.getAttribute("aria-disabled") !== "true",
  );
  if (option) {
    // Options that are drawn alike are in the order of the payload.
    const text = optionText(option);
    const alike = options.filter((o) => optionText(o) === text);
    const row = rows.filter((r) => {
      const own = r.querySelector(OPTION_TEXT);
      return own !== null && textOf(own) === text;
    })[alike.indexOf(option)];
    if (row) return row;
  }
  const people = rows.filter((r) => !r.querySelector(OPTION_TEXT));
  for (const label of labels.map(asRead)) {
    const row =
      people.find((r) => named(r) === label) ??
      people.find((r) => named(r).startsWith(`${label} `));
    if (row) return row;
  }
  return undefined;
}

function rowNames(list: ParentNode | undefined, selector: string): string {
  const names = list ? [...list.querySelectorAll(selector)].map((r) => `"${named(r)}"`) : [];
  return names.length > 0 ? names.join(", ") : "none";
}

/** The list a combobox controls, or the most recently opened one. */
function listOf(field: Element | null): HTMLElement | undefined {
  const id = field?.getAttribute("aria-controls");
  return (id ? document.getElementById(id) : null) ?? lastInDocument('[role="listbox"]');
}

const SELECTS = [
  "static_select",
  "external_select",
  "users_select",
  "conversations_select",
  "channels_select",
];
const MULTI_SELECTS = SELECTS.map((type) => `multi_${type}`);
const PICKABLE = [
  ...SELECTS,
  ...MULTI_SELECTS,
  "overflow",
  "radio_buttons",
  "checkboxes",
  "feedback_buttons",
];

/** What `resolvers.directory` lists for a users, conversations or channels select, if anything. */
function directoryOf(ctx: DriverContext): DirectoryEntry[] | undefined {
  const source = /^(?:multi_)?(users|conversations|channels)_select$/.exec(typeOf(ctx))?.[1];
  return source
    ? ctx.resolvers.directory?.(source as "users" | "conversations" | "channels")
    : undefined;
}

/**
 * Whether Enter takes `value` typed into the select: its options come from the app or the
 * directory, and with a directory the value is a Slack ID, not a name it doesn't list.
 */
function takesTyped(ctx: DriverContext, value: string): boolean {
  if (/^(?:multi_)?static_select$/.test(typeOf(ctx))) return false;
  return !directoryOf(ctx) || SLACK_ID.test(value);
}

/**
 * Picks `value` in an open select list, or the field the list belongs to: the row that shows it,
 * else (for a select whose options come from outside) the value typed and taken with Enter.
 */
async function pickFromList(
  ctx: DriverContext,
  field: HTMLInputElement | null,
  value: string,
  options: { query?: string },
): Promise<void> {
  const remote = typeOf(ctx).endsWith("external_select") && ctx.remote;
  // An external select asks the app for options as the user types: the query (the value itself
  // unless one is given) goes in the field, and the app's answer fills the list.
  if (field && remote) {
    // A field can't hold a line break. Any other whitespace is the app's to match.
    const query = options.query ?? (/[\r\n]/.test(value) ? asRead(value) : value);
    const min =
      typeof element(ctx).min_query_length === "number"
        ? (element(ctx).min_query_length as number)
        : DEFAULT_MIN_QUERY_LENGTH;
    if (query.length < min) {
      throw new Error(
        `The ${typeOf(ctx)} "${String(element(ctx).action_id)}" asks the app for options once ${min} characters are typed: pass { query } of at least ${min} characters.`,
      );
    }
    await typeInto(field, query);
    await wait(SUGGESTION_DELAY);
    await ctx.flush();
  }
  const listed = listedOptions(ctx);
  const option = optionFor(listed, value);
  const labels = labelsFor(ctx, value, option);
  const list = listOf(field);
  const row = list && findRow(list, '[role="option"]', { options: listed, option, labels });
  if (row) {
    await click(row);
    return;
  }
  if (field && takesTyped(ctx, value) && !remote) {
    await typeInto(field, value);
    await keyDown(field, "Enter");
    return;
  }
  const idHint = directoryOf(ctx)
    ? ` An ID the directory doesn't list has to look like Slack's, such as "U0123456789".`
    : "";
  throw new Error(
    `No option ${labels.map((l) => `"${l}"`).join(" or ")} in ${typeOf(ctx)} "${String(element(ctx).action_id)}". Its list shows ${rowNames(list, '[role="option"]')}.${idHint}`,
  );
}

/** Opens a select's list by pressing its field or button, unless it's open already. */
async function openSelect(ctx: DriverContext): Promise<HTMLInputElement | null> {
  const field = ctx.node.querySelector<HTMLInputElement>('input[role="combobox"]');
  const trigger = field ?? within(ctx.node, ".sbk-select__control");
  if (trigger.getAttribute("aria-expanded") !== "true") await click(trigger);
  return field;
}

/** The selection dialog a multi-select opens as a section accessory, or undefined for others. */
async function openDialog(ctx: DriverContext): Promise<HTMLElement | undefined> {
  const trigger = ctx.node.querySelector<HTMLElement>(
    '.sbk-select__control[aria-haspopup="dialog"]',
  );
  if (!trigger) return undefined;
  await click(trigger);
  const dialog = lastInDocument(".sbk-select-dialog");
  if (!dialog) throw new Error("The multi-select's selection dialog didn't open.");
  return dialog;
}

async function confirmDialog(ctx: DriverContext, dialog: HTMLElement): Promise<void> {
  await click(within(dialog, ".sbk-select-dialog__footer .sbk-modal__button--primary"));
  await answerConfirm(ctx);
  // A no goes back to the picks: Cancel drops them.
  if (element(ctx).confirm && !ctx.confirm) {
    await click(within(dialog, ".sbk-select-dialog__footer .sbk-modal__button--secondary"));
  }
}

export async function selectOptions(
  ctx: DriverContext,
  values: string[],
  options: { query?: string } = {},
): Promise<void> {
  const type = typeOf(ctx);
  if (!PICKABLE.includes(type)) throw unsupported(ctx, "select", PICKABLE);
  if (type === "overflow") return pickOverflow(ctx, values);
  if (type === "feedback_buttons") return pickFeedback(ctx, values);
  if (type === "radio_buttons" || type === "checkboxes") return setChoices(ctx, values, true);
  if (!type.startsWith("multi_") && values.length !== 1) {
    throw new Error(`The ${type} "${String(element(ctx).action_id)}" takes one value.`);
  }
  const dialog = await openDialog(ctx);
  if (dialog) {
    for (const value of values) {
      const field = within<HTMLInputElement>(dialog, "input");
      if (field.getAttribute("aria-expanded") !== "true") await focus(field);
      await pickFromList(ctx, field, value, options);
    }
    return confirmDialog(ctx, dialog);
  }
  for (const value of values) {
    const field = await openSelect(ctx);
    await pickFromList(ctx, field, value, options);
    await answerConfirm(ctx);
  }
}

async function pickOverflow(ctx: DriverContext, values: string[]): Promise<void> {
  if (values.length !== 1) throw new Error("An overflow menu takes one value.");
  await click(within(ctx.node, ".sbk-overflow__button"));
  const menu = lastInDocument('[role="menu"]');
  const options = listedOptions(ctx);
  const option = optionFor(options, values[0]!);
  const labels = labelsFor(ctx, values[0]!, option);
  const item = menu && findRow(menu, '[role="menuitem"]', { options, option, labels });
  if (!item) {
    throw new Error(
      `No option ${labels.map((l) => `"${l}"`).join(" or ")} in the overflow menu. It shows ${rowNames(menu, '[role="menuitem"]')}.`,
    );
  }
  await click(item);
  await answerConfirm(ctx);
}

/**
 * Presses the feedback button a value names: `"positive"` or `"negative"`, or a button's `value`
 * or text. The two render in that order.
 */
async function pickFeedback(ctx: DriverContext, values: string[]): Promise<void> {
  if (values.length !== 1) throw new Error("Feedback buttons take one value.");
  const value = values[0]!;
  const kinds = ["positive", "negative"] as const;
  const named = optionFor(
    kinds.map((kind) => (element(ctx)[`${kind}_button`] as Json | undefined) ?? {}),
    value,
  );
  const index = kinds.findIndex(
    (kind) => kind === value || (named && element(ctx)[`${kind}_button`] === named),
  );
  const button = ctx.node.querySelectorAll<HTMLElement>("button")[index];
  if (index < 0 || !button) {
    throw new Error(
      `No feedback button "${value}" in "${String(element(ctx).action_id)}": name "positive" or "negative", or a button's value.`,
    );
  }
  await click(button);
}

/** Checks (or unchecks) the radio buttons or checkboxes for `values`, one press each. */
async function setChoices(ctx: DriverContext, values: string[], checked: boolean): Promise<void> {
  const type = typeOf(ctx);
  if (type === "radio_buttons" && (values.length !== 1 || !checked)) {
    throw new Error("Radio buttons take one value, and can't be deselected.");
  }
  const options = objects(element(ctx).options);
  const inputs = ctx.node.querySelectorAll<HTMLInputElement>("input");
  // Their text can be `mrkdwn`, drawn without its marks.
  const drawn = [
    ...ctx.node.querySelectorAll(".sbk-radio-buttons__text, .sbk-checkboxes__text"),
  ].map((text) => textOf(text));
  for (const value of values) {
    const option = optionFor(options, value, drawn);
    const input = option ? inputs[options.indexOf(option)] : undefined;
    if (!input) {
      throw new Error(
        `No option "${value}" in ${type} "${String(element(ctx).action_id)}". Its options: ${options.map((o) => `"${String(o.value)}"`).join(", ")}.`,
      );
    }
    if (input.checked === checked) continue;
    await click(input);
    await answerConfirm(ctx);
  }
}

const DESELECTABLE = ["checkboxes", ...MULTI_SELECTS];

export async function deselectOptions(ctx: DriverContext, values: string[]): Promise<void> {
  const type = typeOf(ctx);
  if (!DESELECTABLE.includes(type)) throw unsupported(ctx, "deselect", DESELECTABLE);
  if (type === "checkboxes") return setChoices(ctx, values, false);
  const dialog = await openDialog(ctx);
  const scope = dialog ?? ctx.node;
  for (const value of values) {
    const labels = labelsFor(ctx, value, optionFor(listedOptions(ctx), value));
    const chips = [...scope.querySelectorAll<HTMLElement>('[aria-label^="Remove "]')];
    const name = (chip: HTMLElement) => chip.getAttribute("aria-label")!.slice("Remove ".length);
    const chip =
      labels.map((label) => chips.find((c) => name(c) === label)).find(Boolean) ??
      labels.map((label) => chips.find((c) => asRead(name(c)) === asRead(label))).find(Boolean);
    if (!chip) {
      throw new Error(
        `"${value}" isn't selected in ${type} "${String(element(ctx).action_id)}". Selected: ${
          chips.map((c) => `"${asRead(name(c))}"`).join(", ") || "none"
        }.`,
      );
    }
    await click(chip);
    // The selection dialog asks once, on its Confirm.
    if (!dialog) await answerConfirm(ctx);
  }
  if (dialog) await confirmDialog(ctx, dialog);
}

const TYPEABLE = ["plain_text_input", "email_text_input", "url_text_input", "number_input"];

export async function typeText(
  ctx: DriverContext,
  text: string,
  options: { enter?: boolean } = {},
): Promise<void> {
  if (!TYPEABLE.includes(typeOf(ctx))) throw unsupported(ctx, "type into", TYPEABLE);
  const field = within<HTMLInputElement>(ctx.node, "textarea, input");
  await typeInto(field, text);
  const config = element(ctx).dispatch_action_config as Json | undefined;
  const triggers = Array.isArray(config?.trigger_actions_on) ? config.trigger_actions_on : [];
  if (ctx.hit.block.dispatch_action === true && triggers.includes("on_character_entered")) {
    await wait(CHARACTER_DELAY);
  }
  if (options.enter) await keyDown(field, "Enter");
}

const DATED = ["datepicker", "datetimepicker"];

export async function pickDate(ctx: DriverContext, date: string): Promise<void> {
  if (!DATED.includes(typeOf(ctx))) throw unsupported(ctx, "pickDate", DATED);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(`pickDate takes a date as YYYY-MM-DD, as Slack sends it; got "${date}".`);
  }
  // The field takes a typed date on Enter, as Slack's does; Escape then closes its calendar.
  const field = within<HTMLInputElement>(ctx.node, ".sbk-datepicker__input");
  await typeInto(field, date);
  await keyDown(field, "Enter");
  await keyDown(field, "Escape");
  await answerConfirm(ctx);
}

const TIMED = ["timepicker", "datetimepicker"];

export async function pickTime(ctx: DriverContext, time: string): Promise<void> {
  if (!TIMED.includes(typeOf(ctx))) throw unsupported(ctx, "pickTime", TIMED);
  if (!/^\d{2}:\d{2}$/.test(time)) {
    throw new Error(`pickTime takes a time as HH:mm, as Slack sends it; got "${time}".`);
  }
  const field = within<HTMLInputElement>(ctx.node, 'input[role="combobox"]');
  if (field.getAttribute("aria-expanded") !== "true") await click(field);
  await typeInto(field, time);
  await keyDown(field, "Enter");
  await answerConfirm(ctx);
}
