import type { ConfirmationDialog, PlainTextOption } from "@slack/types";
import {
  Fragment,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useBlockKitConfig } from "../context";
import { ConfirmActions } from "../confirm/ConfirmDialog";
import { shortcodeText, storedText, typedText } from "../emoji/EmojiText";
import { CloseIcon } from "../icons";
import { inertProp } from "../inertProp";
import { TextKeepingEmoji } from "../Text";
import { isComposing } from "./isComposing";
import { HiddenBlockContext } from "../openLayers";
import { useOverlayClose } from "../useOverlayClose";
import { MENU_GAP, Popover } from "./Popover";
import { SelectCheck } from "./SelectCheck";
import { chipStatusText, useChipMark } from "./useChipMark";
import { useCombobox } from "./useCombobox";
import { useOverflows } from "../useOverflows";

/** How long the dialog ignores a press after its question appears or goes: too short to have seen it. */
const UNSEEN_MS = 300;
/** How long it ignores a click of a series that began before that, however long the series lasts. */
const DOUBLE_CLICK_MS = 1000;

const optionId = (option: PlainTextOption) => option.value ?? option.text.text;

/**
 * Slack's selection dialog, which a multi-select in a section accessory opens instead of an inline
 * menu, titled with the select's placeholder. The option list stays open while choosing, and each
 * pick reaches the accessory's button at once (`onChange`), as in the Slack client; nothing is sent
 * until Confirm. Escape and a click on the overlay close an open list first; then they, and the close button, close the dialog and keep the picks (`onClose`); Cancel goes back to what
 * the dialog opened with (`onCancel`). Tab stays inside the dialog, and the field opens its list when it takes the focus. A users, conversations or channels select lists its `resolvers.directory` entries, and
 * `matches` says which of them the typed text finds. `addTyped` turns a typed id no entry matches
 * into a chip on Enter; while an entry matches, what's typed is a search and Enter adds nothing. `rowLabel` draws a person's or a channel's row, and `chipLabel` what a chip
 * holds before its remove button.
 *
 * With a `confirm`, Slack asks in this same dialog, over the picks and under its grayed title
 * (`extra/actions/multi-confirm@side-asks`). The deny button has the focus then. It goes back to the
 * picks, with the focus on the dialog (`@side-no`), and so does Escape.
 */
