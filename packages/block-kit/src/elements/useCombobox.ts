import {
  type ChangeEvent,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
  useId,
  useRef,
  useState,
} from "react";
import { useClientLayoutEffect } from "../useClientLayoutEffect";
import { useCloseWhenDisabled } from "./disabled";
import { useUndrawnRows } from "./useUndrawnRows";
import { useMenuNavigation } from "./useMenuNavigation";
import { isComposing } from "./isComposing";
import { isShortcut } from "./isShortcut";

/**
 * The typeable trigger Slack's select and time pickers share (`c-select_input`): a text input with
 * role="combobox" that shows the chosen value while closed, and the query while its list is open.
 * Typing filters the list and highlights its first row; the arrow keys move the highlight, Enter
 * picks it, Escape and Tab close the list and put the chosen value back.
 */
export function useCombobox({
  query,
  onQueryChange,
  count,
  initialIndex,
  onChoose,
  onSubmitQuery,
  listRef,
  returnFocusRef,
  open: controlledOpen,
  onOpenChange,
  keepQuery = false,
  keepQueryOnEscape = false,
  typedHighlight = false,
  clickedTyped = false,
  highlightOnType = true,
  holdFirstArrow = true,
  keyOpenTyped = true,
  tabPicks,
  tabPickCloses = true,
  leaveGraysFirst = false,
  chosenAsPlaceholder = true,
  wheelClears,
  enterOpens = false,
}: {
  /** What's typed; the owner filters its rows by it, so it owns the state. */
  query: string;
  onQueryChange: (query: string) => void;
  /** Rows in the list for the current query. */
  count: number;
  /** The row highlighted when the list opens. */
  initialIndex: number;
  /**
   * Whether a click that opens the list starts on the typed highlight (grey, with an Enter key)
   * instead of the blue one. Slack's multi-select field does
   * (`contexts/multi_static_select/modal-input@open`), and so does its section accessory dialog
   * (`contexts/multi_static_select/accessory@open-hover-option-1`).
   */
  clickedTyped?: boolean;
  onChoose: (index: number) => void;
  /**
   * Enter with no highlighted row, e.g. a typed value the list doesn't offer. `edited` says whether
   * the text was typed since the list opened, or is what the field opened with.
   */
  onSubmitQuery?: (query: string, edited: boolean) => void;
  listRef: RefObject<HTMLElement | null>;
  /**
   * Where focus goes back to when Escape closes the list; the input by default. A select whose
   * trigger is a button (a multi-select, a directory search) passes the button.
   */
  returnFocusRef?: RefObject<HTMLElement | null>;
  /** Whether the list is open, for an owner that needs it before the hook runs; owned here if not. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /**
   * Keep what was typed when the list closes, in the field and for the next open, as Slack's
   * select does after Escape or a press elsewhere. Otherwise closing clears it.
   */
  keepQuery?: boolean;
  /**
   * Keep it after Escape only, as Slack's multi-select field does
   * (`contexts/multi_static_select/modal-input@typed-option`), until the focus leaves the field,
   * which its owner handles. Closing the list another way clears it.
   */
  keepQueryOnEscape?: boolean;
  /**
   * Slack's select lists start in a "typed" highlight (`--pseudo-active`: a grey row with an Enter
   * key) while you type; the first arrow key turns that same row into the blue keyboard highlight,
   * and later ones move it. A list opened with a click or an arrow key starts on the blue highlight
   * instead. `typed` reports which one is showing.
   */
  typedHighlight?: boolean;
  /**
   * Whether typing highlights the first row. Slack's time list doesn't: typing leaves it as it is
   * until an arrow key, and Enter reads the typed time.
   */
  highlightOnType?: boolean;
  /**
   * Whether the first arrow key stays on the typed highlight's row. Slack's does when the list
   * opens without a value or after typing, but opened on a chosen option it moves straight on.
   */
  holdFirstArrow?: boolean;
  /**
   * Whether a list opened without a click or typing starts on the typed highlight, as in Slack's
   * selection dialog. Its selects open on a keyboard-highlighted row instead, except a single one that
   * still holds typed text.
   */
  keyOpenTyped?: boolean;
  /**
   * Whether Tab on the highlighted row at an index picks it, leaving the focus where it is. Without
   * it, or where it says no, Tab closes the list and moves on. Slack's multi-select and its selection
   * dialog do for the blue highlight, whether the keys or the mouse moved it there
   * (`contexts/multi_static_select/modal-input@arrow-tab` and `@pointed-tab`), for the match of what's
   * typed (`contexts/multi_users_select/accessory@dialog-find-user-tab`) and for the gray first row the
   * list opened on (`contexts/multi_static_select/modal-input@clicked-tab`,
   * `contexts/multi_static_select/accessory@dialog-focus-tab-3`).
   */
  tabPicks?: (index: number) => boolean;
  /**
   * Whether a pick with Tab closes the list. In a message Slack's multi-select stays open
   * (`extra/input/multi-select-kinds@tab`).
   */
  tabPickCloses?: boolean;
  /**
   * Whether the typed highlight goes back to the first row when the pointer leaves the list, as in
   * Slack's multi-selects (`contexts/multi_static_select/accessory@open-pick-option-1`). The list stays
   * scrolled as it is; the first arrow key goes to that row.
   */
  leaveGraysFirst?: boolean;
  /**
   * Whether the chosen value stays visible as the placeholder while the list is open. Slack's
   * single static select empties the field to its own placeholder instead.
   */
  chosenAsPlaceholder?: boolean;
  /** Whether scrolling with the wheel leaves no row highlighted, as in Slack's time list. */
  wheelClears?: boolean;
  /** Whether Enter opens the closed list, as in Slack's time list (contexts/timepicker/actions@enter-opens). */
  enterOpens?: boolean;
}) {
  const [ownOpen, setOwnOpen] = useState(false);
  const open = controlledOpen ?? ownOpen;
  const setOpenState = onOpenChange ?? setOwnOpen;
  const inputRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const listId = `${id}-list`;
  const optionId = (index: number) => `${id}-option-${index}`;

  const [typed, setTyped] = useState(true);
  // Set by a click that opens the list, which starts on the blue highlight rather than the typed one.
  const pointerOpen = useRef(false);
  // Set by typing until the list closes. Typing can also be what opens it.
  const edited = useRef(false);
  // Before the page is painted: later, its first run, for the closed list, could come after a click and
  // forget that click.
  useClientLayoutEffect(() => {
    if (open) {
      // Typing opens it on the typed highlight, whatever an arrow key does
      // (contexts/multi_static_select/modal-input@pick-type).
      setTyped(edited.current || (pointerOpen.current ? clickedTyped : keyOpenTyped));
    } else {
      pointerOpen.current = false;
      edited.current = false;
    }
  }, [open, clickedTyped, keyOpenTyped]);

  function setOpen(next: boolean) {
    setOpenState(next);
    if (!next && !keepQuery) onQueryChange("");
  }

  useCloseWhenDisabled(() => {
    if (open) setOpen(false);
  });

  const nav = useMenuNavigation({
    open,
    count,
    initialIndex,
    onChoose,
    // Escape.
    onClose: () => {
      if (keepQueryOnEscape) setOpenState(false);
      else setOpen(false);
      (returnFocusRef ?? inputRef).current?.focus();
    },
    onOpen: () => setOpenState(true),
    listRef,
    noneStop: true,
    wheelClears,
  });
  const listRoom = useUndrawnRows(open, listRef);

  /** Keys for the input, or for a container around a button trigger and its list. */
  function onKeyDown(e: KeyboardEvent<HTMLElement>) {
    if (isComposing(e) || (open && isShortcut(e))) return;
    if (e.key === "Tab") {
      const highlighted = nav.active >= 0 && nav.active < count;
      // Held after a pick that leaves the list open, it would pick the next row too.
      if (open && !e.shiftKey && !e.repeat && highlighted && tabPicks?.(nav.active)) {
        e.preventDefault();
        onChoose(nav.active);
        if (tabPickCloses) setOpen(false);
        return;
      }
      if (open) setOpen(false);
      return;
    }
    if (!open && enterOpens && e.key === "Enter" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      // Still held after a pick, Enter would open the list it has just closed.
      if (!e.repeat) setOpenState(true);
      return;
    }
    // So would Enter.
    if (open && e.key === "Enter" && e.repeat) {
      e.preventDefault();
      return;
    }
    // Typing highlights the first row, and with no rows left an effect takes that back: Enter right
    // after a paste can come before it.
    const noneHighlighted = nav.active < 0 || count === 0;
    if (open && e.key === "Enter" && noneHighlighted && query.trim()) {
      e.preventDefault();
      onSubmitQuery?.(query.trim(), edited.current);
      return;
    }
    // A list without the typed look still keeps its first match highlighted as you type, and the
    // first arrow key then stays on it (the selection dialog: typing, ArrowDown, Enter picks it).
    if (
      !typedHighlight &&
      highlightOnType &&
      open &&
      typed &&
      query.trim() !== "" &&
      nav.active >= 0 &&
      (e.key === "ArrowDown" || e.key === "ArrowUp")
    ) {
      setTyped(false);
      e.preventDefault();
      return;
    }
    if (
      typedHighlight &&
      open &&
      typed &&
      ["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)
    ) {
      setTyped(false);
      // The first arrow key only turns the typed highlight into the keyboard one, on the same row.
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && nav.active >= 0 && holdFirstArrow) {
        e.preventDefault();
        nav.reveal();
        return;
      }
    }
    nav.onKeyDown(e);
  }

  /** Props for the input. `display` is the chosen value, shown while the list is closed. */
  /** The combobox input's props; `label` names it for screen readers, else the placeholder does. */
  function inputProps(display: string | undefined, placeholder: string, label = placeholder) {
    return {
      ref: inputRef,
      type: "text",
      role: "combobox",
      autoComplete: "off",
      // The field's width comes from the flex layout around it; without this an input's default
      // 20-character intrinsic width becomes its minimum wherever `min-width` is left at `auto`.
      size: 1,
      spellCheck: false,
      "aria-autocomplete": "list" as const,
      "aria-expanded": open,
      "aria-controls": open ? listId : undefined,
      // The typed highlight is a grey row, not Slack's active option: it names none until an arrow
      // key (or the pointer) makes the highlight the keyboard's.
      "aria-activedescendant":
        open && nav.active >= 0 && !(typedHighlight && typed) ? optionId(nav.active) : undefined,
      "aria-label": label,
      // While open, the chosen value stays visible as the placeholder until something is typed.
      placeholder: open && chosenAsPlaceholder ? (display ?? placeholder) : placeholder,
      value: open || ((keepQuery || keepQueryOnEscape) && query) ? query : (display ?? ""),
      onClick: () => {
        if (!open) pointerOpen.current = true;
        setOpenState(true);
      },
      onChange: (e: ChangeEvent<HTMLInputElement>) => {
        pointerOpen.current = false;
        edited.current = true;
        onQueryChange(e.target.value);
        setOpenState(true);
        setTyped(true);
        nav.setActive(highlightOnType ? 0 : -1);
        // Slack's time list opens on the chosen time and goes to its top as you type on
        // (extra/actions/timepicker-on-the-hour@space-opens, @type-after-escape).
        if (!highlightOnType && listRef.current) listRef.current.scrollTop = 0;
      },
      onKeyDown,
    };
  }

  /**
   * Props for the list. Slack names it as it names the field, by its `aria-label`: `label` is that
   * name, "Options" where an input block's label names the field instead, and `labelledBy` the
   * elements a field reads its name from when that includes more than the block's label.
   */
  function listProps({
    label,
    labelledBy,
    multi = false,
  }: {
    label: string;
    labelledBy?: string;
    multi?: boolean;
  }) {
    return {
      role: "listbox",
      id: listId,
      ...(labelledBy ? { "aria-labelledby": labelledBy } : { "aria-label": label }),
      "aria-multiselectable": multi,
      onMouseLeave: leaveGraysFirst
        ? () => {
            setTyped(true);
            nav.leaveToFirst();
          }
        : undefined,
    };
  }

  /**
   * Props for the row at `index`, tying it to the input's aria-activedescendant and saying which of
   * how many it is.
   */
  function optionProps(index: number): {
    id: string;
    "aria-setsize": number;
    "aria-posinset": number;
    "data-active": true | undefined;
    onMouseEnter: (e: MouseEvent) => void;
    onMouseMove: (e: MouseEvent) => void;
  } {
    const item = nav.itemProps(index);
    // Moving the pointer over the list hands the highlight to it.
    const onPointer = (e: MouseEvent) => {
      if (typedHighlight && nav.pointed(e)) setTyped(false);
      item.onMouseMove(e);
    };
    return {
      id: optionId(index),
      "aria-setsize": count,
      "aria-posinset": index + 1,
      ...item,
      onMouseEnter: onPointer,
      onMouseMove: onPointer,
    };
  }

  return {
    open,
    setOpen,
    /** Whether something was typed since the list opened, or typing is what opened it. */
    wasEdited: () => edited.current,
    /**
     * Opens the list as a click on the input does: a press on the field around it, or the focus a
     * multi-select's field takes.
     */
    openAsClicked() {
      pointerOpen.current = true;
      setOpenState(true);
    },
    /** Opens or closes the list from a button trigger; a click opens it as `inputProps` does. */
    toggleFromTrigger(e: MouseEvent) {
      // A button's Enter or Space also clicks it, with no pointer behind it (`detail` 0).
      if (!open && e.detail > 0) pointerOpen.current = true;
      setOpenState(!open);
    },
    onKeyDown,
    listId,
    optionId,
    inputRef,
    inputProps,
    listProps,
    /** Goes last in the list: the room it keeps for the rows Slack hasn't drawn yet. */
    listRoom,
    optionProps,
    active: nav.active,
    /** Highlights the row at an index. */
    highlight: nav.setActive,
    /** Leaves no row highlighted, as Slack's selection dialog does after a click picks one. */
    clearHighlight: () => nav.settle(-1),
    /** Puts an open list back to how a click opens it: at its top, with the first row grayed. */
    restart() {
      setTyped(true);
      nav.settle(0);
      if (listRef.current) listRef.current.scrollTop = 0;
    },
    /** Whether the highlighted row is the typed highlight (with `typedHighlight`). */
    typed: typedHighlight && typed,
  };
}
