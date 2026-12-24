import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { ordinal } from "../dateFormat";
import { isShortcut } from "../isShortcut";
import { sidewaysKey } from "../sidewaysKey";

export interface CalendarProps {
  /** `YYYY-MM-DD`, or undefined for no selection. */
  value?: string;
  /** The day to mark as today, and to open on without a value. The viewer's own day by default. */
  today?: string;
  /** `pointer` is true for a press with the mouse or a finger, false for Enter or Space. */
  onSelect: (date: string, pointer: boolean) => void;
  /** When given (and a date is selected), a "Clear selection" footer is shown, as in Slack. */
  onClear?: () => void;
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

function toISO(y: number, m: number, d: number) {
  return `${y}-${pad(m + 1)}-${pad(d)}`;
}

function todayISO() {
  const now = new Date();
  return toISO(now.getFullYear(), now.getMonth(), now.getDate());
}

/**
 * The header's arrows: our own drawings, tuned against Slack's pixels. Each is a round-capped,
 * round-joined chevron stroked in the text color in a 20-unit box drawn at 20px; a year is two.
 */
const NAV_ICONS = {
  "previous-year": {
    d: "M10.28 2.42L2.84 10L10.28 17.58M16.48 2.42L9.04 10L16.48 17.58",
    width: 1.54,
  },
  "previous-month": { d: "M13.74 2.38L6.12 10L13.74 17.62", width: 1.51 },
  "next-month": { d: "M6.26 2.38L13.88 10L6.26 17.62", width: 1.51 },
  "next-year": {
    d: "M9.72 2.42L17.16 10L9.72 17.58M3.52 2.42L10.96 10L3.52 17.58",
    width: 1.54,
  },
} as const;

/** A header button that turns the calendar; the header's toolbar passes the rest of its props. */
function NavButton({
  icon,
  label,
  ...props
}: {
  icon: keyof typeof NAV_ICONS;
  label: string;
  tabIndex: number;
  onClick: () => void;
  onFocus: () => void;
}) {
  return (
    <button type="button" className="sbk-calendar__nav" aria-label={label} {...props}>
      <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">
        <path
          d={NAV_ICONS[icon].d}
          fill="none"
          stroke="currentColor"
          strokeWidth={NAV_ICONS[icon].width}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

/** A day's name in full, as Slack labels its day buttons: "Saturday, April 28th, 1990". */
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function dayLabel(iso: string): string {
  const [y = 0, m = 1, d = 1] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  const weekday = date.toLocaleString("en-US", { weekday: "long", timeZone: "UTC" });
  const month = date.toLocaleString("en-US", { month: "long", timeZone: "UTC" });
  return `${weekday}, ${month} ${ordinal(d)}, ${y}`;
}

/** The day `delta` days after the `YYYY-MM-DD` date, as `YYYY-MM-DD`. */
function addDays(iso: string, delta: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return toISO(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/** Days the arrow keys move the focused day: a day sideways, a week up or down. */
const ARROW_DAYS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
};

/** The header's buttons in order, with the months each moves the calendar by. */
const NAV = [
  { icon: "previous-year", label: "Previous year", months: -12 },
  { icon: "previous-month", label: "Previous month", months: -1 },
  { icon: "next-month", label: "Next month", months: 1 },
  { icon: "next-year", label: "Next year", months: 12 },
] as const;

/**
 * The header: the month between its buttons, a toolbar with one tab stop, as Slack's is
 * (contexts/datepicker/actions@open). Tab lands on the button used last, at first Previous year.
 * Slack's keys inside it aren't recorded, so these are the WAI-ARIA toolbar's: Left and Right move
 * between the buttons, round the ends, and Home and End go to the first and the last.
 */
function CalendarHeader({ month, go }: { month: string; go: (months: number) => void }) {
  const [stop, setStop] = useState(0);

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (isShortcut(e)) return;
    const keys: Record<string, number> = {
      ArrowLeft: (stop + NAV.length - 1) % NAV.length,
      ArrowRight: (stop + 1) % NAV.length,
      Home: 0,
      End: NAV.length - 1,
    };
    const next = keys[sidewaysKey(e)];
    if (next === undefined) return;
    e.preventDefault();
    e.currentTarget.querySelectorAll("button")[next]?.focus();
  }

  const buttons = NAV.map(({ icon, label, months }, i) => (
    <NavButton
      key={icon}
      icon={icon}
      label={label}
      tabIndex={i === stop ? 0 : -1}
      onClick={() => go(months)}
      onFocus={() => setStop(i)}
    />
  ));
  return (
    <div
      className="sbk-calendar__header"
      role="toolbar"
      aria-orientation="horizontal"
      aria-label="Navigation"
      onKeyDown={onKeyDown}
    >
      {buttons.slice(0, 2)}
      <span className="sbk-calendar__label">{month}</span>
      {buttons.slice(2)}
    </div>
  );
}

/** A month grid matching Slack's `c-date_picker_calendar`: a bordered 7-column grid of 44×42
 * day cells, a ring around today, and solid blue for the selected day. The grid is one tab stop:
 * the focused day (the selected one, else today, else the 1st) takes Tab, and the arrow keys move
 * it a day or a week, turning the month when they cross its edge. */
export function Calendar({ value, onSelect, onClear, today = todayISO() }: CalendarProps) {
  // Read as a day, not a moment, so the month is that day's in every zone.
  const [openedOn] = useState(() => new Date(`${value || today}T00:00:00Z`));
  const [year, setYear] = useState(() => openedOn.getUTCFullYear());
  const [month, setMonth] = useState(() => openedOn.getUTCMonth());
  const [focused, setFocused] = useState(value || today);
  const gridRef = useRef<HTMLDivElement>(null);
  // Set once the arrow keys move the focused day, which then shows like a hovered one, as Slack's
  // keyboard-active day does; Firefox doesn't count that script-moved focus as `:focus-visible`.
  const [keyboard, setKeyboard] = useState(false);
  // Only the keyboard moves DOM focus; a month turned with the arrow buttons leaves it alone.
  const moveFocus = useRef(false);

  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    gridRef.current?.querySelector<HTMLElement>(`[data-date="${focused}"]`)?.focus();
  }, [focused, year, month]);

  function onGridKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (isShortcut(e)) return;
    const delta = ARROW_DAYS[sidewaysKey(e)];
    if (delta === undefined) return;
    e.preventDefault();
    setKeyboard(true);
    const next = addDays(focused, delta);
    const [y = year, m = month + 1] = next.split("-").map(Number);
    moveFocus.current = true;
    setFocused(next);
    if (y !== year || m - 1 !== month) {
      setYear(y);
      setMonth(m - 1);
    }
  }

