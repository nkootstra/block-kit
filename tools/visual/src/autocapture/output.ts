/** What a capture run hands to drift.ts and import.ts. */
import type { DriftReport } from "../drift";
import { parseReferenceName } from "../names";
import type { CaptureFile } from "../recordings";
import type { Item } from "./items";

const pick = <T>(record: Record<string, T>, keep: Set<string>) =>
  Object.fromEntries(Object.entries(record).filter(([name]) => keep.has(name)));

/**
 * The part of what the page recorded that this run asked for. capture.js keys an Actions Preview
 * recording by the reference name without its theme and width.
 */
export function selectCaptured(output: CaptureFile, items: Item[]): CaptureFile {
  const names = new Set(items.flatMap((i) => i.references ?? [i.name]));
  const recordings = new Set(items.map((i) => i.name.replace(/\+(mobile|full|dark)/g, "")));
  return {
    references: pick(output.references, names),
    actions: pick(output.actions, recordings),
    behaviour: pick(output.behaviour, recordings),
  };
}

/**
 * The drifted references the pixel check couldn't compare (drift.ts --pixels gave up on rendering
 * one side): their pixels are unknown, so they are listed and never imported.
 */
export const notCompared = (report: DriftReport): string[] =>
  report.drifted.filter((d) => d.pixels?.error !== undefined).map((d) => d.name);

/**
 * What import.ts should write: the references that drifted, are new or were captured from a
 * changed payload, and every recording. After the pixel check `drifted` holds only what moves
 * pixels; what drifted in markup only, and what couldn't be compared, is left out. An unchanged
 * reference is left out so it keeps the day it was captured in the lock.
 *
 * A `@pick` goes with its fixture's captured `@open`, and an `@open` with its fixture's captured
 * `@pick`s: compare.ts reads a pick's list from the `@open` only when both come from one capture
 * run (sameCaptureRun.ts), and the pixel check judged the pick against the captured `@open`.
 */
export function toImport(capture: CaptureFile, report: DriftReport): CaptureFile {
  const unknown = new Set(notCompared(report));
  const keep = new Set([
    ...report.drifted.map((d) => d.name).filter((name) => !unknown.has(name)),
    ...report.payloadChanged.map((p) => p.name),
    ...report.new,
  ]);
  const captured = Object.keys(capture.references);
  for (const name of keep) {
    const { fixture, interaction } = parseReferenceName(name);
    const partners =
      interaction === "pick"
        ? [`${fixture}@open`]
        : name === `${fixture}@open`
          ? captured.filter((n) => {
              const other = parseReferenceName(n);
              return other.fixture === fixture && other.interaction === "pick";
            })
          : [];
    for (const partner of partners)
      if (partner in capture.references && !unknown.has(partner)) keep.add(partner);
  }
  return {
    ...capture,
    references: pick(capture.references, keep),
  };
}

export const isEmpty = (capture: CaptureFile) =>
  [capture.references, capture.actions, capture.behaviour].every(
    (r) => Object.keys(r).length === 0,
  );
