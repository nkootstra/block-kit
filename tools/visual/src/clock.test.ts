import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import { referenceClock } from "./clock";
import { readReference } from "./referenceFile";

const timeField = (shown: string) =>
  '<div class="c-select_input__content c-time_picker__select_input_content" ' +
  `data-qa="bk_datetime_picker_time_picker-input-content"><span style="width:65px">${shown}</span></div>`;

describe("referenceClock", () => {
  it("goes back to the minute a datetimepicker shows when the pick came before the snapshot's minute", () => {
    // Picked at 10:01:5x PM in Amsterdam, snapped at 10:02:01 PM: Slack shows 10:01 PM.
    expect(
      referenceClock(timeField("10:01 PM"), new Date("2026-12-13T21:02:01.169Z")).toISOString(),
    ).toBe("2026-12-13T21:01:59.999Z");
  });

  it("keeps the capture time when the time shown is that minute", () => {
    expect(
      referenceClock(timeField("10:02 PM"), new Date("2026-12-13T21:02:09.569Z")).toISOString(),
    ).toBe("2026-12-13T21:02:09.569Z");
  });

  it("keeps the capture time when nothing shows a time of day", () => {
    expect(referenceClock("<div></div>", new Date("2026-12-13T21:02:01.169Z")).toISOString()).toBe(
      "2026-12-13T21:02:01.169Z",
    );
  });

  it("keeps the capture time when the time shown is not one of the minutes just before it", () => {
    // 7:30 PM is a time someone chose, not the clock at the pick.
    expect(
      referenceClock(timeField("7:30 PM"), new Date("2026-12-13T21:02:01.169Z")).toISOString(),
    ).toBe("2026-12-13T21:02:01.169Z");
  });

  it("keeps the capture time when the time shown is two minutes before it", () => {
    // A pick comes seconds before the snapshot: 10:00 PM at a 10:02 PM capture is a time Slack
    // filled in some other way (rounded down to a step, say), which the comparison must see.
    expect(
      referenceClock(timeField("10:00 PM"), new Date("2026-12-13T21:02:01.169Z")).toISOString(),
    ).toBe("2026-12-13T21:02:01.169Z");
  });

  it("reads the minute Slack filled in for the recaptured @pick+mobile reference", async () => {
    // Its time field shows 7:12 PM in Amsterdam, the minute it was captured in (18:12:12 UTC);
    // read against a snapshot in the next minute, the clock goes back to 7:12 PM.
    const html = await readReference(
      join(import.meta.dir, "../../../fixtures"),
      "extra/fidelity/datetimepicker/empty@pick+mobile",
    );
    expect(referenceClock(html, new Date("2026-12-18T18:12:12.225Z")).toISOString()).toBe(
      "2026-12-18T18:12:12.225Z",
    );
    expect(referenceClock(html, new Date("2026-12-18T18:13:01.169Z")).toISOString()).toBe(
      "2026-12-18T18:12:59.999Z",
    );
  });
});
