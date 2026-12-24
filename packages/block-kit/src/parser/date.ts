export interface FormatDateOptions {
  /** BCP 47 locale. Slack formats dates in the viewer's locale. Defaults to `en-US`. */
  locale?: string;
  /** IANA time zone. Defaults to the runtime's zone. */
  timeZone?: string;
  /**
   * The moment the date is read, for `{ago}`, the `_pretty` variants and whether to show the year.
   * Defaults to `Date.now()`.
   */
  now?: number;
}

const TOKEN_RE =
  /\{(date_num|date_slash|date_long_full|date_long_pretty|date_long|date_pretty|date_short_pretty|date_short|date|day_divider_pretty|time_secs|time|ago)\}/g;

/**
 * How close a date is, in days before or after now, for Slack to leave its year out. Its docs say
 * "less than six months"; dates every two hours, captured 24 December 2026, put the limit between
 * 181 days and 23 hours and 182 days and 1 hour, counted from the moment itself in both directions.
 */
const NEAR_DAYS = 182;

/**
 * Formats a `<!date^...>` token string the way Slack does, e.g.
 * `formatSlackDate(1392734382, "{date_short} at {time}")` → `Feb 18, 2014 at 6:39 AM`.
 * Unknown `{tokens}` are left as they are.
 */
export function formatSlackDate(
  timestamp: number,
  format: string,
  options: FormatDateOptions = {},
): string {
  const locale = options.locale ?? "en-US";
  const timeZone = options.timeZone;
  const date = new Date(timestamp * 1000);
  // A payload's timestamp may be missing, not a number or out of range; there is no date to print.
  if (typeof format !== "string" || Number.isNaN(date.getTime())) return "";
  const now = options.now ?? Date.now();

  const fmt = (opts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { timeZone, ...opts }).format(date);
  const parts = (opts: Intl.DateTimeFormatOptions) =>
    Object.fromEntries(
      new Intl.DateTimeFormat(locale, { timeZone, ...opts })
        .formatToParts(date)
        .map((p) => [p.type, p.value]),
    ) as Record<string, string>;

  const ordinalDay = () => {
    const day = Number(parts({ day: "numeric" }).day);
    return locale.startsWith("en") ? `${day}${ordinalSuffix(day)}` : String(day);
  };
  const monthName = (month: "long" | "short") => parts({ month }).month ?? "";
  const year = () => parts({ year: "numeric" }).year ?? "";
  const relativeDay = () => relativeDayName(date, now, locale, timeZone);

  const near = Math.abs(date.getTime() - now) < NEAR_DAYS * 86_400_000;
  const dayOfMonth = () => `${monthName("long")} ${ordinalDay()}`;
  const date_ = () => (near ? dayOfMonth() : `${dayOfMonth()}, ${year()}`);
  const dateShort = () =>
    fmt({ month: "short", day: "numeric", year: near ? undefined : "numeric" });
  const weekday = () => parts({ weekday: "long" }).weekday;
  const dateLong = () => `${weekday()}, ${date_()}`;
  const dateLongFull = () => `${dayOfMonth()}, ${year()}`;
  // Not by how near the date is: on 24 December 2026 Slack left the year out of January 1st, 2026 and
  // wrote it for January 20th, 2027 (extra/fidelity/rich-text-date/tokens, day-names).
  // That it goes by the calendar year is inferred from those.
  const dayDivider = () => {
    const thisYear = new Intl.DateTimeFormat(locale, { timeZone, year: "numeric" });
    return thisYear.format(date) === thisYear.format(now)
      ? `${weekday()}, ${dayOfMonth()}`
      : dateLongFull();
  };

  const tokens: Record<string, () => string> = {
    date_num: () => {
      const p = parts({ year: "numeric", month: "2-digit", day: "2-digit" });
      return `${p.year}-${p.month}-${p.day}`;
    },
    date_slash: () => fmt({ year: "numeric", month: "2-digit", day: "2-digit" }),
    date: date_,
    date_pretty: () => relativeDay() ?? date_(),
    date_short: dateShort,
    date_short_pretty: () => relativeDay() ?? dateShort(),
    date_long: dateLong,
    date_long_full: dateLongFull,
    date_long_pretty: () => relativeDay() ?? dateLong(),
    day_divider_pretty: () => relativeDay() ?? dayDivider(),
    time: () => fmt({ hour: "numeric", minute: "2-digit" }),
    time_secs: () => fmt({ hour: "numeric", minute: "2-digit", second: "2-digit" }),
    ago: () => ago(date.getTime(), now, locale),
  };

  // A token's text is the same wherever it appears, so work each one out once: a format that
  // repeats its tokens shouldn't build new formatters for every copy.
  const done = new Map<string, string>();
  return format.replace(TOKEN_RE, (_, token: string) => {
    let text = done.get(token);
    if (text === undefined) {
      text = tokens[token]?.() ?? `{${token}}`;
      done.set(token, text);
    }
    return text;
  });
}

function ordinalSuffix(day: number): string {
  if (day % 100 >= 11 && day % 100 <= 13) return "th";
  return ["th", "st", "nd", "rd"][day % 10] ?? "th";
}

function relativeDayName(
  date: Date,
  now: number,
  locale: string,
  timeZone: string | undefined,
): string | null {
  const dayKey = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(d);
  const target = Date.parse(dayKey(date));
  const today = Date.parse(dayKey(new Date(now)));
  const diff = Math.round((target - today) / 86_400_000);
  if (diff < -1 || diff > 1) return null;
  const text = new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(diff, "day");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function ago(time: number, now: number, locale: string): string {
  const seconds = Math.round((time - now) / 1000);
  const abs = Math.abs(seconds);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "always" });
  if (abs < 60) return rtf.format(seconds, "second");
  if (abs < 3600) return rtf.format(Math.round(seconds / 60), "minute");
  if (abs < 86_400) return rtf.format(Math.round(seconds / 3600), "hour");
  if (abs < 2_592_000) return rtf.format(Math.round(seconds / 86_400), "day");
  // The nearest month, as Slack rounds it: 11 months and 12 days ago is "11 months ago", 11 months
  // and 17 days ago "12 months ago". A month is the Gregorian average, 30.436875 days, as moment.js
  // counts it; the past and the future round alike.
  if (abs < 31_536_000)
    return rtf.format(Math.sign(seconds) * Math.round(abs / 2_629_746), "month");
  return rtf.format(Math.round(seconds / 31_536_000), "year");
}
