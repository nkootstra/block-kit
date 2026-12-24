/** The zone the references were captured in, as the playground renders them (RenderOnly.tsx). */
const CAPTURE_ZONE = "Europe/Amsterdam";

/**
 * What makes a rendering read the clock, in a payload: a datetimepicker, which fills in the time when
 * a date is picked, and a date, in rich text or as mrkdwn's `<!date^…>`, which can say "Yesterday" or
 * "9 months ago" and leaves out the year of a day within six months.
 */
const READS_CLOCK = /"type":"(?:datetimepicker|date)"|!date\^/;

/** Whether what `payload` shows depends on the moment it is rendered. */
export const readsClock = (payload: unknown): boolean =>
  READS_CLOCK.test(JSON.stringify(payload) ?? "");

/** The time of day a datetimepicker's time field shows ("10:01 PM"). */
const TIME_SHOWN =
  /data-qa="bk_datetime_picker_time_picker-input-content"[^>]*>(?:<[^>]+>)*\s*(\d{1,2}:\d{2}\s[AP]M)\s*</;

/**
 * How many minutes before the snapshot's a pick can have filled in the time: one, since the pick
 * comes seconds before the snapshot. A time further back is one Slack filled in some other way.
 */
const LOOK_BACK = 1;

const MINUTE = 60_000;
const wallTime = new Intl.DateTimeFormat("en-US", {
  timeZone: CAPTURE_ZONE,
  hour: "numeric",
  minute: "2-digit",
});
const sameText = (a: string, b: string) => a.replace(/\s/g, " ") === b.replace(/\s/g, " ");

/**
 * The moment ours reads for a reference captured at `capturedAt`. Slack fills in a datetimepicker's
 * time from its clock when a date is picked, a few seconds before the snapshot records
 * `capturedAt`: a pick at 10:01:58 PM snapped at 10:02:01 PM shows 10:01 PM. So when the time
 * field shows the minute before the capture's, the clock is the last moment of that
 * minute. Otherwise it is the capture time.
 */
export function referenceClock(html: string, capturedAt: Date): Date {
  const shown = TIME_SHOWN.exec(html)?.[1];
  if (!shown) return capturedAt;
  const minuteStart = Math.floor(capturedAt.getTime() / MINUTE) * MINUTE;
  for (let back = 1; back <= LOOK_BACK; back++) {
    const end = new Date(minuteStart - (back - 1) * MINUTE - 1);
    if (sameText(wallTime.format(end), shown)) return end;
  }
  return capturedAt;
}
