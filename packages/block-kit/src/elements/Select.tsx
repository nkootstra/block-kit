import type { OptionGroup, PlainTextOption } from "@slack/types";
import {
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { useConfirm } from "../confirm/useConfirm";
import { type DirectoryEntry, useBlockKitConfig } from "../context";
import {
  CHANNEL_HASH,
  ChannelHashIcon,
  ChevronDownIcon,
  CloseIcon,
  LockIcon,
  PADLOCK,
  SearchIcon,
} from "../icons";
import { characterText, drawLines, shortcodeText } from "../emoji/EmojiText";
import { trimBreaks } from "../lineBreaks";
import type { OptionsResponse } from "../payloads";
import { asArray, asObject, asString, objectsIn, optionsIn } from "../payloadValues";
import { imageUrl } from "../safeUrl";
import { TextKeepingEmoji } from "../Text";
import type { ElementProps, Json } from "../types";
import { isShortcut } from "./isShortcut";
import { useFocusOnLoad } from "./useFocusOnLoad";
import {
  useInInputBlock,
  useInputFieldId,
  useInputLabelId,
  useInvalidProps,
  useMediumField,
  useRequiredProps,
} from "./inputBlockContext";
import { isComposing } from "./isComposing";
import { useCloseWhenDisabled, useDisabled } from "./disabled";
import { useButtonSelectKeys } from "./useButtonSelectKeys";
import { useCombobox } from "./useCombobox";
import { MENU_GAP, Popover } from "./Popover";
import { SectionAccessoryContext } from "./accessoryContext";
import { DIALOG_TRIGGER_MAX, truncate } from "./truncate";
import { matchesQuery } from "./matchesQuery";
import { SelectDialog } from "./SelectDialog";
import { SelectCheck } from "./SelectCheck";
import { useClientLayoutEffect } from "../useClientLayoutEffect";

/**
 * One component renders every `*_select` element. The 5 data sources (static, external, users,
 * conversations, channels) and their `multi_` variants differ only in: what the closed control
 * shows, what the open menu offers, and the field names Slack uses in `state.values` /
 * `block_actions` (`selected_option(s)`, `selected_user(s)`, `selected_conversation(s)`,
 * `selected_channel(s)`).
 */

type Source = "static" | "external" | "users" | "conversations" | "channels";

export interface SelectElement extends Json {
  type: string;
  action_id?: string;
  placeholder?: { type: "plain_text"; text: string };
  options?: PlainTextOption[];
  option_groups?: OptionGroup[];
  min_query_length?: number;
  show_search_input?: boolean;
  max_selected_items?: number;
  filter?: {
    include?: string[];
    exclude_external_shared_channels?: boolean;
    exclude_bot_users?: boolean;
  };
  default_to_current_conversation?: boolean;
  confirm?: import("@slack/types").ConfirmationDialog;
  /** Set by the owning `input` block (Slack's block-level `dispatch_action` flag). */
  __dispatchAction?: boolean;
  initial_option?: PlainTextOption;
  initial_options?: PlainTextOption[];
  initial_user?: string;
  initial_users?: string[];
  initial_conversation?: string;
  initial_conversations?: string[];
  initial_channel?: string;
  initial_channels?: string[];
}

function parseType(type: string): { source: Source; multi: boolean } {
  const multi = type.startsWith("multi_");
  const base = multi ? type.slice("multi_".length) : type;
  const source = base.replace("_select", "") as Source;
  return { source, multi };
}

/** A selection, normalized to `{id, label}` regardless of data source. For static/external
 * selects `id` is the option's `value` and the full option is kept for the payload. */
interface Item {
  id: string;
  label: string;
  option?: PlainTextOption;
}

function optionToItem(option: PlainTextOption): Item {
  return { id: option.value ?? option.text.text, label: option.text.text, option };
}

/** Slack's field name for one selected item, by source and singular/plural. */
function fieldName(source: Source, plural: boolean): string {
  const names: Record<Source, [string, string]> = {
    static: ["selected_option", "selected_options"],
    external: ["selected_option", "selected_options"],
    users: ["selected_user", "selected_users"],
    conversations: ["selected_conversation", "selected_conversations"],
    channels: ["selected_channel", "selected_channels"],
  };
  return names[source][plural ? 1 : 0];
}

function itemToPayload(source: Source, item: Item): unknown {
  if (source !== "static" && source !== "external") return item.id;
  // A value typed into an external select without `onOptions` is an option with itself for a text.
  return item.option ?? { text: { type: "plain_text", text: item.id }, value: item.id };
}

function initialItems(element: SelectElement, source: Source, multi: boolean): Item[] {
  if (source === "static" || source === "external") {
    return optionsIn(multi ? element.initial_options : [element.initial_option]).map(optionToItem);
  }
  const key = { users: "user", conversations: "conversation", channels: "channel" }[source];
  const single = asString(element[`initial_${key}` as keyof SelectElement]);
  const many = asArray(element[`initial_${key}s` as keyof SelectElement]);
  const ids = multi
    ? many.filter((id): id is string => typeof id === "string")
    : single
      ? [single]
      : [];
  // Leave `label` empty for directory-backed sources (users/conversations/channels) — there's no
  // label to show until it's resolved. Every read site falls back to `resolveLabel(id)` when
  // `label` is falsy; storing `id` here instead would short-circuit that fallback and always show
  // the raw id even when a resolver is configured.
  return ids.map((id) => ({ id, label: "" }));
}

function allOptions(element: SelectElement): PlainTextOption[] {
  if (element.options) return optionsIn(element.options);
  return objectsIn<OptionGroup>(element.option_groups).flatMap((g) => optionsIn(g.options));
}

type OptionGroupView = { label?: string; options: PlainTextOption[] };

function responseGroups(response: OptionsResponse | undefined): OptionGroupView[] {
  if (typeof response !== "object" || response === null) return [];
  if ("option_groups" in response) {
    return objectsIn<OptionGroup>(response.option_groups).map((group) => ({
      label: asString(asObject(group.label)?.text),
      options: optionsIn(group.options),
    }));
  }
  return [{ options: optionsIn(response.options) }];
}

/**
 * Whether a conversations select's `filter` lets an entry through, as Slack applies it: `include`
 * names the kinds listed (`im` for people, `private` and `public` for channels; group DMs aren't in
 * the directory), and `exclude_bot_users` leaves out bots.
 */
function matchesConversationFilter(
  entry: DirectoryEntry,
  filter: SelectElement["filter"],
): boolean {
  if (!filter) return true;
  if (entry.type === "user" && entry.bot && filter.exclude_bot_users) return false;
  const include = asArray(filter.include);
  if (include.length === 0) return true;
  const kind = entry.type === "user" ? "im" : entry.private ? "private" : "public";
  return include.includes(kind);
}

/**
 * A Slack user, channel or conversation ID, such as `U0123456789` or `USLACKBOT`: capitals and
 * digits, with a digit or long enough not to be a name typed in capitals. `testing/drivers.ts`
 * repeats it.
 */
const SLACK_ID = /^[UWCGD](?=.*\d|.{8})[A-Z0-9]+$/;

/** Slack's default `min_query_length` for an `external_select`. */
const DEFAULT_MIN_QUERY_LENGTH = 3;
/** How long typing must pause before an `external_select` asks the app for options. */
const SUGGESTION_DEBOUNCE_MS = 250;

export function Select({ element, blockId }: ElementProps<SelectElement>) {
  const { setValue, dispatch, resolvers, loadOptions, emoji, surface } = useBlockKitConfig();
  // Independent of the multi-select bump below.
  const sizeClass = useMediumField() ? " sbk-select--medium" : "";
  const { ask, closed, dialog, echo } = useConfirm(element.confirm);
  const { source, multi } = parseType(element.type);
  const actionId = element.action_id ?? "";

  const [items, setItems] = useState<Item[]>(() => initialItems(element, source, multi));
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const invalid = useInvalidProps();
  const disabled = useDisabled();
  // As it is now, for what goes on after a confirm dialog.
  const isDisabled = useRef(disabled);
  isDisabled.current = disabled;
  const required = useRequiredProps();
  const listRef = useRef<HTMLDivElement>(null);

  // An `external_select` with an `onOptions` handler asks the app for options (a
  // `block_suggestion` request) once the query reaches `min_query_length`, as Slack does.
  const remote = source === "external" && loadOptions !== undefined;
  const minQueryLength = element.min_query_length ?? DEFAULT_MIN_QUERY_LENGTH;
  const [remoteGroups, setRemoteGroups] = useState<OptionGroupView[] | undefined>();
  const [loading, setLoading] = useState(false);
  // The query `remoteGroups` answers. Until the next answer the list shows the rows of the last one,
  // which a key doesn't pick from.
  const [answered, setAnswered] = useState<string | undefined>();
  const outdated = remote && (loading || answered !== query);

  useEffect(() => {
    if (!open || !remote || !loadOptions) return;
    if (query.length < minQueryLength) {
      setRemoteGroups(undefined);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(
      async () => {
        try {
          const response = await loadOptions(actionId, blockId, query);
          if (!cancelled) setRemoteGroups(responseGroups(response));
        } catch {
          if (!cancelled) setRemoteGroups([]);
        } finally {
          if (!cancelled) {
            setAnswered(query);
            setLoading(false);
          }
        }
      },
      query ? SUGGESTION_DEBOUNCE_MS : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, remote, loadOptions, query, minQueryLength, actionId, blockId]);

  // The app's directory for a users/conversations/channels select (`resolvers.directory`), the rows
  // Slack lists from the workspace.
  const listed =
    source === "users" || source === "conversations" || source === "channels"
      ? resolvers.directory?.(source)
      : undefined;
  const entries: DirectoryEntry[] = (listed ?? []).filter(
    (e) => source !== "conversations" || matchesConversationFilter(e, element.filter),
  );
  const entryById = new Map(entries.map((e) => [e.id, e]));

  const resolveLabel = (id: string): string => {
    const known = entryById.get(id);
    if (known) return known.name;
    const resolver =
      source === "users"
        ? resolvers.user
        : source === "channels" || source === "conversations"
          ? resolvers.channel
          : undefined;
    return resolver?.(id) ?? id;
  };

  /**
   * Whether typed text nothing in the list matches is taken as an ID. With a directory it may be a
   * misspelled name, so it has to be a listed one or look like Slack's; without, there are no names
   * to search for.
   */
  const isTypedId = (typed: string) => !listed || entryById.has(typed) || SLACK_ID.test(typed);

  /** Slack's own Builder preview can't resolve a fabricated id against the real directory, and
   * never shows the raw id: a channel becomes a "Private channel" pill, a user a name bar, and
   * a conversation stays blank. */
  const isUnresolved = ({ id, label }: { id: string; label?: string }) =>
    !label &&
    (source === "users" || source === "channels" || source === "conversations") &&
    resolveLabel(id) === id;

  // As a mention (UserMention.tsx): without a `resolvers.user` the lookup counts as pending, and the
  // person is Slack's grey skeleton (`c-missing_text--unknown`). With one, they don't exist: an empty
  // outline with nothing in the avatar's place (`c-missing_text--non-existent`).
  const missingUser = resolvers.user ? " sbk-select__skeleton--missing" : "";

  const privateChannel = (className: string) => (
    <span className={className}>
      <ChannelHashIcon className="sbk-select__channel-hash" />
      <span className="sbk-select__entity-text">
        <span className="sbk-select__missing-channel">
          <LockIcon />
          Private channel
        </span>
      </span>
    </span>
  );

  const unresolvedValue = (id: string) =>
    source === "channels" ? (
      privateChannel("sbk-select__value sbk-select__entity")
    ) : source === "users" ? (
      // An image named by the ID, so a row or button holding it is named by it too.
      <span
        className={`sbk-select__value sbk-select__skeleton${missingUser}`}
        role="img"
        aria-label={id}
      >
        <span className="sbk-select__skeleton-avatar" />
        <span className="sbk-select__skeleton-name" />
      </span>
    ) : (
      <span className="sbk-select__value" role="img" aria-label={id} />
    );

  useClientLayoutEffect(() => {
    if (items.length > 0) {
      setValue(blockId, actionId, buildState());
    }
    // Only on mount: report the initial value, exactly like Slack does when the surface loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function buildState() {
    return { type: element.type, ...buildStateFor(items) };
  }

  async function commit(next: Item[]) {
    setItems(next);
    const fields = buildStateFor(next);
    setValue(blockId, actionId, { type: element.type, ...fields });
    dispatch({
      type: element.type,
      action_id: actionId,
      block_id: blockId,
      ...fields,
      ...echoed(),
    });
  }

  /**
   * What Slack echoes back in the action besides the value. A static select sends its placeholder
   * and its initial_option or initial_options; a users, conversations or channels select sends its
   * initial_user, initial_conversations and so on, and no placeholder.
   */
  function echoed() {
    if (source === "users" || source === "conversations" || source === "channels") {
      const one = { users: "user", conversations: "conversation", channels: "channel" }[source];
      const key = `initial_${one}${multi ? "s" : ""}`;
      const initial = element[key as keyof SelectElement];
      return { ...(initial === undefined ? {} : { [key]: initial }), ...echo };
    }
    return {
      ...(!multi && element.initial_option ? { initial_option: element.initial_option } : {}),
      ...(multi && element.initial_options ? { initial_options: element.initial_options } : {}),
      ...(element.placeholder ? { placeholder: element.placeholder } : {}),
      ...echo,
    };
  }

  function buildStateFor(next: Item[]) {
    const field = fieldName(source, multi);
    const first = next[0];
    const value = multi
      ? next.map((i) => itemToPayload(source, i))
      : first
        ? itemToPayload(source, first)
        : undefined;
    return { [field]: value };
  }

  /** The chip marked in the field: see `chipKey`. */
  const [markedId, setMarkedId] = useState<string>();
  /** The chip that went last, for the status a screen reader hears. */
  const [removed, setRemoved] = useState<{ id: string; name: string }>();
  const full = !!element.max_selected_items && items.length >= element.max_selected_items;

  /** The answer of the confirm dialog, if there is one. The field has the focus and its open list again. */
  async function askFirst() {
    if (!asksOverField) return ask();
    // The dialog hands the focus back to a field that had it, which opens its list.
    const confirmed = await ask();
    await closed();
    const input = combo.inputRef.current;
    if (input && !isDisabled.current) {
      input.focus();
      // Drawn before the action is sent: the app may open a modal for it, which takes the focus and
      // closes the list.
      flushSync(() => {
        if (input.getAttribute("aria-expanded") !== "true") combo.openAsClicked();
      });
    }
    return confirmed;
  }

  async function selectItem(item: Item) {
    if (multi && (full || items.some((i) => i.id === item.id))) return;
    if (element.confirm) {
      // The list makes way for the dialog (extra/actions/select-confirm@pick-asks).
      setOpen(false);
      setQuery("");
    }
    if (!(await askFirst())) return;
    if (multi) {
      setRemoved(undefined);
      await commit([...items, item]);
      setQuery("");
    } else {
      await commit([item]);
      setOpen(false);
      setQuery("");
    }
  }

  // A clicked option leaves a multi-select's list open and the focus in its field (`afterPick`). A
  // single static select also keeps the focus, with its ring, where a users, conversations or
  // channels select lets it go (`catalog/actions/all-selects@pick` against
  // `catalog/section/users-select@pick+dark`).
  async function clickItem(item: Item) {
    // A press on a chosen option leaves it chosen and the list open, with no row highlighted
    // (contexts/multi_static_select/modal-input@press-chosen).
    if (fieldTyped && items.some((i) => i.id === item.id)) {
      combo.inputRef.current?.focus();
      combo.clearHighlight();
      return;
    }
    await selectItem(item);
    if (asksOverField) return;
    if (fieldTyped) {
      afterPick(false);
      combo.inputRef.current?.focus();
    } else if (multi) {
      combo.setOpen(false);
      triggerRef.current?.focus();
    } else if (source === "static") {
      (typeable ? combo.inputRef : triggerRef).current?.focus();
    }
  }

  /**
   * What a pick in the field does to its list (Block Kit Builder, 29 December 2026). In a message, and
   * anywhere in a block with `dispatch_action`, the list stays open after any pick, back at its top
   * with the first row gray (`extra/input/multi-select-kinds@enter`, `@tab` and `@click-tab`,
   * `extra/modal/multi-select-dispatch` and the same under `extra/home`). In another block of a
   * modal or App Home a pick with a key closes it, and one with the mouse leaves it open with
   * no row highlighted, so the next Tab moves on (`extra/modal/multi-select-kinds@enter` and
   * `@click-tab`, and the same under `extra/home`), unless the pick was a match of what was typed:
   * then all rows come back with the first one gray (`@click-person`).
   */
  const pickRestarts = surface === "message" || element.__dispatchAction === true;
  function afterPick(byKey: boolean) {
    if (pickRestarts) combo.restart();
    else if (byKey) combo.setOpen(false);
    else if (query) combo.restart();
    else combo.clearHighlight();
  }

  const nameOf = (item: Item) => item.label || resolveLabel(item.id);

  async function removeItem(id: string, byTyping = false) {
    const rest = items.filter((i) => i.id !== id);
    const item = items.find((i) => i.id === id);
    const remove = () => {
      setRemoved(item && { id, name: nameOf(item) });
      return commit(rest);
    };
    if (!element.confirm) return remove();
    // What's typed over a marked chip stays, in the list it filters, under the dialog
    // (extra/actions/clear-confirm@mark-typed).
    if (!byTyping) {
      setOpen(false);
      setQuery("");
    }
    if (await askFirst()) await remove();
  }

  // In Slack's empty field the first Backspace or ArrowLeft only closes the list and marks the last
  // chip (extra/actions/clear-confirm@backspace-marks). ArrowLeft then marks the one before it, until
  // there is none (@mark-stays), and ArrowRight marks none (@mark-moves). Backspace, Delete or a typed
  // character takes the marked chip, as it would a selection (@backspace-yes, @mark-delete,
  // @mark-typed). It stays marked through ArrowDown, Escape (@mark-stays) and a pick
  // (contexts/multi_static_select/modal-input@mark-pick), until the focus leaves the field: also for a
  // confirm dialog.
  const marked = items.findIndex((i) => i.id === markedId);
  const removeMarked = (byTyping = false) => {
    setMarkedId(undefined);
    if (marked >= 0) void removeItem(items[marked]!.id, byTyping);
  };
  // Ours: Slack's mark is only a color, and a chip goes without a word.
  const chipStatus =
    marked >= 0
      ? `${nameOf(items[marked]!)} marked, press Backspace to remove`
      : removed && `${removed.name} removed`;
  /** Whether the key was one for the chips. */
  function chipKey(e: KeyboardEvent<HTMLInputElement>) {
    if (query !== "" || items.length === 0 || disabled || isComposing(e)) return false;
    if (e.key === "ArrowRight" && marked >= 0 && !isShortcut(e)) {
      setMarkedId(undefined);
      return true;
    }
    const removes = e.key === "Backspace" || (e.key === "Delete" && marked >= 0);
    if (!removes && (e.key !== "ArrowLeft" || isShortcut(e))) return false;
    // Holding the key to empty the field stops there.
    if (removes && e.repeat) return true;
    if (removes && marked >= 0) removeMarked();
    else {
      combo.setOpen(false);
      setRemoved(undefined);
      setMarkedId(items[(marked < 0 ? items.length : marked) - 1]?.id);
    }
    return true;
  }

  const matches = (o: PlainTextOption) => matchesQuery(o.text.text, query);
  const filteredOptions = source === "static" ? allOptions(element).filter(matches) : [];

  // Visible static options, grouped as rendered, plus a flat list for keyboard navigation.
  const directoryOptions: PlainTextOption[] = entries
    .filter((e) => entryMatches(e, query))
    .map((e) => ({ text: { type: "plain_text", text: e.name }, value: e.id }));
  // A chosen conversation, channel or person the directory doesn't list: Slack fetches it and lists
  // it first, selected, drawn as the field draws it (blank, a "Private channel" pill, a skeleton).
  const chosen = !multi && entries.length > 0 && !query ? items[0] : undefined;
  const pinned = chosen && !entryById.has(chosen.id) ? chosen : undefined;
  if (pinned) {
    directoryOptions.unshift({
      text: { type: "plain_text", text: pinned.label || resolveLabel(pinned.id) },
      value: pinned.id,
    });
  }
  const visibleGroups: OptionGroupView[] = remote
    ? (remoteGroups ?? [])
    : source !== "static"
      ? directoryOptions.length > 0 || entries.length > 0
        ? [{ options: directoryOptions }]
        : []
      : element.option_groups
        ? objectsIn<OptionGroup>(element.option_groups)
            .map((group) => ({
              label: asString(asObject(group.label)?.text),
              options: optionsIn(group.options).filter(matches),
            }))
            // A group with nothing left to offer loses its header too.
            .filter((group) => group.options.length > 0)
        : [{ options: filteredOptions }];
  const flatOptions = visibleGroups.flatMap((g) => g.options);
  // A click opens Slack's list on its first or chosen row, highlighted, with option groups or
  // without (extra/payloads/selects@open, extra/fidelity/static-select/mixed@open).
  const isSelected = (option: PlainTextOption) =>
    items.some((i) => i.id === (option.value ?? option.text.text));

  const showSearchOnly = source !== "static"; // external/users/conversations/channels have no local directory
  // Slack's single static and external selects are typed into (`c-select_input`): the field filters
  // the options or searches the app, so there's no search box in the menu. The others open from a
  // button.
  // Slack's single users, conversations and channels selects are typed into the same way. Block
  // Kit Builder drew the single static select as a button (`c-select_button`) from 9 to 15 October
  // 2026, and as this typed-into field before and since.
  // With `show_search_input: false` a static one is such a button after all
  // (`extra/fidelity/static-select/no-search`).
  const buttonSelect = !multi && source === "static" && element.show_search_input === false;
  const typeable = !multi && !buttonSelect;
  // As a section accessory, Slack's multi-selects are a small button (the placeholder, then
  // "N selected") that opens a selection dialog and sends once, on Confirm. Measured for static,
  // users and conversations selects; channels follow conversations, and the external one keeps its
  // list until Slack's is measured.
  const inAccessory = useContext(SectionAccessoryContext);
  const inInputBlock = useInInputBlock();
  // In an input block Slack names the field by the block's label, not its placeholder
  // (contexts/*_select/modal-input@submit); the chosen option stays the field's value.
  const labelId = useInputLabelId();
  const fieldId = useInputFieldId();
  const labelled = <T extends object>(props: T) =>
    labelId ? { ...props, "aria-label": undefined, "aria-labelledby": labelId } : props;
  const dialogMode = inAccessory && multi && source !== "external";
  // Slack's multi-selects are typed into in their field (`c-multi_select_input`, a combobox), after
  // the chips: there's no search box in the list, however many options it has
  // (`extra/fidelity/multi-external-select/open@open`,
  // `extra/fidelity/multi-static-select/many-items@open`). Its users, conversations and channels
  // multi-selects are the same field (`contexts/multi_users_select/modal-input`,
  // `extra/fidelity/multi-channels-select/empty`).
  const fieldTyped = multi && !inAccessory;
  /**
   * Whether a confirm dialog comes between the field and a pick or a removal. Either answer leaves
   * Slack's focus on the field, with the list open (extra/actions/clear-confirm@backspace-twice,
   * @backspace-yes, @pick-yes and @pick-no).
   */
  const asksOverField = fieldTyped && !!element.confirm;
  const directory = source === "users" || source === "conversations" || source === "channels";
  /** An item as a dialog option: a directory id becomes an option labelled as it's shown. */
  const itemToOption = (item: Item): PlainTextOption =>
    item.option ?? {
      text: { type: "plain_text", text: item.label || resolveLabel(item.id) },
      value: item.id,
    };
  const [dialogOpen, setDialogOpen] = useState(false);
  /** Closes the selection dialog and hands the focus back to its button. */
  const closeDialog = () => {
    setDialogOpen(false);
    triggerRef.current?.focus();
  };
  useCloseWhenDisabled(() => {
    if (dialogOpen) closeDialog();
  });
  /** The picks the selection dialog opened with, which its Cancel goes back to. */
  const openedWith = useRef<Item[]>([]);

  // Slack's static select without a placeholder reads "Pick an option" (Block Kit Builder,
  // `extra/modal/form@open`); the other selects' defaults aren't recorded yet.
  const placeholder =
    asString(element.placeholder?.text) ??
    (source === "static" && !multi ? "Pick an option" : "Select an item");
  // Slack shows an emoji typed in it as the character, and names the field and its list by the
  // shortcode (extra/actions/typed-emoji@open).
  const spokenPlaceholder = shortcodeText(element.placeholder) ?? placeholder;

  /** Set by a press on a multi-select's field with its list open, whose click closes the list. */
  const pressCloses = useRef(false);
  /** The row a letter opens the list of a select without search on. */
  const openedAt = useRef<number>(undefined);
  const combo = useCombobox({
    open,
    onOpenChange: setOpen,
    query,
    onQueryChange: setQuery,
    count: flatOptions.length,
    // Slack's typed-into select opens on its first row even with an option chosen (Block Kit
    // Builder, `extra/modal/form@open`); the chosen one is marked with a check instead. So does its
    // multi-select field, by a click or a key
    // (`extra/fidelity/multi-static-select/second-picked@down` and `@escape-down`).
    initialIndex:
      typeable || fieldTyped
        ? 0
        : (openedAt.current ?? Math.max(0, flatOptions.findIndex(isSelected))),
    // Opened with a click, Slack's multi-select grays a row and shows its Enter key
    // (`catalog/input/multi-static-select@open`). An arrow key opens any select on the blue highlight
    // (`contexts/multi_static_select/modal-input@escape-down`, `contexts/static_select/actions@escape-down`),
    // also one that was never clicked (`catalog/actions/all-selects@tab-down`). With text left in a
    // single select it's the gray one, as while typing (`contexts/static_select/actions@typed-escape-down`).
    clickedTyped: multi,
    keyOpenTyped: !multi && query.trim() !== "",
    // Opened on a chosen option, Slack's first arrow key moves on from it (Block Kit Builder). Its
    // multi-select field's stays on the gray first row, also with picks
    // (`extra/fidelity/multi-static-select/second-picked@down` and `@leave`).
    holdFirstArrow: fieldTyped || flatOptions.findIndex(isSelected) < 0 || query.trim() !== "",
    onChoose: async (i) => {
      const option = flatOptions[i];
      // Enter on an option the field already has leaves it picked, and the list open.
      if (!option || outdated || (fieldTyped && isSelected(option))) return;
      await selectItem(optionToItem(option));
      if (asksOverField) return;
      // An accessory's external select keeps its list open until Slack's is measured.
      if (fieldTyped) afterPick(true);
      else if (multi) combo.clearHighlight();
    },
    // No live directory to search against: typing an id/value and pressing Enter selects it
    // directly, our approximation for external/users/conversations/channels selects. While the
    // list has a match, what's typed is a search, though no row is highlighted (an arrow key went
    // past the last one).
    onSubmitQuery: async (typed) => {
      if (showSearchOnly && !remote && flatOptions.length === 0 && isTypedId(typed)) {
        await selectItem({ id: typed, label: resolveLabel(typed) });
        if (fieldTyped && !asksOverField) afterPick(true);
      }
    },
    listRef,
    returnFocusRef: typeable || fieldTyped ? undefined : triggerRef,
    keepQuery: typeable,
    keepQueryOnEscape: fieldTyped,
    // Tab picks the match of what's typed, or the row the arrow keys or the mouse highlighted, and
    // stays in the field (`contexts/multi_static_select/modal-input@typed-tab`, `@arrow-tab` and
    // `@pointed-tab`), and so does the gray first row the list opened on (`@clicked-tab`), as in
    // the selection dialog. A list still waiting for its options lets Tab move on. So does a
    // gray row that's already picked, as after a pick that leaves the list open: Slack's
    // Tab stays there until Escape (`extra/input/multi-select-kinds@tab`), which would trap the
    // keyboard. So does a field with `max_selected_items` reached, though in Block Kit Builder Tab adds an
    // item past that limit there, without sending an action (24 December 2026).
    tabPicks: (i) =>
      fieldTyped && !full && !outdated && !!flatOptions[i] && !isSelected(flatOptions[i]),
    tabPickCloses: !pickRestarts,
    leaveGraysFirst: fieldTyped,
    // The button's list opens on the blue highlight, however it's opened.
    typedHighlight: !buttonSelect,
    chosenAsPlaceholder: !typeable,
  });
  const buttonKeys = useButtonSelectKeys({
    open,
    labels: flatOptions.map((option) => option.text.text),
    combo,
    asks: Boolean(element.confirm),
    openAt: (index) => {
      openedAt.current = index;
      setOpen(true);
    },
    onPick: (index) => {
      const option = flatOptions[index];
      if (option) selectItem(optionToItem(option));
    },
  });
  useFocusOnLoad<HTMLElement>(
    element as { focus_on_load?: boolean },
    typeable || fieldTyped ? combo.inputRef : triggerRef,
  );

  const closedLabel = multi
    ? undefined
    : items[0]
      ? items[0].label || resolveLabel(items[0].id)
      : undefined;

  // What the list says when it has no rows to offer: Slack's minimum-query hint for a search that
  // hasn't started, else "Nothing could be found."
  const searchesApp = source === "external";
  const belowMinimum = searchesApp && minQueryLength > 0 && query.length < minQueryLength;
  const emptyMessage = belowMinimum
    ? `Type a minimum of ${minQueryLength} characters to see options.`
    : !loading && flatOptions.length === 0 && (!remote || remoteGroups !== undefined)
      ? "nothing"
      : undefined;
  // In an input block, Slack's multi-select and typed-into single select lists are 22px wider than
  // the field and start 12px left.
  const wideList = (multi || typeable || buttonSelect) && inInputBlock;

  const menu = open && (
    <Popover
      anchorRef={rootRef}
      // It stays under a confirm dialog that opens over it (extra/actions/clear-confirm@mark-typed).
      staysOnPress={!!dialog}
      onDismiss={() => combo.setOpen(false)}
      // With a list open, Slack's press on another select only closes it, and the focus stays
      // (`extra/payloads/selects@outside-click`). Its calendar lets the press through
      // (`contexts/datetimepicker/actions@keyboard`); for other controls it isn't recorded.
      absorbs=".sbk-select__control"
      offsetX={!multi || wideList ? -12 : 0}
      gap={MENU_GAP}
    >
      <div
        className={`sbk-select__menu${multi ? "" : " sbk-select__menu--typeable"}${buttonSelect ? " sbk-select__menu--button" : ""}${wideList ? " sbk-select__menu--wide" : ""}`}
        {...combo.listProps({
          label: !multi && labelId ? "Options" : spokenPlaceholder,
          multi,
        })}
        ref={listRef}
        // A press on a row leaves focus in the field that's typed into, so it doesn't reopen.
        onMouseDown={fieldTyped ? (e) => e.preventDefault() : undefined}
      >
        {multi &&
          !fieldTyped &&
          ((showSearchOnly && entries.length === 0) ||
            (entries.length > 0 ? entries.length : allOptions(element).length) > 8) && (
            <div className="sbk-select__search">
              <SearchIcon />
              <input
                autoFocus
                className="sbk-select__search-input"
                placeholder={
                  source === "static" || source === "external"
                    ? "Search options"
                    : `Search ${source}`
                }
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          )}
        {!belowMinimum &&
          (() => {
            let index = 0;
            return visibleGroups.map((group, gi) => {
              const rows = group.options.map((option) => {
                const i = index++;
                return (
                  <SelectOption
                    key={asString(option.value) ?? i}
                    option={option}
                    entry={option.value !== undefined ? entryById.get(option.value) : undefined}
                    content={
                      pinned && option.value === pinned.id && isUnresolved(pinned)
                        ? unresolvedValue(pinned.id)
                        : undefined
                    }
                    selected={isSelected(option)}
                    check={isSelected(option)}
                    typed={combo.typed && combo.active === i}
                    onSelect={() => clickItem(optionToItem(option))}
                    navProps={combo.optionProps(i)}
                  />
                );
              });
              return group.label === undefined ? (
                rows
              ) : (
                <div className="sbk-select__group" key={gi}>
                  {gi > 0 && <div className="sbk-select__divider" role="separator" />}
                  <div className="sbk-select__group-label">
                    <span dir="auto">{drawLines(trimBreaks(group.label), (line) => line)}</span>
                  </div>
                  {rows}
                </div>
              );
            });
          })()}
        {remote && loading && !belowMinimum && <div className="sbk-select__status">Loading…</div>}
        {emptyMessage && (
          <div
            className="sbk-select__option sbk-select__option--disabled"
            role="option"
            aria-disabled="true"
            aria-selected="false"
            aria-setsize={1}
            aria-posinset={1}
          >
            {/* Slack's `no-results-message`, the same text for both. */}
            <span className="sbk-select__no-results">
              {emptyMessage === "nothing" ? "😕 Nothing could be found." : emptyMessage}
            </span>
          </div>
        )}
        {combo.listRoom}
      </div>
    </Popover>
  );

  /** A chosen item as its chip draws it, in the field and in the dialog. */
  const chipLabel = (item: Item) => {
    if (isUnresolved(item)) {
      // The dialog draws a conversation it can't resolve as a channel, never its ID
      // (extra/fidelity/multi-conversations-select/initial-value@dialog).
      if (source === "channels" || (source === "conversations" && dialogMode))
        return privateChannel("sbk-select__chip-label sbk-select__chip-entity");
      // A person it can't resolve is a name bar in its chip too, never its ID
      // (extra/fidelity/multi-users-select/initial-value).
      if (source === "users")
        return (
          <span
            className={`sbk-select__chip-label sbk-select__chip-label--member sbk-select__chip-skeleton${missingUser}`}
            role="img"
            aria-label={item.id}
          >
            <span className="sbk-select__chip-skeleton-avatar" />
            <span className="sbk-select__chip-text">
              <span className="sbk-select__chip-skeleton-name" />
            </span>
          </span>
        );
    }
    const entry = entryById.get(item.id);
    if (entry) return <ChipEntity entry={entry} />;
    return (
      <span className="sbk-select__chip-label">
        <span className="sbk-select__chip-text">
          <span>{item.label || resolveLabel(item.id)}</span>
        </span>
      </span>
    );
  };

  const chips = items.map((item) => (
    <span
      className={`sbk-select__chip${item.id === markedId ? " sbk-select__chip--marked" : ""}`}
      key={item.id}
    >
      {chipLabel(item)}
      {!disabled && (
        <span
          className="sbk-select__chip-remove"
          role="button"
          tabIndex={0}
          aria-label={`Remove ${nameOf(item)}`}
          onClick={(e) => {
            e.stopPropagation();
            removeItem(item.id);
          }}
          // A role="button" span only gets clicks from the pointer; Enter and Space
          // remove the chip too, and stop there so the select doesn't open.
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== " ") return;
            e.preventDefault();
            e.stopPropagation();
            removeItem(item.id);
          }}
        >
          <CloseIcon />
        </span>
      )}
    </span>
  ));

  if (dialogMode) {
    // A directory item keeps no label, so it's resolved wherever it's shown.
    const toItem = (o: PlainTextOption): Item =>
      directory ? { id: o.value ?? o.text.text, label: "" } : optionToItem(o);
    return (
      <div className={`sbk-select sbk-select--multi${sizeClass}`} ref={rootRef}>
        <button
          ref={triggerRef}
          type="button"
          className="sbk-select__control"
          onClick={() => {
            openedWith.current = items;
            setDialogOpen(true);
          }}
          aria-haspopup="dialog"
          aria-expanded={dialogOpen}
          {...invalid}
          {...disabled}
        >
          <span className="sbk-select__placeholder">
            <span dir="auto">
              {items.length > 0
                ? `${items.length} selected`
                : truncate(placeholder, DIALOG_TRIGGER_MAX)}
            </span>
          </span>
        </button>
        {dialogOpen && (
          <SelectDialog
            options={
              directory
                ? entries.map((e) => ({ text: { type: "plain_text", text: e.name }, value: e.id }))
                : allOptions(element)
            }
            initial={items.map(itemToOption)}
            placeholder={placeholder}
            spokenPlaceholder={spokenPlaceholder}
            matches={(option, typed) => {
              const entry = option.value === undefined ? undefined : entryById.get(option.value);
              return entry ? entryMatches(entry, typed) : matchesQuery(option.text.text, typed);
            }}
            addTyped={
              directory
                ? (typed) =>
                    isTypedId(typed)
                      ? itemToOption({ id: typed, label: resolveLabel(typed) })
                      : undefined
                : undefined
            }
            rowLabel={(option) => {
              const entry = option.value === undefined ? undefined : entryById.get(option.value);
              return entry && <DirectoryRow entry={entry} />;
            }}
            chipLabel={(option) => chipLabel(toItem(option))}
            // As in the Slack client: the button shows the picks at once, Escape and the close
            // button keep them unsent, Cancel goes back to what the dialog opened with.
            onChange={(selected) => setItems(selected.map(toItem))}
            onClose={closeDialog}
            onCancel={() => {
              setItems(openedWith.current);
              closeDialog();
            }}
            confirm={element.confirm}
            onConfirm={(selected) => {
              closeDialog();
              void commit(selected.map(toItem));
            }}
          />
        )}
        {dialog}
      </div>
    );
  }

  if (typeable) {
    const unresolved = items[0] !== undefined && isUnresolved(items[0]);
    const display = unresolved ? undefined : closedLabel;
    // Slack keeps the chosen option in the input but draws it in a layer over the field
    // (`c-select_input__content`), hiding the input's own text, until the list opens for typing.
    // An ID it can't resolve shows its "Private channel" pill or name bar there instead, and
    // a person or channel the directory lists shows as its list row does (`more-selects@pick`).
    const overlay = (display !== undefined || unresolved) && !open && !query;
    const chosenEntry = items[0] ? entryById.get(items[0].id) : undefined;
    return (
      <div className={`sbk-select sbk-select--typeable${sizeClass}`} ref={rootRef}>
        {/* A label, so a press on the chevron or padding lands in the input as on Slack's field. */}
        <label className="sbk-select__control">
          <input
            id={fieldId}
            {...labelled(combo.inputProps(display, placeholder, spokenPlaceholder))}
            // Behind the skeleton or pill, the input holds the ID, so a screen reader hears that a
            // value is chosen and which; its text is transparent, and it's never the placeholder.
            {...(unresolved && overlay && items[0] ? { value: items[0].id } : {})}
            {...required}
            {...invalid}
            {...disabled}
            className={`sbk-select__input${overlay ? " sbk-select__input--behind" : ""}`}
          />
          <ChevronDownIcon className="sbk-select__chevron" />
          {overlay && (
            <span className="sbk-select__content" aria-hidden="true">
              {unresolved && items[0] ? (
                unresolvedValue(items[0].id)
              ) : chosenEntry ? (
                <span
                  className={`sbk-select__content-text sbk-select__content-entity${source === "channels" ? " sbk-select__content-entity--channel" : ""}`}
                >
                  <DirectoryRow entry={chosenEntry} />
                </span>
              ) : (
                <span className="sbk-select__content-text">
                  <span dir="auto">{display}</span>
                </span>
              )}
            </span>
          )}
        </label>
        {menu}
        {dialog}
      </div>
    );
  }

  const maxInfo = element.max_selected_items && (
    <p className="sbk-select__max-info">
      {`You can select up to ${element.max_selected_items} ${element.max_selected_items === 1 ? "item" : "items"}.`}
    </p>
  );

  if (fieldTyped) {
    const inputProps = combo.inputProps(undefined, "", spokenPlaceholder);
    return (
      <div
        className={`sbk-select sbk-select--multi sbk-select--field-typed${items.length > 0 ? " sbk-select--chips" : ""}${sizeClass}`}
        ref={rootRef}
      >
        {maxInfo}
        {/* Always there: a screen reader only hears a status change in an element it knows. */}
        <span className="sbk-visually-hidden" role="status">
          {/* A new text node for each chip, or a second one of the same name would go unheard. */}
          <Fragment key={removed?.id}>{chipStatus}</Fragment>
        </span>
        {/* A press anywhere in the field but on a chip's "x" lands in the input, as on Slack's. */}
        <div
          className="sbk-select__control"
          onMouseDown={(e) => {
            setMarkedId(undefined);
            const at = e.target as Element;
            const input = combo.inputRef.current;
            if (!input || at.closest(".sbk-select__chip-remove")) return;
            // A press on the field closes its open list, and the next one opens it again
            // (`extra/input/multi-select-kinds@click-elsewhere`). With text in it, the press places
            // the caret.
            const closes = open && query === "" && e.button === 0;
            // The browser gives the input itself the focus next, and then its click.
            if (at === input) {
              pressCloses.current = closes;
              return;
            }
            e.preventDefault();
            input.focus();
            if (closes) combo.setOpen(false);
            else combo.openAsClicked();
          }}
        >
          <span className="sbk-select__chips">
            {chips}
            <span className="sbk-select__typed">
              <input
                {...labelled(inputProps)}
                {...invalid}
                // Slack's multi-select field says it's enabled (`aria-disabled="false"`), in every
                // behaviour recording of one (contexts/multi_static_select/modal-input).
                aria-disabled={false}
                {...disabled}
                className="sbk-select__input"
                onClick={() => {
                  // Escape may have closed it since, if the press was let go elsewhere.
                  if (pressCloses.current && open) combo.setOpen(false);
                  else inputProps.onClick();
                  pressCloses.current = false;
                }}
                onKeyDown={(e) => {
                  // On its closed list Slack's ArrowUp does nothing, where a single select's opens it
                  // (contexts/multi_static_select/modal-input@arrow-up).
                  if (e.key === "ArrowUp" && !open) return;
                  if (!chipKey(e)) combo.onKeyDown(e);
                }}
                onChange={(e) => {
                  inputProps.onChange(e);
                  // A dialog would break off the composition of an input method.
                  const { isComposing: composes } = e.nativeEvent as InputEvent;
                  if (e.target.value && !composes) removeMarked(true);
                }}
                onCompositionEnd={(e) => {
                  if (e.currentTarget.value) removeMarked(true);
                }}
                // Focus arriving from outside, by a press or with Tab, opens the list on a gray first
                // row (`catalog/input/multi-users-select@focus-field-1`).
                onFocus={(e) => {
                  const from = e.relatedTarget as Element | null;
                  if (disabled || !inInputBlock || open || dialog) return;
                  if (from && (rootRef.current?.contains(from) || from.closest(".sbk-popover")))
                    return;
                  combo.openAsClicked();
                }}
                // What Escape left in the field goes once the focus does
                // (`contexts/multi_static_select/modal-input@typed-escape-tab`).
                onBlur={(e) => {
                  setMarkedId(undefined);
                  // Switching to another window leaves the field the document's active element.
                  const input = e.currentTarget;
                  if (!open && input.ownerDocument.activeElement !== input) setQuery("");
                }}
              />
              {/* Slack draws the placeholder as text laid over the empty field, not the input's own. */}
              {items.length === 0 && !query && (
                <span className="sbk-select__placeholder" aria-hidden="true">
                  {placeholder}
                </span>
              )}
            </span>
          </span>
          <ChevronDownIcon className="sbk-select__chevron" />
        </div>
        {menu}
        {dialog}
      </div>
    );
  }

  if (buttonSelect) {
    const chosen = items[0]?.option;
    return (
      <div className={`sbk-select sbk-select--button${sizeClass}`} ref={rootRef}>
        <button
          ref={triggerRef}
          id={fieldId}
          type="button"
          className="sbk-select__control"
          onClick={(e) => {
            // Safari doesn't focus a clicked button, and the arrow keys go to what has the focus.
            e.currentTarget.focus();
            openedAt.current = undefined;
            combo.toggleFromTrigger(e);
          }}
          {...buttonKeys}
          role="combobox"
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={open ? combo.listId : undefined}
          aria-activedescendant={
            open && combo.active >= 0 ? combo.optionId(combo.active) : undefined
          }
          {...labelled({ "aria-label": spokenPlaceholder })}
          {...required}
          {...invalid}
          {...disabled}
        >
          <span className="sbk-select__value">
            {chosen ? (
              <span className="sbk-select__chosen">
                <OptionLabel option={chosen} />
              </span>
            ) : (
              `--${characterText(element.placeholder, emoji.custom) ?? placeholder}--`
            )}
          </span>
          <ChevronDownIcon className="sbk-select__chevron" />
        </button>
        {menu}
        {dialog}
      </div>
    );
  }

  return (
    <div
      className={`sbk-select${multi ? " sbk-select--multi" : ""}${multi && items.length > 0 ? " sbk-select--chips" : ""}${sizeClass}`}
      ref={rootRef}
      onKeyDown={combo.onKeyDown}
    >
      {multi && maxInfo}
      <button
        ref={triggerRef}
        type="button"
        className="sbk-select__control"
        onClick={combo.toggleFromTrigger}
        aria-haspopup="listbox"
        aria-expanded={open}
        {...invalid}
        {...disabled}
      >
        {multi ? (
          items.length > 0 ? (
            <span className="sbk-select__chips">{chips}</span>
          ) : (
            <span className="sbk-select__placeholder">{placeholder}</span>
          )
        ) : closedLabel ? (
          items[0] && isUnresolved(items[0]) ? (
            unresolvedValue(items[0].id)
          ) : (
            <span className="sbk-select__value">
              <span dir="auto">{closedLabel}</span>
            </span>
          )
        ) : (
          <span className="sbk-select__placeholder">{placeholder}</span>
        )}
        <ChevronDownIcon className="sbk-select__chevron" />
      </button>
      {menu}
      {dialog}
    </div>
  );
}

/** The small "z" a snoozed person's icon shows in its cut-away top-right quarter. */
const SNOOZE_Z = (
  <g stroke="currentColor">
    <path d="M11.25 4.25H14.75M11.25 8.25H14.75" strokeWidth="1.5" strokeLinecap="round" />
    <path d="M14 5L11.6 8" strokeWidth="1.5" />
  </g>
);

/**
 * The presence icon after a person's name, in a 20-unit box: an active person's dot, an away
 * person's ring, either with a quarter cut away for a small "z" while notifications are snoozed, and
 * Slackbot's heart. Our own drawings at the size of Slack's: 9 units across, the ring 1.5 thick, the
 * "z" 5 by 5.5 with 1.5 between it and the dot
 * (`contexts/users_select/accessory@open`, `contexts/conversations_select/accessory@open`,
 * `catalog/section/users-select@pick`, `extra/fidelity/users-select/long-content@pick`).
 */
const PRESENCE: Record<
  NonNullable<Extract<DirectoryEntry, { type: "user" }>["presence"]>,
  { label: string; away?: boolean; shape: ReactNode }
> = {
  active: { label: "Active", shape: <circle cx="10" cy="10" r="4.5" fill="currentColor" /> },
  away: {
    label: "Away",
    away: true,
    shape: <circle cx="10" cy="10" r="3.75" stroke="currentColor" strokeWidth="1.5" />,
  },
  snoozed: {
    label: "Active, notifications snoozed",
    shape: (
      <>
        <path
          d="M10 5.5A4.5 4.5 0 1 0 14.47 10.5H10.5A1.5 1.5 0 0 1 9 9V8.5Q9 7.6 9.5 7T10 5.5Z"
          fill="currentColor"
        />
        {SNOOZE_Z}
      </>
    ),
  },
  away_snoozed: {
    label: "Away, notifications snoozed",
    away: true,
    shape: (
      <>
        <path d="M10 6.25A3.75 3.75 0 1 0 13.75 10" stroke="currentColor" strokeWidth="1.5" />
        {SNOOZE_Z}
      </>
    ),
  },
  slackbot: {
    label: "Active",
    shape: (
      <path
        d="M10 6.6A2.6 2.6 0 0 0 5 7.6Q5 11.3 10 14.4Q15 11.3 15 7.6A2.6 2.6 0 0 0 10 6.6Z"
        fill="currentColor"
      />
    ),
  },
};

/**
 * A channel's icon, 18px: a hash, or a padlock for a private channel. The same drawings as
 * ChannelHashIcon and LockIcon, tuned against Slack's pixels (`catalog/actions/all-selects@open`,
 * `contexts/conversations_select/accessory@open`).
 */
function ChannelIcon({ className, locked }: { className: string; locked?: boolean }) {
  return (
    <svg
      className={className}
      data-icon={locked ? "lock" : "hash"}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      aria-hidden="true"
    >
      {locked ? PADLOCK : CHANNEL_HASH}
    </svg>
  );
}

/** Whether a person's name or full name, or a channel's name, matches what's typed. */
const entryMatches = (entry: DirectoryEntry, query: string) =>
  matchesQuery(entry.name, query) ||
  (entry.type === "user" && entry.realName !== undefined && matchesQuery(entry.realName, query));

/**
 * A person or channel in a directory-backed list, laid out as Slack's `c-member` and
 * `c-small_channel_entity` rows: a 20px avatar or 18px channel icon, 8px apart from the bold name,
 * then the person's "(you)" or badge, presence icon and full name.
 */
function DirectoryRow({ entry }: { entry: DirectoryEntry }) {
  if (entry.type === "channel") {
    return (
      <span className="sbk-select__member sbk-select__member--channel">
        <ChannelIcon className="sbk-select__channel-icon" locked={entry.private} />
        <span className="sbk-select__member-text">
          <span className="sbk-select__member-name">{entry.name}</span>
        </span>
      </span>
    );
  }
  const presence = entry.presence ? PRESENCE[entry.presence] : undefined;
  return (
    <span className="sbk-select__member">
      <span className="sbk-select__avatar">
        {entry.avatarUrl && <img src={imageUrl(entry.avatarUrl)} alt="" />}
      </span>
      <span className="sbk-select__member-text">
        <span className="sbk-select__member-name">
          <strong>
            {entry.name}
            {entry.self && <span className="sbk-select__member-you">(you)</span>}
            {entry.badge && <span className="sbk-select__member-badge">{entry.badge}</span>}
          </strong>
        </span>
        {presence && (
          <svg
            className={`sbk-select__presence${presence.away ? " sbk-select__presence--away" : ""}`}
            viewBox="0 0 20 20"
            fill="none"
            role="img"
            aria-label={presence.label}
          >
            {presence.shape}
          </svg>
        )}
        {entry.realName && <span className="sbk-select__member-secondary">{entry.realName}</span>}
      </span>
    </span>
  );
}

/**
 * A chosen person or channel as Slack's `c-token` draws it: a person's 26px avatar flush with the
 * chip's left edge, 6px before the name in bold (`c-token--member`), or a channel's 18px icon 2px
 * before its name (`c-token_channel`).
 */
function ChipEntity({ entry }: { entry: DirectoryEntry }) {
  if (entry.type === "channel") {
    return (
      <span className="sbk-select__chip-label sbk-select__chip-label--channel">
        <ChannelIcon className="sbk-select__chip-icon" locked={entry.private} />
        <span className="sbk-select__chip-text">
          <span>{entry.name}</span>
        </span>
      </span>
    );
  }
  return (
    <span className="sbk-select__chip-label sbk-select__chip-label--member">
      <span className="sbk-select__chip-avatar">
        {entry.avatarUrl && <img src={imageUrl(entry.avatarUrl)} alt="" />}
      </span>
      <span className="sbk-select__chip-text">
        <strong>
          {entry.name}
          {entry.self && <span className="sbk-select__member-you">(you)</span>}
        </strong>
      </span>
    </span>
  );
}

/** An option's text and description, as a list row and the button of a select without search show it. */
function OptionLabel({ option }: { option: PlainTextOption }) {
  return (
    <>
      <span className="sbk-select__option-text">
        <TextKeepingEmoji text={option.text} />
      </span>
      {option.description && (
        <span className="sbk-select__option-description">
          <TextKeepingEmoji text={option.description} />
        </span>
      )}
    </>
  );
}

function SelectOption({
  option,
  entry,
  content,
  selected,
  check,
  typed,
  onSelect,
  navProps,
}: {
  option: PlainTextOption;
  /** A person or channel from `resolvers.directory`, shown as Slack's member or channel row. */
  entry?: DirectoryEntry;
  /** What to draw in place of the option's text, e.g. an unresolved ID's pill. */
  content?: ReactNode;
  selected: boolean;
  /** A multi-select's chosen option, which Slack ticks. */
  check?: boolean;
  /** The typed highlight, which shows an Enter key to pick it. */
  typed?: boolean;
  onSelect: () => void;
  navProps?: ReturnType<ReturnType<typeof useCombobox>["optionProps"]>;
}) {
  return (
    <div
      className={`sbk-select__option${selected ? " sbk-select__option--selected" : ""}`}
      role="option"
      aria-selected={selected}
      data-typed={typed || undefined}
      onClick={onSelect}
      {...navProps}
    >
      {check && <SelectCheck />}
      <span className="sbk-select__option-label">
        {content !== undefined ? (
          content
        ) : entry ? (
          <DirectoryRow entry={entry} />
        ) : (
          <OptionLabel option={option} />
        )}
      </span>
      {typed && (
        <span className="sbk-select__shortcut" aria-hidden="true">
          <span className="sbk-select__keycap">Enter</span>
        </span>
      )}
    </div>
  );
}
