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

const byName = (a: PixelChange, b: PixelChange) => a.name.localeCompare(b.name);

/**
 * The report with `drifted` split into what moves pixels and what drifted in markup only. A saved
 * check of the same `key` is taken instead of rendering again; only the references it couldn't
 * compare are rendered again. Returns what to save (every check, a reference it couldn't compare
 * included, so the next run tries only that one again), or nothing when the saved one stands.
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
  if (saved?.key === key) {
    const again = saved.changes.filter((c) => c.error !== undefined).map((c) => c.name);
    if (again.length === 0) return { report: withPixels(report, saved.changes), reused: true };
    const changes = [
      ...saved.changes.filter((c) => c.error === undefined),
      ...(await check(again, committed, captured)),
    ].toSorted(byName);
    return { report: withPixels(report, changes), reused: true, save: { key, changes } };
  }
  const changes = await check(
    report.drifted.map((d) => d.name),
    committed,
    captured,
  );
  return { report: withPixels(report, changes), reused: false, save: { key, changes } };
}
