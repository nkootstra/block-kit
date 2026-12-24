import { describe, expect, it, vi } from "vitest";
import { formatSlackDate } from "./date";

// 2014-02-18T14:39:42Z, the example from Slack's docs.
const TS = 1392734382;
const opts = { locale: "en-US", timeZone: "UTC" };

describe("formatSlackDate", () => {
  it("formats the documented tokens", () => {
    expect(formatSlackDate(TS, "{date_num}", opts)).toBe("2014-02-18");
    expect(formatSlackDate(TS, "{date_slash}", opts)).toBe("02/18/2014");
    expect(formatSlackDate(TS, "{date}", opts)).toBe("February 18th, 2014");
    expect(formatSlackDate(TS, "{date_short}", opts)).toBe("Feb 18, 2014");
    expect(formatSlackDate(TS, "{date_long}", opts)).toBe("Tuesday, February 18th, 2014");
    expect(formatSlackDate(TS, "{time}", opts)).toBe("2:39 PM");
    expect(formatSlackDate(TS, "{time_secs}", opts)).toBe("2:39:42 PM");
  });

  // extra/fidelity/text-object/dates, and a date every two hours around both limits, captured
  // 24 December 2026.
  it("leaves the year out within 182 days, before and after", () => {
    const now = Date.parse("2026-12-24T18:54:50Z");
    const at = (time: string, format: string) =>
      formatSlackDate(Date.parse(time) / 1000, format, { ...opts, now });
    const short = (time: string) => at(time, "{date_short}");
    expect([short("2026-06-25T18:00:00Z"), short("2026-06-25T20:00:00Z")]).toEqual([
      "Jun 25, 2026",
      "Jun 25",
    ]);
    expect([short("2027-06-24T18:00:00Z"), short("2027-06-24T20:00:00Z")]).toEqual([
      "Jun 24",
      "Jun 24, 2027",
    ]);

    const near = "2026-11-30T09:53:20Z";
    expect(at(near, "{date} · {date_long}")).toBe("November 30th · Monday, November 30th");
    expect(at(near, "{date_pretty} · {date_short_pretty} · {date_long_pretty}")).toBe(
      "November 30th · Nov 30 · Monday, November 30th",
    );
    // The formats in figures always have it.
    expect(at(near, "{date_num} · {date_slash}")).toBe("2026-11-30 · 11/30/2026");
  });

  it("writes {date_long_full} with its year and without a weekday, however near", () => {
    const now = Date.parse("2026-12-24T12:00:00Z");
    const on = (day: string) =>
      formatSlackDate(Date.parse(`${day}T12:00:00Z`) / 1000, "{date_long_full}", { ...opts, now });
    expect(on("2026-11-30")).toBe("November 30th, 2026");
    expect(on("2025-01-20")).toBe("January 20th, 2025");
  });

  it("writes {day_divider_pretty} by the calendar year it is read in, in the reader's zone", () => {
    const at = (moment: string, now = "2026-12-24T18:00:00Z", timeZone = "UTC") =>
      formatSlackDate(Date.parse(moment) / 1000, "{day_divider_pretty}", {
        ...opts,
        timeZone,
        now: Date.parse(now),
      });
    expect(at("2026-12-23T12:00:00Z")).toBe("Yesterday");
    expect(at("2026-12-25T12:00:00Z")).toBe("Tomorrow");
    // This year has a weekday, however far away; any other year has the year instead, however near.
    expect(at("2026-01-01T12:00:00Z")).toBe("Thursday, January 1st");
    expect(at("2027-01-20T12:00:00Z")).toBe("January 20th, 2027");
    // 11 PM on New Year's Eve in New York is already the next year in UTC.
    expect(at("2027-01-01T04:00:00Z")).toBe("January 1st, 2027");
    expect(at("2027-01-01T04:00:00Z", undefined, "America/New_York")).toBe(
      "Thursday, December 31st",
    );
  });

  it("uses relative day names for _pretty tokens", () => {
    const now = (TS + 86_400) * 1000;
    expect(formatSlackDate(TS, "{date_pretty}", { ...opts, now })).toBe("Yesterday");
    // Two days away it is a date again, without its year.
    expect(formatSlackDate(TS, "{date_short_pretty}", { ...opts, now: now + 86_400_000 })).toBe(
      "Feb 18",
    );
  });

  it("formats {ago}", () => {
    expect(formatSlackDate(TS, "{ago}", { ...opts, now: (TS + 180) * 1000 })).toBe("3 minutes ago");
  });

  // Slack rounds to the nearest month: 11 months and 17 days back reads "12 months ago", 11 months
  // and 12 days back "11 months ago" (extra/fidelity/rich-text-date/mixed, captured 18 and 13
  // December, 14 November and 12 October 2026).
  it("rounds {ago} to the nearest month, as Slack does", () => {
    const jan1 = 1767261600; // 2026-01-01T10:00:00Z
    const ago = (now: string) => formatSlackDate(jan1, "{ago}", { ...opts, now: Date.parse(now) });
    expect(ago("2026-12-18T19:21:45Z")).toBe("12 months ago");
    expect(ago("2026-12-13T21:46:41Z")).toBe("11 months ago");
    expect(ago("2026-11-14T20:09:55Z")).toBe("10 months ago");
    expect(ago("2026-10-12T10:25:45Z")).toBe("9 months ago");
  });

  it("rounds a future {ago} the same way", () => {
    const jan1 = 1767261600; // 2026-01-01T10:00:00Z, 79 days and 10 hours after the clock below
    const now = Date.parse("2025-10-14T00:00:00Z");
    expect(formatSlackDate(jan1, "{ago}", { ...opts, now })).toBe("in 3 months");
  });

  it("keeps surrounding text and unknown tokens", () => {
    expect(formatSlackDate(TS, "Due {date_short} {nope}", opts)).toBe("Due Feb 18, 2014 {nope}");
  });
});

describe("formatSlackDate on hostile input", () => {
  // Each token built new Intl formatters, so a format repeating its tokens took seconds. Counting
  // the formatters catches a return to that on any machine, where a bound in milliseconds can't
  // tell it from a busy one.
  it("builds the formatters for a format's tokens once, however often they repeat", () => {
    const format = "{date_long_pretty} {date} {time}";
    const formatters = vi.spyOn(Intl, "DateTimeFormat");
    try {
      formatSlackDate(1392734382, format, { timeZone: "UTC", now: 0 });
      const once = formatters.mock.calls.length;
      formatters.mockClear();
      const out = formatSlackDate(1392734382, format.repeat(3_000), { timeZone: "UTC", now: 0 });
      expect(out.startsWith("Tuesday, February 18th, 2014 February 18th, 2014 2:39 PM")).toBe(true);
      expect(formatters.mock.calls.length).toBe(once);
    } finally {
      formatters.mockRestore();
    }
  });
});
