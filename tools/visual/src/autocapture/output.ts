/** What a capture run hands to drift.ts and import.ts. */
import type { DriftReport, LeftOut } from "../drift";
import { parseReferenceName } from "../names";
import type { CaptureFile } from "../recordings";
import type { Item } from "./items";

const pick = <T>(record: Record<string, T>, keep: Set<string>) =>
  Object.fromEntries(Object.entries(record).filter(([name]) => keep.has(name)));

/** The references a run asked for: a probe item's are the ones it lists. */
const askedFor = (items: Item[]) => new Set(items.flatMap((i) => i.references ?? [i.name]));

/**
 * The part of what the page recorded that this run asked for. capture.js keys an Actions Preview
 * recording by the reference name without its theme and width.
 */
export function selectCaptured(output: CaptureFile, items: Item[]): CaptureFile {
  const names = askedFor(items);
  const recordings = new Set(items.map((i) => i.name.replace(/\+(mobile|full|dark)/g, "")));
  return {
    references: pick(output.references, names),
    actions: pick(output.actions, recordings),
    behaviour: pick(output.behaviour, recordings),
  };
}

/**
 * What the run left out, for the report to name: the references the page recorded that
 * selectCaptured drops, and the items the Builder can't show (`cannot`, items.ts `notCapturable`).
 * A probe run in another theme or width takes all its snapshots there, also one that has a
 * reference only in light at desktop width, or none yet.
 */
export function leftOut(
  output: CaptureFile,
  items: Item[],
  cannot: Map<string, string>,
): LeftOut[] {
  const names = askedFor(items);
  return [
    ...Object.keys(output.references)
      .filter((name) => !names.has(name))
      .map((name) => ({
        name,
        why: "captured with a probe's other snapshots, no committed reference",
      })),
    ...[...cannot].map(([name, why]) => ({ name, why })),
  ].toSorted((a, b) => a.name.localeCompare(b.name));
}

/**
 * The drifted references the pixel check couldn't compare (drift.ts --pixels gave up on rendering
 * one side): their pixels are unknown, so they are listed and never imported.
 */
export const notCompared = (report: DriftReport): string[] =>
  report.drifted.filter((d) => d.pixels?.error !== undefined).map((d) => d.name);

/** A reference imported only because its `@pick` or `@open` partner is: `name` goes in with `with`. */
export interface Partner {
  name: string;
  with: string;
}

/**
 * The names to import (toImport), and which of them are in only as a partner. A `@pick` goes with
 * its fixture's captured `@open`, and an `@open` with its fixture's captured `@pick`s: compare.ts
 * reads a pick's list from the `@open` only when both come from one capture run
 * (sameCaptureRun.ts), and the pixel check judged the pick against the captured `@open`.
 */
function selectImport(
  capture: CaptureFile,
  report: DriftReport,
): { keep: Set<string>; partners: Partner[] } {
  const unknown = new Set(notCompared(report));
  const keep = new Set([
    ...report.drifted.map((d) => d.name).filter((name) => !unknown.has(name)),
    ...report.payloadChanged.map((p) => p.name),
    ...report.new,
  ]);
  const captured = Object.keys(capture.references);
  const partners: Partner[] = [];
  // Iterating the set while adding to it also visits each partner's own partners.
  for (const name of keep) {
    const { fixture, interaction } = parseReferenceName(name);
    const candidates =
      interaction === "pick"
        ? [`${fixture}@open`]
        : name === `${fixture}@open`
          ? captured.filter((n) => {
              const other = parseReferenceName(n);
              return other.fixture === fixture && other.interaction === "pick";
            })
          : [];
    for (const partner of candidates) {
      if (keep.has(partner) || !(partner in capture.references) || unknown.has(partner)) continue;
      keep.add(partner);
      partners.push({ name: partner, with: name });
    }
  }
  return { keep, partners: partners.toSorted((a, b) => a.name.localeCompare(b.name)) };
}

/**
 * What import.ts should write: the references that drifted, are new or were captured from a
 * changed payload, and every recording. After the pixel check `drifted` holds only what moves
 * pixels; what drifted in markup only, and what couldn't be compared, is left out, except a
 * `@pick` or `@open` that goes in with its partner (importPartners). An unchanged reference is
 * left out so it keeps the day it was captured in the lock.
 */
export function toImport(capture: CaptureFile, report: DriftReport): CaptureFile {
  return { ...capture, references: pick(capture.references, selectImport(capture, report).keep) };
}

/** The references toImport takes only because a `@pick` or `@open` partner of theirs goes in. */
export const importPartners = (capture: CaptureFile, report: DriftReport): Partner[] =>
  selectImport(capture, report).partners;

export const isEmpty = (capture: CaptureFile) =>
  [capture.references, capture.actions, capture.behaviour].every(
    (r) => Object.keys(r).length === 0,
  );