  // The focused day stays in the shown month: turning the month with the buttons moves it there.
  const shown = toISO(year, month, 1).slice(0, 7);
  const tabStop = focused.startsWith(shown) ? focused : toISO(year, month, 1);

  const first = new Date(Date.UTC(year, month, 1));
  const startWeekday = first.getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells: (number | null)[] = [
    ...Array(startWeekday).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  const weeks = Array.from({ length: Math.ceil(cells.length / 7) }, (_, w) =>
    cells.slice(w * 7, w * 7 + 7),
  );
  const lastRow = Math.floor((startWeekday + daysInMonth - 1) / 7);
  const lastRowFull = (startWeekday + daysInMonth) % 7 === 0;

  /** The grid's outer corners a day sits on, which Slack rounds. */
  function corners(day: number): string[] {
    const at = startWeekday + day - 1;
    const row = Math.floor(at / 7);
    const col = at % 7;
    const out: string[] = [];
    if (day === 1 || (row === 1 && col === 0)) out.push("top-left");
    if (row === 0 && col === 6) out.push("top-right");
    if (row === lastRow && col === 0) out.push("bottom-left");
    if (day === daysInMonth || (!lastRowFull && row === lastRow - 1 && col === 6))
      out.push("bottom-right");
    return out;
  }

  function go(delta: number) {
    const d = new Date(Date.UTC(year, month + delta, 1));
    setYear(d.getUTCFullYear());
    setMonth(d.getUTCMonth());
  }

  const monthLabel = first.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

  return (
    <>
      <div className="sbk-calendar">
        <CalendarHeader month={monthLabel} go={go} />
        {/* Slack's `c-calendar_month`: a read-only grid named after the month, a column header per
            weekday, and each day a gridcell around its button
            (contexts/datepicker/actions@open). Rows and cells are `display: contents`, so the
            days stay items of the CSS grid. */}
        <div role="grid" aria-readonly="true" aria-label={monthLabel}>
          <div className="sbk-calendar__weekdays" role="row">
            {WEEKDAYS.map((w) => (
              <span key={w} role="columnheader" aria-label={w}>
                {w.slice(0, 2)}
              </span>
            ))}
          </div>
          <div
            className={`sbk-calendar__grid${keyboard ? " sbk-calendar__grid--keyboard" : ""}`}
            ref={gridRef}
            onKeyDown={onGridKeyDown}
            onPointerDown={() => setKeyboard(false)}
          >
            {weeks.map((week, w) => (
              <div key={w} role="row" className="sbk-calendar__week">
                {week.map((day, d) => {
                  const i = w * 7 + d;
                  if (day === null)
                    return (
                      <span
                        key={i}
                        role="gridcell"
                        className="sbk-calendar__cell sbk-calendar__cell--empty"
                      />
                    );
                  const iso = toISO(year, month, day);
                  const classes = [
                    "sbk-calendar__cell",
                    ...corners(day).map((c) => `sbk-calendar__cell--${c}`),
                  ];
                  if (iso === value) classes.push("sbk-calendar__cell--selected");
                  if (iso === today) classes.push("sbk-calendar__cell--today");
                  if (iso === tabStop) classes.push("sbk-calendar__cell--active");
                  return (
                    <span
                      key={iso}
                      role="gridcell"
                      aria-selected={iso === value}
                      className="sbk-calendar__day"
                    >
                      <button
                        type="button"
                        className={classes.join(" ")}
                        aria-current={iso === today ? "date" : undefined}
                        data-date={iso}
                        aria-label={dayLabel(iso)}
                        tabIndex={iso === tabStop ? 0 : -1}
                        onFocus={() => setFocused(iso)}
                        // A click from Enter or Space has no presses to count (`detail` 0).
                        onClick={(e) => onSelect(iso, e.detail > 0)}
                      >
                        {day}
                      </button>
                    </span>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
      {/* Slack's `c-date_picker__clear_selection_container` sits below the calendar box, across the
          whole popup. */}
      {onClear && value && (
        <div className="sbk-calendar__footer">
          <button type="button" className="sbk-calendar__clear" onClick={onClear}>
            Clear selection
          </button>
        </div>
      )}
    </>
  );
}
