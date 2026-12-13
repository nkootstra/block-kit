/** What a capture run hands to drift.ts and import.ts. */
import type { DriftReport } from "../drift";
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
 * What import.ts should write: the references that drifted, are new or were captured from a
 * changed payload, and every recording. An unchanged reference is left out so it keeps the day it
 * was captured in the lock.
 */
export function toImport(capture: CaptureFile, report: DriftReport): CaptureFile {
  const keep = new Set([
    ...report.drifted.map((d) => d.name),
    ...report.payloadChanged.map((p) => p.name),
    ...report.new,
  ]);
  return {
    ...capture,
    references: pick(capture.references, keep),
  };
}

export const isEmpty = (capture: CaptureFile) =>
  [capture.references, capture.actions, capture.behaviour].every(
    (r) => Object.keys(r).length === 0,
  );
