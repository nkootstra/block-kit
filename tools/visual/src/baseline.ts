/**
 * What a comparison records in the baselines (fixtures/visual-baseline.<platform>.json and
 * fixtures/text-baseline.<platform>.json), shared by compare.ts, which updates them from the
 * fixtures it ran, and merge-baseline.ts, which updates them from the reports of a sharded run.
 */
import { join } from "node:path";
import type { SizeDifference } from "./boxSizes";
import type { ColorPair } from "./colorPairs";
import { parseReferenceName } from "./names";
import { listReferenceNames } from "./referenceFile";
import { type TextBaseline, type TextRunReport, updateTextBaseline } from "./textRuns";

/** A row of report.json: a reference that was compared, or why it couldn't be. */
export type Result = Compared | Failed;

/** No mismatch, so that nothing reads a failure as a number. */
export interface Failed {
  name: string;
  reference: { width: number; height: number };
  error: string;
}

export interface Compared {
  name: string;
  reference: { width: number; height: number };
  actual: { width: number; height: number };
  mismatch: number;
  ratio: number;
  error?: undefined;
  /** The text-run comparison. */
  text: TextRunReport;
  /** Slack's colors that ours draws in another (colorPairs.ts); absent when that wasn't checked. */
  colors?: ColorPair[];
  /** Boxes larger or smaller than Slack's (boxSizes.ts); absent when that wasn't checked. */
  sizes?: SizeDifference[];
  /** Where our controls' state styles differ from Slack's (stateStyles.ts); reported only. */
  stateStyles?: string[];
  /** Where our scroll containers differ from Slack's (scrollers.ts); reported only. */
  scrollers?: string[];
}

/** Each fixture's mismatch in percent, rounded to two decimals. */
export type Baseline = Record<string, number>;

export interface Baselines {
  visual: Baseline;
  text: TextBaseline;
}

/** Every reference's name (`<fixture>[@state][+variant]`), sorted. */
export async function referenceNames(fixtures: string): Promise<string[]> {
  return listReferenceNames(fixtures);
}

export const hasPixels = (r: Result): r is Compared => r.error === undefined;

export const percent = (r: Compared) => Math.round(r.ratio * 10_000) / 100;

/**
 * Whether a reference's pixel mismatch counts: recorded in the visual baseline, checked against it
 * and in the mean. A submitted modal's doesn't: Block Kit Builder doesn't validate a modal, so its
 * reference shows none of the errors we draw, and only its text findings are recorded.
 */
export const scoresPixels = (name: string) =>
  parseReferenceName(name).interaction !== "submit-errors";

/** The text-run findings of every fixture that rendered. */
export const textFindingsOf = (results: readonly Result[]): TextBaseline =>
  Object.fromEntries(
    results.flatMap((r) => (hasPixels(r) ? [[r.name, r.text.findings] as const] : [])),
  );

/**
 * How far, in percentage points, a fixture's mismatch may move before it counts as a regression or
 * an improvement. Linux CI renders the same commit identically from run to run, so this only leaves
 * room for the odd anti-aliased pixel.
 */
export const TOLERANCE = 0.1;

/**
 * The baselines after a run. A full run (every fixture) rewrites them, dropping removed fixtures; a
 * partial one only updates the fixtures it ran. `lowerOnly` keeps every recorded entry unless it
 * improved beyond the tolerance, and adds new fixtures, so it can't hide a regression. A fixture
 * that failed to render keeps its entry, or loses it in a full rewrite.
 */
export function updateBaselines(
  before: Baselines,
  results: readonly Result[],
  { full, lowerOnly, tolerance }: { full: boolean; lowerOnly: boolean; tolerance: number },
): Baselines {
  const next = full && !lowerOnly ? {} : { ...before.visual };
  for (const r of results) {
    if (!hasPixels(r)) continue;
    if (!scoresPixels(r.name)) {
      delete next[r.name];
      continue;
    }
    const previous = before.visual[r.name];
    if (lowerOnly && previous !== undefined && percent(r) >= previous - tolerance) continue;
    next[r.name] = percent(r);
  }
  return {
    visual: Object.fromEntries(Object.entries(next).toSorted(([a], [b]) => a.localeCompare(b))),
    text: updateTextBaseline(before.text, textFindingsOf(results), { full, lowerOnly }),
  };
}

/**
 * The results of a sharded run's slices, as one full run's. Throws unless they cover every
 * reference exactly once: a slice that is missing, or ran another commit's fixtures, would
 * otherwise drop fixtures from a full rewrite of the baselines.
 */
