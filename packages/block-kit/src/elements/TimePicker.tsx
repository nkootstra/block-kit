import type { Timepicker } from "@slack/types";
import { useEffect, useRef, useState } from "react";
import { useConfirm } from "../confirm/useConfirm";
import { useBlockKitConfig } from "../context";
import { ChevronDownIcon, ClockIcon } from "../icons";
import { asString } from "../payloadValues";
import type { ElementProps } from "../types";
import { useClientLayoutEffect } from "../useClientLayoutEffect";
import { hhmmValue, timeZoneLabel } from "./dateFormat";
import { FontIcon } from "./FontIcon";
import { useFocusOnLoad } from "./useFocusOnLoad";
import {
  useInClearableInput,
  useInputFieldId,
  useInputLabelId,
  useInvalidProps,
  useMediumField,
  useRequiredProps,
} from "./inputBlockContext";
import { useChosenInView } from "./useChosenInView";
import { useCombobox } from "./useCombobox";
import { MENU_GAP, Popover } from "./Popover";
import { useDisabled } from "./disabled";
import { SelectCheck } from "./SelectCheck";

/** Formats `HH:mm` the way Slack's timepicker shows it, e.g. "1:37 PM". */
export function formatTime(time: string): string {
  const [h = 0, m = 0] = time.split(":").map(Number);
  const period = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${period}`;
}

/** Every hour of the day, as Slack's timepicker list offers. */
const HOURS = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`);

/**
 * Reads a typed time as `HH:mm`: "2:15 PM", "2:15pm", "2pm", "14:15" or "9". Without AM or PM the
 * hour is read on a 24-hour clock. The minutes stay as typed, as in Slack
 * (extra/actions/timepicker-on-the-hour@type-after-escape). A time typed behind the chosen one, as
 * after a pick with Enter, gives Slack's odd answer: the first time with the last AM or PM, so
 * "1:00 AM4:15 pm" is 1:00 PM (`@type-after-pick` there).
 */
