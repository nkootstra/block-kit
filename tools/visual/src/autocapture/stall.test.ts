import { describe, expect, it } from "bun:test";
import { stallWatch } from "./stall";

describe("stallWatch", () => {
  it("reports a stall once the signature has not changed for the timeout", () => {
    const watch = stallWatch(60_000);
    expect(watch.check("recorded=3 seq=1", 0)).toBeUndefined();
    expect(watch.check("recorded=3 seq=1", 59_999)).toBeUndefined();
    expect(watch.check("recorded=3 seq=1", 60_000)).toBe(
      "stalled: no progress for 1 min (recorded=3 seq=1)",
    );
  });

  it("counts a changed signature (a new record or instruction) as progress", () => {
    const watch = stallWatch(60_000);
    watch.check("recorded=3 seq=1", 0);
    expect(watch.check("recorded=4 seq=1", 50_000)).toBeUndefined();
    expect(watch.check("recorded=4 seq=1", 100_000)).toBeUndefined();
    expect(watch.check("recorded=4 seq=1", 110_000)).toContain("stalled");
  });

  it("never reports with a timeout of 0", () => {
    const watch = stallWatch(0);
    expect(watch.check("a", 0)).toBeUndefined();
    expect(watch.check("a", 10 ** 9)).toBeUndefined();
  });
});
