import type { DateTimepicker } from "@slack/types";
import { useEffect, useId, useRef, useState } from "react";
import { useConfirmEcho } from "../confirm/useConfirm";
import { useClientLayoutEffect } from "../useClientLayoutEffect";
import { useBlockKitConfig } from "../context";
import { ChevronDownIcon, ClockIcon } from "../icons";
import type { ElementProps } from "../types";
import { CalendarPopover } from "./calendar/CalendarPopover";
import { DateField, useDateField } from "./DateField";
import { fromWallClock, ordinal, timeZoneLabel, wallClock } from "./dateFormat";
import { FontIcon } from "./FontIcon";
import { MENU_GAP, Popover } from "./Popover";
import { formatTime, parseTime, TIMES } from "./TimePicker";
import {
  useInClearableInput,
  useInInputBlock,
  useInputLabelId,
  useInvalidProps,
  useRequiredProps,
} from "./inputBlockContext";
import { useChosenInView } from "./useChosenInView";
import { useCombobox } from "./useCombobox";
import { useFocusOnLoad } from "./useFocusOnLoad";
import { useDisabled } from "./disabled";
import { SelectCheck } from "./SelectCheck";

/** A day and a time of day, as the user sees them in the configured zone. */
interface WallClock {
  /** `YYYY-MM-DD` */
  date: string;
  /** `HH:mm` */
  time: string;
}

/** The time list's first row while a value is chosen. */
const CLEAR = "clear";

/** Slack spells a datetimepicker's day out ("January 1st, 2026"), and calls today "Today" and the
 * day after "Tomorrow" (extra/fidelity/datetimepicker/empty@pick). */