export function parseTime(input: string): string | undefined {
  const text = input
    .trim()
    .replace(/^(\d{1,2}:\d{2} )[AP]M\s*\d{1,2}(?::?\d{2})?\s*([ap])/i, "$1$2");
  const match = /^(\d{1,2})(?::?(\d{2}))?\s*([ap])\.?m?\.?$|^(\d{1,2})(?::(\d{2}))?$/i.exec(text);
  if (!match) return undefined;
  const meridiem = match[3]?.toLowerCase();
  let hour = Number(match[1] ?? match[4]);
  const minute = Number(match[2] ?? match[5] ?? 0);
  if (minute > 59) return undefined;
  if (meridiem) {
    if (hour < 1 || hour > 12) return undefined;
    hour = (hour % 12) + (meridiem === "p" ? 12 : 0);
  } else if (hour > 23) {
    return undefined;
  }
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/**
 * The rows of Slack's time list: every hour, whatever is typed. Slack's list doesn't filter as you
 * type; Enter reads the typed time instead.
 */
export const TIMES: readonly string[] = HOURS;

/** The "Clear selection" row's key in the list. */
const CLEAR = "clear";

export function TimePicker({ element, blockId }: ElementProps<Timepicker>) {
  const { setValue, dispatch } = useBlockKitConfig();
  const medium = useMediumField();
  const { ask, dialog, echo } = useConfirm(element.confirm);
  // A malformed initial_time is left out, as any field of the wrong shape is: the field starts empty.
  const initialTime = hhmmValue(element.initial_time);
  const [time, setTime] = useState<string | undefined>(initialTime);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const invalid = useInvalidProps();
  const disabled = useDisabled();
  const required = useRequiredProps();
  const clearable = useInClearableInput();
  const actionId = element.action_id ?? "";
  const timeZone = asString(element.timezone);

  useClientLayoutEffect(() => {
    if (time) setValue(blockId, actionId, { type: "timepicker", selected_time: time });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function pick(next: string) {
    combo.setOpen(false);
    if (!(await ask())) return;
    setTime(next);
    setValue(blockId, actionId, { type: "timepicker", selected_time: next });
    dispatch({
      type: "timepicker",
      action_id: actionId,
      block_id: blockId,
      selected_time: next,
      // Slack echoes the element's initial_time back in the action, but not its placeholder.
      ...(initialTime !== undefined ? { initial_time: initialTime } : {}),
      ...echo,
    });
  }

  async function clear() {
    combo.setOpen(false);
    if (!(await ask())) return;
    setTime(undefined);
    setQuery("");
    setValue(blockId, actionId, { type: "timepicker", selected_time: null });
    dispatch({
      type: "timepicker",
      action_id: actionId,
      block_id: blockId,
      selected_time: null,
      ...(initialTime !== undefined ? { initial_time: initialTime } : {}),
      ...echo,
    });
  }

  const [query, setQuery] = useState("");
  // Where the time may be left empty, Slack leads the list with "Clear selection" once a time is
  // chosen, until something else is typed.
  const showClear =
    clearable && time !== undefined && (query.trim() === "" || query === formatTime(time));
  const rows = [...(showClear ? [CLEAR] : []), ...TIMES];
  const combo = useCombobox({
    query,
    onQueryChange: setQuery,
    count: rows.length,
    // Slack opens its time list with nothing highlighted, even with a time from the list chosen, so
    // the first ArrowDown goes to the top (extra/actions/timepicker-on-the-hour@keyboard).
    initialIndex: -1,
    wheelClears: true,
    enterOpens: true,
    onChoose: (i) => {
      const row = rows[i];
      if (row === CLEAR) clear();
      else if (row) pick(row);
    },
    onSubmitQuery: (typed, edited) => {
      const t = parseTime(typed);
      // The chosen time as the list opened with it wasn't typed (`contexts/timepicker/actions@wheel`).
      if (t && edited) pick(t);
    },
    listRef,
    highlightOnType: false,
  });
  useFocusOnLoad(element, combo.inputRef);
  useChosenInView(combo.open, listRef);

  // Reopened, Slack's field holds the chosen time as text, selected, so typing replaces it. The
  // text is selected once it's in the field, a render after the query is set. A key typed in the closed
  // field has replaced the time already (contexts/timepicker/actions@space-opens).
  const selectOnOpen = useRef(false);
  useEffect(() => {
    if (!combo.open || !time || combo.wasEdited()) return;
    selectOnOpen.current = true;
    setQuery(formatTime(time));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [combo.open]);
  useClientLayoutEffect(() => {
    if (!selectOnOpen.current) return;
    selectOnOpen.current = false;
    combo.inputRef.current?.select();
  }, [query]);

  const display = time ? formatTime(time) : undefined;
  // Slack names the field by its placeholder ("Time" without one), and in an input block by the
  // block's label.
  const labelId = useInputLabelId();
  const fieldId = useInputFieldId();
  const name = asString(element.placeholder?.text) ?? "Time";
  const named = combo.inputProps(display, name);
  const input = labelId ? { ...named, "aria-label": undefined, "aria-labelledby": labelId } : named;
  // Slack keeps the chosen time in the input but draws it in a layer over the field
  // (`c-select_input__content`), hiding the input's own text, until the list opens for typing.
  const overlay = display !== undefined && !combo.open;

  return (
    <div className={`sbk-timepicker${medium ? " sbk-timepicker--medium" : ""}`} ref={rootRef}>
      {/* A label, so a press on the icons or padding lands in the input as on Slack's field. */}
      <label className="sbk-timepicker__control">
        <FontIcon className="sbk-timepicker__icon" icon="clock">
          <ClockIcon />
        </FontIcon>
        <input
          id={fieldId}
          {...input}
          {...required}
          {...invalid}
          {...disabled}
          className={`sbk-timepicker__input${overlay ? " sbk-timepicker__input--behind" : ""}`}
        />
        <ChevronDownIcon className="sbk-timepicker__chevron" />
        {overlay && (
          <span className="sbk-timepicker__content" aria-hidden="true">
            <span className="sbk-timepicker__content-text" dir="ltr">
              {display}
            </span>
          </span>
        )}
      </label>
      {combo.open && (
        <Popover
          anchorRef={rootRef}
          onDismiss={() => combo.setOpen(false)}
          offsetX={-12}
          gap={MENU_GAP}
        >
          <div
            className="sbk-timepicker__menu"
            {...combo.listProps({ label: labelId ? "Options" : name })}
            ref={listRef}
          >
            {rows.map((row, i) => (
              <div
                key={row}
                role="option"
                aria-selected={row === time}
                className={`sbk-timepicker__option${row === CLEAR ? " sbk-timepicker__option--clear" : ""}${row === time ? " sbk-timepicker__option--selected" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  if (row === CLEAR) return clear();
                  // A clicked time leaves nothing focused in Slack, so the field drops its ring;
                  // Enter keeps the focus (contexts/timepicker/actions@click-pick, @keyboard).
                  combo.inputRef.current?.blur();
                  pick(row);
                }}
                {...combo.optionProps(i)}
              >
                {row === time && <SelectCheck />}
                {row === CLEAR ? "Clear selection" : <span dir="ltr">{formatTime(row)}</span>}
              </div>
            ))}
            {combo.listRoom}
          </div>
        </Popover>
      )}
      {timeZone && (
        // One text run, as Slack writes it.
        <div className="sbk-timepicker__hint">{`Time zone: ${timeZoneLabel(timeZone)}`}</div>
      )}
      {dialog}
    </div>
  );
}