export function mergeReports(
  reports: readonly Result[][],
  references: readonly string[],
): Result[] {
  const merged = reports.flat();
  const seen = new Set<string>();
  const duplicated = new Set<string>();
  for (const r of merged) (seen.has(r.name) ? duplicated : seen).add(r.name);
  const expected = new Set(references);
  const missing = references.filter((name) => !seen.has(name));
  const unknown = [...seen].filter((name) => !expected.has(name));
  const problems = [
    ...(missing.length > 0 ? [`no result for ${missing.length}: ${list(missing)}`] : []),
    ...(unknown.length > 0 ? [`results without a reference: ${list(unknown)}`] : []),
    ...(duplicated.size > 0 ? [`more than one result: ${list([...duplicated])}`] : []),
  ];
  if (problems.length > 0) {
    throw new Error(
      `The reports don't cover the references once each:\n  ${problems.join("\n  ")}`,
    );
  }
  return merged.toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

const list = (names: readonly string[]) =>
  names.length > 10
    ? `${names.slice(0, 10).join(", ")} and ${names.length - 10} more`
    : names.join(", ");

/**
 * Where a platform's baselines live. The hinting-on comparison (compare.ts --hinting) keeps its own,
 * `<platform>-hinted`, since text drawn with hinting measures differently.
 */
export function baselineFiles(
  fixtures: string,
  platform: string,
  { hinting = false }: { hinting?: boolean } = {},
): { visual: string; text: string } {
  const name = hinting ? `${platform}-hinted` : platform;
  return {
    visual: join(fixtures, `visual-baseline.${name}.json`),
    text: join(fixtures, `text-baseline.${name}.json`),
  };
}

export interface Change {
  name: string;
  before: number;
  after: number;
}

export interface Changes {
  /** Beyond the tolerance above the baseline. */
  worse: Change[];
  /** Beyond the tolerance below it. */
  better: Change[];
  /** Failed to render. */
  failed: string[];
  /** Scored, but without a baseline entry. */
  unrecorded: string[];
  /** Fixtures compared against a baseline entry. */
  compared: number;
}

/** How a run's fixtures moved against a baseline (none: every fixture is unrecorded). */
export function changesAgainst(
  results: readonly Result[],
  baseline: Baseline | undefined,
  tolerance: number,
): Changes {
  const changes: Changes = { worse: [], better: [], failed: [], unrecorded: [], compared: 0 };
  for (const r of results) {
    if (!hasPixels(r)) {
      changes.failed.push(r.name);
      continue;
    }
    if (!scoresPixels(r.name)) continue;
    const before = baseline?.[r.name];
    if (before === undefined) {
      changes.unrecorded.push(r.name);
      continue;
    }
    changes.compared++;
    const after = percent(r);
    if (after > before + tolerance) changes.worse.push({ name: r.name, before, after });
    else if (after < before - tolerance) changes.better.push({ name: r.name, before, after });
  }
  return changes;
}

/** A Markdown summary of `changesAgainst`, for a CI job's step summary. */
export function changesMarkdown(title: string, changes: Changes): string {
  const move = (c: Change) => c.after - c.before;
  const signed = (n: number) => `${n >= 0 ? "+" : "-"}${Math.abs(n).toFixed(2)}`;
  const table = (rows: Change[]) => [
    "| Fixture | Baseline | Now | Change |",
    "| --- | --- | --- | --- |",
    ...rows
      .toSorted((a, b) => Math.abs(move(b)) - Math.abs(move(a)))
      .map(
        (c) =>
          `| \`${c.name}\` | ${c.before.toFixed(2)}% | ${c.after.toFixed(2)}% | ${signed(move(c))} |`,
      ),
  ];
  const lines = [`### ${title}`];
  if (changes.compared > 0) {
    lines.push(
      "",
      `${changes.worse.length} worse, ${changes.better.length} better of ${changes.compared} fixtures.`,
    );
  }
  if (changes.worse.length > 0) lines.push("", "**Worse**", "", ...table(changes.worse));
  if (changes.better.length > 0) lines.push("", "**Better**", "", ...table(changes.better));
  if (changes.failed.length > 0) {
    lines.push("", `Failed to render: ${changes.failed.map((n) => `\`${n}\``).join(", ")}`);
  }
  if (changes.unrecorded.length > 0) {
    lines.push("", `No baseline entry for ${changes.unrecorded.length} fixtures.`);
  }
  return `${lines.join("\n")}\n`;
}
