/** The pixel check a capture run gives its drift report (main.ts), and what it keeps of it. */
import { createHash } from "node:crypto";
import { type DriftReport, type PixelChange, pixelSides, withPixels } from "../drift";

/** A pixel check the session keeps, so `--import` takes what the report listed. */
export interface SavedPixels {
  key: string;
  changes: PixelChange[];
}

/** Renders ours against both sides of the drifted references (drift.ts checkPixels). */
export type CheckPixels = (
  drifted: string[],
  committed: Map<string, string>,
  captured: Map<string, string>,
) => Promise<PixelChange[]>;

/**
 * Identifies what a pixel check read: the commit and working tree that render ours (`code`), and
 * both sides of every reference it compares.
 */
export function pixelKey(
  code: string,
  drifted: readonly string[],
  committed: ReadonlyMap<string, string>,
  captured: ReadonlyMap<string, string>,
): string {
  const sides = pixelSides(drifted, committed, captured);
  return createHash("sha256")
    .update(code)
    .update(JSON.stringify([drifted, [...sides.committed], [...sides.captured]]))
    .digest("hex");
}

/**
 * The report with `drifted` split into what moves pixels and what drifted in markup only. A saved
 * check of the same `key` is taken instead of rendering again, unless it couldn't compare some
 * reference: that one is tried again. Returns what to save, if anything: never a check with a
 * reference it couldn't compare.
 */
export async function pixelReport(options: {
  report: DriftReport;
  committed: Map<string, string>;
  captured: Map<string, string>;
  key: string;
  saved: SavedPixels | undefined;
  check: CheckPixels;
}): Promise<{ report: DriftReport; reused: boolean; save?: SavedPixels }> {
  const { report, committed, captured, key, saved, check } = options;
  if (saved?.key === key && saved.changes.every((c) => c.error === undefined))
    return { report: withPixels(report, saved.changes), reused: true };
  const changes = await check(
    report.drifted.map((d) => d.name),
    committed,
    captured,
  );
  const complete = changes.every((c) => c.error === undefined);
  return {
    report: withPixels(report, changes),
    reused: false,
    ...(complete && { save: { key, changes } }),
  };
}