export function SelectDialog({
  options,
  initial,
  placeholder,
  spokenPlaceholder,
  matches,
  addTyped,
  rowLabel,
  chipLabel,
  confirm,
  onConfirm,
  onCancel,
  onClose,
  onChange,
}: {
  options: PlainTextOption[];
  initial: PlainTextOption[];
  placeholder: string;
  /** The name of the field and its list for screen readers. */
  spokenPlaceholder: string;
  /** Whether the list shows an option for what's typed. */
  matches: (option: PlainTextOption, query: string) => boolean;
  /** Turns a typed id into a chip on Enter when no listed option matches it; undefined if it's no id. */
  addTyped?: (typed: string) => PlainTextOption | undefined;
  /** An option's row in the list, for a person or a channel; any other shows its text. */
  rowLabel?: (option: PlainTextOption) => ReactNode;
  /** What a chip holds before its remove button: a name, with a person's photo or a channel's icon. */
  chipLabel: (option: PlainTextOption) => ReactNode;
  confirm?: ConfirmationDialog;
  onConfirm: (selected: PlainTextOption[]) => void;
  /** Cancel: back to the picks the dialog opened with. */
  onCancel: () => void;
  /** Escape, the close button or a click on the overlay: the picks stay, unsent. */
  onClose: () => void;
  /** Every change to the picks, as it happens. */
  onChange?: (selected: PlainTextOption[]) => void;
}) {
  const { theme } = useBlockKitConfig();
  const [draft, setDraft] = useState(initial);
  const [query, setQuery] = useState("");
  const dialogRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // The latest onChange, so the effect below runs only when the picks change.
  const changed = useRef(onChange);
  changed.current = onChange;
  useEffect(() => {
    changed.current?.(draft);
  }, [draft]);

  const rows = options.filter((o) => matches(o, query));
  const chosen = (option: PlainTextOption) => draft.some((d) => optionId(d) === optionId(option));
  const toggle = (option: PlainTextOption) =>
    setDraft((current) =>
      chosen(option)
        ? current.filter((d) => optionId(d) !== optionId(option))
        : [...current, option],
    );

  const combo = useCombobox({
    query,
    onQueryChange: setQuery,
    count: rows.length,
    initialIndex: 0,
    // As in Slack, a click opens the list on a greyed first row with an Enter key, as Tab does, and
    // a hovered row turns blue and takes its place (`contexts/multi_static_select/accessory@open-hover-option-1`).
    clickedTyped: true,
    typedHighlight: true,
    // An arrow key opens it on the blue row (`contexts/multi_static_select/accessory@dialog-mark-open`).
    keyOpenTyped: false,
    // Tab adds a pick and never takes one away.
    tabPicks: (i) => !!rows[i] && !chosen(rows[i]),
    leaveGraysFirst: true,
    // (`contexts/multi_static_select/accessory@dialog-escape-typed`)
    keepQueryOnEscape: true,
    // A key that picks also closes the list and clears what's typed, as in Slack
    // (`contexts/multi_users_select/accessory@dialog-pick-user`); a click leaves both.
    onChoose: (i) => {
      const option = rows[i];
      // Slack takes a pick away with its chip's button only.
      if (!option || chosen(option)) return;
      toggle(option);
      combo.setOpen(false);
    },
    onSubmitQuery: addTyped
      ? (typed) => {
          // A click on a match leaves the text typed and no row highlighted, as does an arrow key
          // past the last one.
          const option = rows.length === 0 ? addTyped(typed) : undefined;
          if (!option) return;
          if (!chosen(option)) setDraft((current) => [...current, option]);
          setQuery("");
        }
      : undefined,
    listRef,
  });

  /** The chip a key took last, for the status a screen reader hears. */
  const [removed, setRemoved] = useState<PlainTextOption>();
  // The same keys as in an input block's field. The chip stays marked through ArrowDown
  // (`contexts/multi_static_select/accessory@dialog-mark-open`), until the focus leaves the field.
  const mark = useChipMark({
    ids: draft.map(optionId),
    typed: query,
    closeList: () => combo.setOpen(false),
    onMove: () => setRemoved(undefined),
    remove: (id, byTyping) => {
      // A list ArrowDown opened closes as the chip goes (`@dialog-mark-open` there). With the list
      // closed, text Escape left stays
      // (`extra/fidelity/multi-static-select/picked-accessory@dialog-chip-typed-closed`).
      if (!byTyping && combo.open) combo.setOpen(false);
      setRemoved(draft.find((d) => optionId(d) === id));
      setDraft((current) => current.filter((d) => optionId(d) !== id));
    },
  });
  // Ours: Slack's mark is only a color, and a chip goes without a word.
  const chipStatus = chipStatusText(removed?.text.text, draft[mark.marked]?.text.text);

  const overlay = useOverlayClose(onClose, combo.open);

  // Set by a press on the field, so its focus event opens the list as a click does.
  const pressed = useRef(false);
  // Set while a removed chip hands the focus to the field, which then leaves its list closed.
  const handedFocus = useRef(false);

  // Set by a press on a chip's button while the list is open. Slack's only closes the list then, and
  // the chip stays (`contexts/multi_static_select/accessory@dialog-remove`).
  const closesList = useRef(false);

  /**
   * Takes a chip away. Its button goes with it, and a focus left there would go to the page behind
   * the dialog, where Escape and Tab no longer reach the dialog.
   */
  function removeChip(option: PlainTextOption, e: MouseEvent<HTMLButtonElement>) {
    const onlyCloses = closesList.current;
    closesList.current = false;
    if (e.detail !== 0 && onlyCloses) return;
    // A chip's button is reached with Shift+Tab, which closes the list; a script's click may not.
    combo.setOpen(false);
    if (e.currentTarget === document.activeElement) {
      // Enter and Space click with no pointer behind it (`detail` 0). After a press the focus goes to
      // the dialog, as when it opens: in the field, it would bring up a phone's keyboard.
      if (e.detail === 0) {
        handedFocus.current = true;
        combo.inputRef.current?.focus();
        handedFocus.current = false;
      } else dialogRef.current?.focus();
    }
    toggle(option);
  }

  /**
   * A press on a chip marks it and gives the field the focus, with its list closed. On an open list it
   * only closes that and clears what's typed (`extra/fidelity/multi-static-select/picked-accessory@chip-click`,
   * `@chip-click-open` and `@chip-click-typed-open`).
   */
  function pressField(e: MouseEvent<HTMLDivElement>) {
    mark.clear();
    const at = e.target as Element;
    if (e.button !== 0 || !at.closest(".sbk-select__chip") || at.closest("button")) return;
    e.preventDefault();
    handedFocus.current = true;
    combo.inputRef.current?.focus();
    handedFocus.current = false;
    if (combo.open) combo.setOpen(false);
    else mark.onPress(at);
  }

  // Focus moves to the dialog once, when it opens. Slack focuses the dialog rather than its field,
  // so the field opens at rest (no focus ring) and Tab moves into it.
  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  const questionId = useId();
  const questionTextId = useId();
  const denyRef = useRef<HTMLButtonElement>(null);
  // The question keeps its texts, and the select it was asked for, when an update puts another one
  // in its place meanwhile.
  const [asking, setAsking] = useState<{ confirm: ConfirmationDialog; send: () => void }>();
  const asked = useRef(false);
  const swappedAt = useRef(-Infinity);
  /** When the last series of clicks began: a double click is a series of two. */
  const clicksFrom = useRef(-Infinity);
  const questionTextRef = useRef<HTMLDivElement>(null);
  /** Whether the question's text scrolls, in a window it doesn't fit: the keyboard has to reach it. */
  const scrolls = useOverflows(questionTextRef, asking);
  useEffect(() => {
    if (asking || asked.current) swappedAt.current = performance.now();
    if (asking) {
      // Scrolled into view, the button would pull the question up in its frame before it slides in.
      denyRef.current?.focus({ preventScroll: true });
    } else if (asked.current) dialogRef.current?.focus();
    asked.current = !!asking;
  }, [asking]);

  // "Yes" lies where Confirm was, and Cancel where the deny button was. The second click of a double
  // click there mustn't press what nobody has seen, nor may a quick press; a script's click is meant.
  function ignoreUnseen(e: MouseEvent<HTMLDivElement>) {
    const now = performance.now();
    if (e.detail === 1) clicksFrom.current = now;
    const since = now - swappedAt.current;
    const early = e.isTrusted && e.detail > 0 && since < UNSEEN_MS;
    // Chromium also counts taps on one spot as a series, however slow.
    const touch = (e.nativeEvent as PointerEvent).pointerType === "touch";
    const late =
      !touch && e.detail > 1 && since < DOUBLE_CLICK_MS && clicksFrom.current < swappedAt.current;
    if (!early && !late) return;
    e.preventDefault();
    e.stopPropagation();
  }

  // Tab stays in the dialog, as in Slack's: past Confirm it wraps to the close button, and
  // Shift+Tab from the close button (or from the dialog itself, as it opens) to Confirm.
  function trapTab(e: KeyboardEvent<HTMLDivElement>) {
    const focusable = [
      ...e.currentTarget.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input, a[href], [tabindex]:not([tabindex="-1"])',
      ),
    ].filter((el) => !el.closest("[inert]"));
    const first = focusable[0];
    const last = focusable.at(-1);
    const at = document.activeElement;
    const target = e.shiftKey
      ? at === first || at === e.currentTarget
        ? last
        : undefined
      : at === last
        ? first
        : undefined;
    if (!target) return;
    e.preventDefault();
    target.focus();
  }

  const inputProps = combo.inputProps(undefined, placeholder, spokenPlaceholder);

  if (typeof document === "undefined") return null;
  return createPortal(
    // It stays open when a message update hides the block it was opened from, and so does its list.
    <HiddenBlockContext.Provider value={false}>
      <div
        className="sbk-root sbk-select-dialog__overlay"
        role="presentation"
        data-theme={theme}
        {...overlay}
      >
        <div
          ref={dialogRef}
          className="sbk-select-dialog"
          tabIndex={-1}
          role="dialog"
          aria-modal="true"
          // Not by its title, which is inert while the dialog asks: that names nothing in Chromium.
          aria-label={placeholder}
          onClickCapture={ignoreUnseen}
          onKeyDown={(e) => {
            // Enter still held from Confirm would press the deny button, and then Confirm again.
            if (e.repeat && e.key === "Enter" && (e.target as Element).closest("button")) {
              e.preventDefault();
              return;
            }
            if (e.key === "Tab") {
              trapTab(e);
              return;
            }
            if (e.key !== "Escape" || isComposing(e)) return;
            e.preventDefault();
            e.stopPropagation();
            // One layer at a time: the question (extra/actions/multi-confirm@side-asks), the list,
            // which the field closes itself (contexts/multi_static_select/accessory@dialog-escape),
            // then the dialog.
            if (asking) setAsking(undefined);
            else if (!combo.open) onClose();
            else if (e.target !== combo.inputRef.current) combo.setOpen(false);
          }}
        >
          <div className="sbk-select-dialog__header" {...inertProp(!!asking)}>
            <h2 className="sbk-select-dialog__title">{placeholder}</h2>
            <button
              type="button"
              className="sbk-select-dialog__close"
              aria-label="Close"
              onClick={onClose}
            >
              <CloseIcon />
            </button>
          </div>
          <div className="sbk-select-dialog__body" {...inertProp(!!asking)}>
            {/* A press anywhere in the field drops the mark, as in an input block's. */}
            <div className="sbk-select-dialog__field" ref={fieldRef} onMouseDown={pressField}>
              {/* Always there: a screen reader only hears a status change in an element it knows. */}
              <span className="sbk-visually-hidden" role="status">
                {/* A new text node for each chip, or a second one of the same name would go unheard. */}
                <Fragment key={removed && optionId(removed)}>{chipStatus}</Fragment>
              </span>
              {draft.map((option, i) => (
                <span
                  className={`sbk-select__chip${i === mark.marked ? " sbk-select__chip--marked" : ""}`}
                  key={optionId(option)}
                >
                  {chipLabel(option)}
                  <button
                    type="button"
                    className="sbk-select__chip-remove"
                    aria-label={`Remove ${option.text.text}`}
                    onMouseDown={(e) => {
                      // The focus stays in the field, as in Slack (`@dialog-remove`).
                      e.preventDefault();
                      closesList.current = combo.open && e.button === 0;
                      if (closesList.current) combo.setOpen(false);
                    }}
                    onClick={(e) => removeChip(option, e)}
                  >
                    <CloseIcon />
                  </button>
                </span>
              ))}
              {draft.length === 0 && query === "" && (
                // Slack draws the placeholder as its own element over the field, not as the input's.
                <span className="sbk-select-dialog__placeholder" aria-hidden="true">
                  {placeholder}
                </span>
              )}
              <input
                {...inputProps}
                onKeyDown={(e) => {
                  if (!mark.onKey(e)) combo.onKeyDown(e);
                }}
                onChange={(e) => {
                  inputProps.onChange(e);
                  const { isComposing: composes } = e.nativeEvent as InputEvent;
                  if (e.target.value && !composes) mark.removeMarked(true);
                }}
                onCompositionEnd={(e) => {
                  if (e.currentTarget.value) mark.removeMarked(true);
                }}
                // Slack's field opens its list when it takes the focus, on a gray first row that the
                // next Tab picks (`contexts/multi_static_select/accessory@dialog-focus-tab-3`).
                onPointerDown={() => {
                  pressed.current = true;
                }}
                onFocus={() => {
                  const byPress = pressed.current;
                  pressed.current = false;
                  if (combo.open || handedFocus.current) return;
                  // With picks, Slack's stays closed as you first tab in (28 December 2026; later on
                  // it opens some of the time). Open, the next Tab would add a pick.
                  if (byPress || draft.length === 0) combo.openAsClicked();
                }}
                // What Escape left in the field goes with the focus
                // (`contexts/multi_static_select/accessory@dialog-escape-typed-tab`).
                onBlur={(e) => {
                  mark.clear();
                  // Switching to another window leaves the field the document's active element.
                  const input = e.currentTarget;
                  if (!combo.open && input.ownerDocument.activeElement !== input) setQuery("");
                }}
                placeholder=""
                className="sbk-select-dialog__input"
              />
            </div>
            {combo.open && (
              // Slack opens it like an input block's multi-select list: 12px left of the field, 22px
              // wider, over the field's bottom 4px.
              <Popover
                anchorRef={fieldRef}
                onDismiss={() => combo.setOpen(false)}
                offsetX={-12}
                gap={MENU_GAP}
              >
                <div
                  className="sbk-select__menu sbk-select__menu--wide"
                  {...combo.listProps({ label: spokenPlaceholder, multi: true })}
                  ref={listRef}
                >
                  {rows.map((option, i) => (
                    <div
                      key={optionId(option)}
                      role="option"
                      aria-selected={chosen(option)}
                      className={`sbk-select__option${chosen(option) ? " sbk-select__option--selected" : ""}`}
                      data-typed={(combo.typed && combo.active === i) || undefined}
                      onMouseDown={(e) => e.preventDefault()}
                      // No row is highlighted after a click, until the pointer moves or leaves.
                      onClick={() => {
                        if (!chosen(option)) toggle(option);
                        combo.clearHighlight();
                      }}
                      {...combo.optionProps(i)}
                    >
                      {/* A picked row stays in the list, ticked
                        (`contexts/multi_static_select/accessory@open-pick-option-1`). */}
                      {chosen(option) && <SelectCheck />}
                      {/* The label takes the row's free width, so the Enter key sits at its end. */}
                      <span className="sbk-select__option-label">
                        {rowLabel?.(option) ?? (
                          <span className="sbk-select__option-text">
                            <TextKeepingEmoji text={option.text} />
                          </span>
                        )}
                      </span>
                      {combo.typed && combo.active === i && (
                        <span className="sbk-select__shortcut" aria-hidden="true">
                          <span className="sbk-select__keycap">Enter</span>
                        </span>
                      )}
                    </div>
                  ))}
                  {combo.listRoom}
                </div>
              </Popover>
            )}
          </div>
          <div className="sbk-select-dialog__footer" {...inertProp(!!asking)}>
            {/* Slack's dialog buttons are its 36px modal buttons, not the 28px message ones. */}
            <button
              type="button"
              className="sbk-modal__button sbk-modal__button--secondary"
              onClick={onCancel}
            >
              Cancel
            </button>
            <button
              type="button"
              className="sbk-modal__button sbk-modal__button--primary"
              onClick={() => {
                const send = () => onConfirm(draft);
                if (confirm) setAsking({ confirm, send });
                else send();
              }}
            >
              Confirm
            </button>
          </div>
          {asking && (
            <>
              <div className="sbk-select-dialog__veil" />
              <div className="sbk-select-dialog__question-frame">
                <div
                  className="sbk-select-dialog__question"
                  role="alertdialog"
                  aria-labelledby={asking.confirm.title ? questionId : undefined}
                  aria-label={
                    asking.confirm.title
                      ? undefined
                      : (shortcodeText(asking.confirm.confirm) ?? "Confirm")
                  }
                  aria-describedby={questionTextId}
                >
                  {asking.confirm.title && (
                    <h3
                      id={questionId}
                      className="sbk-select-dialog__question-title"
                      data-text={typedText(asking.confirm.title)}
                    >
                      {shortcodeText(asking.confirm.title)}
                    </h3>
                  )}
                  <div
                    ref={questionTextRef}
                    id={questionTextId}
                    className="sbk-select-dialog__question-text"
                    // Not a Tab stop where it fits, but it keeps the focus when the window grows.
                    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrollable region
                    tabIndex={scrolls ? 0 : -1}
                    dir="auto"
                    data-text={asking.confirm.text?.text}
                  >
                    {storedText(asking.confirm.text)}
                  </div>
                  <ConfirmActions
                    confirm={asking.confirm}
                    denyRef={denyRef}
                    onConfirm={asking.send}
                    onDeny={() => setAsking(undefined)}
                  />
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </HiddenBlockContext.Provider>,
    document.body,
  );
}