function formatDay(date: string, today: string): string {
  if (date === today) return "Today";
  const d = new Date(`${date}T00:00:00Z`);
  const tomorrow = new Date(`${today}T00:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  if (d.getTime() === tomorrow.getTime()) return "Tomorrow";
  const month = d.toLocaleString("en-US", { month: "long", timeZone: "UTC" });
  return `${month} ${ordinal(d.getUTCDate())}, ${d.getUTCFullYear()}`;
}

/** The current day and minute in `zone`. */
function wallClockNow(zone: string): WallClock {
  return wallClock(Math.floor(Date.now() / 1000), zone);
}

/** `initial_date_time` when it's a timestamp a `Date` can hold. */
function initialTimestamp(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(new Date(value * 1000).getTime())
    ? value
    : undefined;
}

/**
 * Slack's datetimepicker: a date field and a time field side by side, each changing the value on
 * its own. The date field opens the datepicker's calendar and the time field the timepicker's
 * hourly list (its field and 22px wide). Picking either part fills in the other if it's empty (the time
 * now, or today) and sends the action straight away; "Clear selection" in either empties both.
 */
export function DateTimePicker({ element, blockId }: ElementProps<DateTimepicker>) {
  const { setValue, dispatch, timeZone } = useBlockKitConfig();
  // Slack's docs describe a dialog for this picker's `confirm`, but it shows none: a picked date or
  // time is sent at once (extra/actions/more-confirm and extra/modal/datetime-confirm, @day-pick and
  // @time-pick, 25 December 2026). The action still carries the object.
  const echo = useConfirmEcho(element.confirm);
  // Slack offers "Clear selection" in an actions block, and in an input block only where the
  // value may be left empty (contexts/datetimepicker/modal-input@open has none).
  const inInputBlock = useInInputBlock();
  const clearableInput = useInClearableInput();
  const invalid = useInvalidProps();
  const disabled = useDisabled();
  const required = useRequiredProps();
  const clearable = !inInputBlock || clearableInput;
  const zone = timeZone ?? "UTC";
  const initial = initialTimestamp(element.initial_date_time);
  const [value, setValueState] = useState<WallClock | undefined>(() =>
    initial !== undefined ? wallClock(initial, zone) : undefined,
  );
  const dateFieldRef = useRef<HTMLDivElement>(null);
  const dateRef = useFocusOnLoad<HTMLInputElement>(element);
  const timeFieldRef = useRef<HTMLLabelElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const actionId = element.action_id ?? "";
  const now = () => wallClockNow(zone);
  // The date half is the datepicker's field (`c-date_picker__select_input`,
  // contexts/datetimepicker/actions.reference.html.br): typed into, and selected when tabbed into
  // (`contexts/datetimepicker/actions@focus-field-1+dark`).
  const dateField = useDateField({
    inputRef: dateRef,
    focusOnLoad: element.focus_on_load,
    display: value ? formatDay(value.date, now().date) : "",
    onType: (date) => {
      if (date === value?.date) return;
      change({ date, time: value?.time ?? now().time });
    },
  });

  useClientLayoutEffect(() => {
    if (initial !== undefined) {
      setValue(blockId, actionId, {
        type: "datetimepicker",
        selected_date_time: initial,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function change(next: WallClock | undefined) {
    setValueState(next);
    const selected = next ? fromWallClock(next.date, next.time, zone) : null;
    setValue(blockId, actionId, { type: "datetimepicker", selected_date_time: selected });
    dispatch({
      type: "datetimepicker",
      action_id: actionId,
      block_id: blockId,
      selected_date_time: selected,
      // Slack echoes the element's initial_date_time back in the action.
      ...(element.initial_date_time !== undefined
        ? { initial_date_time: element.initial_date_time }
        : {}),
      ...echo,
    });
  }

  /**
   * As in the datepicker, only a day picked with the keyboard hands focus back to the field; a press
   * leaves nothing focused (`contexts/datetimepicker/actions@pick`).
   */
  function pickDate(date: string, pointer: boolean) {
    if (pointer) dateField.setOpen(false);
    else dateField.close();
    // Slack fills an empty time with the current one, to the minute.
    change({ date, time: value?.time ?? now().time });
  }

  function pickTime(time: string) {
    combo.setOpen(false);
    change({ date: value?.date ?? now().date, time });
  }

  function clear() {
    dateField.setOpen(false);
    combo.setOpen(false);
    change(undefined);
  }

  const [query, setQuery] = useState("");
  // "Clear selection" leads the list once a time is chosen, until something else is typed.
  const showClear =
    clearable && value !== undefined && (query.trim() === "" || query === formatTime(value.time));
  const rows = [...(showClear ? [CLEAR] : []), ...TIMES];
  const combo = useCombobox({
    query,
    onQueryChange: setQuery,
    count: rows.length,
    // As in the time picker, Slack opens the list with nothing highlighted, even with a time from it
    // chosen, so the first ArrowDown goes to the top: "Clear selection" in a message, 12:00 AM in a
    // modal (contexts/datetimepicker/actions@keyboard and modal-input@submit, 25 December 2026). The
    // same when a key opens it (actions@enter-opens, @space-opens and @arrow-opens).
    initialIndex: -1,
    // Recorded in the time picker, whose list this is.
    wheelClears: true,
    enterOpens: true,
    onChoose: (i) => {
      const row = rows[i];
      if (row === CLEAR) clear();
      else if (row) pickTime(row);
    },
    onSubmitQuery: (typed, edited) => {
      const time = parseTime(typed);
      // The chosen time as the list opened with it wasn't typed.
      if (time && edited) pickTime(time);
    },
    listRef,
    highlightOnType: false,
  });

  // As in the timepicker, the open field holds the chosen time as text, selected, so typing
  // replaces it (contexts/datetimepicker/actions@keyboard). The text is selected once it's in
  // the field, a render after the query is set. A key typed in the closed field has replaced the
  // time already (actions@space-opens).
  const selectOnOpen = useRef(false);
  useEffect(() => {
    if (!combo.open || !value || combo.wasEdited()) return;
    selectOnOpen.current = true;
    setQuery(formatTime(value.time));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [combo.open]);
  useChosenInView(combo.open, listRef);
  useClientLayoutEffect(() => {
    if (!selectOnOpen.current) return;
    selectOnOpen.current = false;
    combo.inputRef.current?.select();
  }, [query]);

  const timeDisplay = value ? formatTime(value.time) : undefined;
  // Slack names the time half after the picker: "Date and time Time" on its own, the input
  // block's label then "Time" in an input block (contexts/datetimepicker/actions and
  // modal-input). In a block, the label is read from the element that shows it, as the
  // timepicker's is, with the field's own "Time" after it.
  const labelId = useInputLabelId();
  const timeId = useId();
  const dateId = useId();
  const timeName = labelId ? "Time" : "Date and time Time";
  const timeLabelledBy = labelId ? `${labelId} ${timeId}` : undefined;
  const named = combo.inputProps(timeDisplay, "Time", timeName);
  const input = timeLabelledBy
    ? { ...named, id: timeId, "aria-labelledby": timeLabelledBy }
    : named;
  // As in the timepicker, the chosen time is drawn in a layer over the field (Slack's
  // `c-select_input__content`) until the list opens for typing.
  const overlay = timeDisplay !== undefined && !combo.open;

  return (
    <div
      className="sbk-datetimepicker"
      role="group"
      {...(labelId ? { "aria-labelledby": labelId } : { "aria-label": "Date and time" })}
    >
      <div className="sbk-datetimepicker__row">
        <div className="sbk-datetimepicker__column">
          <div
            className="sbk-datepicker sbk-datepicker--medium"
            ref={dateFieldRef}
            role="group"
            id={dateId}
            aria-label={labelId ? "Date" : "Date and time Date"}
            aria-labelledby={labelId && `${labelId} ${dateId}`}
          >
            <DateField field={dateField} placeholder="Select a date" invalid={invalid} />
          </div>
        </div>
        <div className="sbk-datetimepicker__column">
          {/* A label, so a press on the icons or padding lands in the input as on Slack's field. */}
          <label
            ref={timeFieldRef}
            className="sbk-datetimepicker__control sbk-datetimepicker__control--time"
          >
            <FontIcon className="sbk-datetimepicker__icon" icon="clock">
              <ClockIcon />
            </FontIcon>
            <input
              {...input}
              {...required}
              {...invalid}
              {...disabled}
              className={`sbk-datetimepicker__input${overlay ? " sbk-datetimepicker__input--behind" : ""}`}
            />
            <ChevronDownIcon className="sbk-datetimepicker__chevron" />
            {overlay && (
              <span className="sbk-datetimepicker__content" aria-hidden="true">
                <span className="sbk-datetimepicker__content-text" dir="ltr">
                  {timeDisplay}
                </span>
              </span>
            )}
          </label>
          <p className="sbk-datetimepicker__timezone">{`Time zone: ${timeZoneLabel(zone)}`}</p>
        </div>
      </div>
      {dateField.open && (
        <CalendarPopover
          anchorRef={dateFieldRef}
          value={value?.date}
          today={now().date}
          onSelect={pickDate}
          onClear={clearable && value ? clear : undefined}
          {...dateField.popoverProps}
          // Measured in Block Kit Builder: here the calendar's right edge sits 4px inside the
          // date field's.
          offsetX={-4}
        />
      )}
      {combo.open && (
        <Popover
          anchorRef={timeFieldRef}
          onDismiss={() => combo.setOpen(false)}
          offsetX={-12}
          gap={MENU_GAP}
        >
          <div
            className="sbk-timepicker__menu"
            {...combo.listProps({ label: timeName, labelledBy: timeLabelledBy })}
            ref={listRef}
          >
            {rows.map((row, i) => (
              <div
                key={row}
                role="option"
                aria-selected={row === value?.time}
                className={`sbk-timepicker__option${row === CLEAR ? " sbk-timepicker__option--clear" : ""}${row === value?.time ? " sbk-timepicker__option--selected" : ""}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  if (row === CLEAR) return clear();
                  // As in the timepicker, a clicked time leaves nothing focused in Slack, and Enter
                  // keeps the focus (extra/actions/more-confirm@time-pick, datetime-confirm@time-pick).
                  combo.inputRef.current?.blur();
                  pickTime(row);
                }}
                {...combo.optionProps(i)}
              >
                {row === value?.time && <SelectCheck />}
                {row === CLEAR ? "Clear selection" : <span dir="ltr">{formatTime(row)}</span>}
              </div>
            ))}
            {combo.listRoom}
          </div>
        </Popover>
      )}
    </div>
  );
}
