import { describe, expect, test } from "bun:test";
import { sameCaptureRun } from "./sameCaptureRun";

describe("sameCaptureRun", () => {
  test("takes two references captured within a day as one run, in either order", () => {
    expect(sameCaptureRun("2026-12-14T09:00:59.541Z", "2026-12-14T09:01:15.191Z")).toBe(true);
    expect(sameCaptureRun("2026-12-14T23:00:00.000Z", "2026-12-14T09:21:00.000Z")).toBe(true);
    expect(sameCaptureRun("2026-12-14T09:00:00.000Z", "2026-12-13T09:00:00.000Z")).toBe(true);
  });

  test("tells apart references captured more than a day apart", () => {
    expect(sameCaptureRun("2026-12-14T09:00:00.000Z", "2026-12-15T09:01:00.000Z")).toBe(false);
    expect(sameCaptureRun("2026-12-14T09:00:00.000Z", "2026-11-16T10:00:00.000Z")).toBe(false);
  });

  test("can't tell a run without both capture times", () => {
    expect(sameCaptureRun(undefined, "2026-12-14T09:00:00.000Z")).toBe(false);
    expect(sameCaptureRun("2026-12-14T09:00:00.000Z", undefined)).toBe(false);
    expect(sameCaptureRun("not a time", "2026-12-14T09:00:00.000Z")).toBe(false);
  });
});
