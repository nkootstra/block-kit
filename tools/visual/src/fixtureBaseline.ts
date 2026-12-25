/**
 * `<fixture>.<platform>.baseline.json`, next to a fixture, records the differences of its references
 * that the pixel score can't see: the color pairs of colorPairs.ts and the sizes of boxSizes.ts. A
 * finding that isn't recorded fails --check. One file per fixture, like the lock files (lock.ts), so
 * that recording the repairs of two fixtures never touches the same file. Shared by compare.ts,
 * which checks and updates them, merge-baseline.ts, which updates them from a sharded run, and
 * fixtureChanges.ts.
 */
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { Glob } from "bun";
import { hasPixels, type Result } from "./baseline";
import { type SizeDifference, sizeKey } from "./boxSizes";
import { type ColorPair, colorPairKey } from "./colorPairs";
import { FIXTURE_BASELINE_SUFFIX, payloadName } from "./lock";

/** The findings of one reference, a list per check; a check that never ran on it has none. */
export interface FixtureFindings {
  /** Color pairs, `#eaeaea>#ffffff` (colorPairs.ts). */
  colors?: string[];
  /** Box sizes, `preview height 56.5>62` (boxSizes.ts). */
  sizes?: string[];
}

/** The findings of every reference, by its name. */
export type FixtureBaselines = Record<string, FixtureFindings>;

const CHECKS = ["colors", "sizes"] as const satisfies (keyof FixtureFindings)[];

interface Finding {
  key: string;
  /** Where it is and how large, for the person who looks for it. */
  detail: string;
}

/** What a check found in a reference; undefined when it didn't run. */
function findingsOf(result: Result, check: (typeof CHECKS)[number]): Finding[] | undefined {
  if (!hasPixels(result)) return undefined;
  return check === "colors" ? result.colors?.map(ofColors) : result.sizes?.map(ofSizes);
}

const ofColors = (pair: ColorPair): Finding => ({
  key: colorPairKey(pair),
  detail: `${pair.length}px ${pair.direction} from ${pair.x},${pair.y}`,
});

function ofSizes(size: SizeDifference): Finding {
  const more = size.ours - size.slack;
  const how = size.side === "height" ? ["taller", "shorter"] : ["wider", "narrower"];
  return {
    key: sizeKey(size),
    detail: `ours ${Math.round(Math.abs(more) * 100) / 100}px ${more > 0 ? how[0] : how[1]}`,
  };
}

export interface FixtureChange {
  name: string;
  finding: string;
  detail?: string;
}

export interface FixtureChanges {
  /** Not in the baseline: a regression. */
  added: FixtureChange[];
  /** In the baseline, but not found any more. */
  gone: FixtureChange[];
  /** References without an entry, or without one for a check that is new. */
  unrecorded: string[];
  /** What was found in those, which nothing was compared with. */
  unseen: FixtureChange[];
  /** Checks of references compared against an entry. */
  compared: number;
}

/** How a run's findings differ from the baselines. */
export function changesAgainstFixtures(
  results: readonly Result[],
  baselines: FixtureBaselines,
): FixtureChanges {
  const changes: FixtureChanges = { added: [], gone: [], unrecorded: [], unseen: [], compared: 0 };
  for (const result of results) {
    const { name } = result;
    for (const check of CHECKS) {
      const findings = findingsOf(result, check);
      if (!findings) continue;
      const before = baselines[name]?.[check];
      if (!before) {
        if (changes.unrecorded.at(-1) !== name) changes.unrecorded.push(name);
        changes.unseen.push(...findings.map(({ key, detail }) => ({ name, finding: key, detail })));
        continue;
      }
      changes.compared++;
      const now = new Set(findings.map((f) => f.key));
      for (const { key, detail } of findings)
        if (!before.includes(key)) changes.added.push({ name, finding: key, detail });
      for (const key of before) if (!now.has(key)) changes.gone.push({ name, finding: key });
    }
  }
  return changes;
}

/**
 * The baselines after a run. A full run (every reference) drops the references that are gone.
 * `lowerOnly` drops findings that disappeared and records references without an entry, but never adds
 * a finding to one that has it, so it can't hide a regression. A reference that failed to render, or
 * that a check didn't run on, keeps what it had.
 */
export function updateFixtureBaselines(
  before: FixtureBaselines,
  results: readonly Result[],
  { full, lowerOnly }: { full: boolean; lowerOnly: boolean },
): FixtureBaselines {
  const next: FixtureBaselines = full ? {} : { ...before };
  for (const result of results) {
    const known = before[result.name];
    const entry: FixtureFindings = { ...known };
    for (const check of CHECKS) {
      const now = findingsOf(result, check)?.map((f) => f.key);
      if (!now) continue;
      entry[check] =
        lowerOnly && known?.[check] ? known[check].filter((key) => now.includes(key)) : now;
    }
    if (Object.keys(entry).length > 0) next[result.name] = entry;
  }
  return Object.fromEntries(Object.entries(next).toSorted(byName));
}

const byName = ([a]: readonly [string, unknown], [b]: readonly [string, unknown]) =>
  a.localeCompare(b);

/** A file's entries, by what follows the fixture in the reference's name: "" or "@open+dark". */
type BaselineFile = Record<string, FixtureFindings>;

const suffix = (platform: string) => `.${platform}${FIXTURE_BASELINE_SUFFIX}`;

async function readFiles(fixtures: string, platform: string): Promise<Map<string, BaselineFile>> {
  if (!existsSync(fixtures)) return new Map();
  const paths = await Array.fromAsync(new Glob(`*/**/*${suffix(platform)}`).scan(fixtures));
  return new Map(
    await Promise.all(
      paths.map(async (path): Promise<[string, BaselineFile]> => [
        path.slice(0, -suffix(platform).length),
        await Bun.file(join(fixtures, path)).json(),
      ]),
    ),
  );
}

/** A platform's baselines under `fixtures`; empty when there are none yet. */
export async function readFixtureBaselines(
  fixtures: string,
  platform: string,
): Promise<FixtureBaselines> {
  const entries = [...(await readFiles(fixtures, platform))].flatMap(([fixture, file]) =>
    Object.entries(file).map(([state, entry]) => [fixture + state, entry] as const),
  );
  return Object.fromEntries(entries.sort(byName));
}

/** Makes a platform's files say what `baselines` says; one that says it already isn't written. */
export async function writeFixtureBaselines(
  baselines: FixtureBaselines,
  fixtures: string,
  platform: string,
): Promise<void> {
  const files = new Map<string, BaselineFile>();
  for (const [name, entry] of Object.entries(baselines).sort(byName)) {
    const fixture = payloadName(name);
    files.set(fixture, { ...files.get(fixture), [name.slice(fixture.length)]: entry });
  }
  const text = (file?: BaselineFile) => `${JSON.stringify(file, null, 2)}\n`;
  const current = await readFiles(fixtures, platform);
  for (const fixture of new Set([...current.keys(), ...files.keys()])) {
    const path = join(fixtures, fixture + suffix(platform));
    const file = files.get(fixture);
    if (!file) await rm(path);
    else if (text(file) !== text(current.get(fixture))) await Bun.write(path, text(file));
  }
}

/** How many fixtures a row of the summary names. */
const NAMED = 5;

const LANDED =
  "These are on main now, so they are recorded: otherwise every pull request after this one would fail on them. Each still differs from Slack, and a repair takes it out again.";

const code = (text: string) => `\`${text}\``;

/** A table with a row per finding, as one can be in hundreds of references. */
function byFindingTable(changes: readonly FixtureChange[]): string[] {
  const byFinding = new Map<string, string[]>();
  for (const { finding, name } of changes)
    byFinding.set(finding, [...(byFinding.get(finding) ?? []), name]);
  return [
    "| Slack > ours | Fixtures |",
    "| --- | --- |",
    ...[...byFinding].map(([finding, names]) => {
      const named = names.slice(0, NAMED).map(code).join(", ");
      const more = names.length > NAMED ? ` and ${names.length - NAMED} more` : "";
      return `| ${code(finding)} | ${names.length}: ${named}${more} |`;
    }),
  ];
}

/**
 * A Markdown summary of `changesAgainstFixtures` for a CI job's step summary, or nothing when no
 * finding changed. `recording` is for the run that puts them in the baselines.
 */
export function fixtureChangesMarkdown(
  title: string,
  changes: FixtureChanges,
  { recording = false } = {},
): string {
  const { added, gone, unrecorded, unseen } = changes;
  if (added.length + gone.length + unrecorded.length === 0) return "";
  const lines = [`### ${title}`];
  if (added.length > 0)
    lines.push(
      "",
      "**New differences**",
      "",
      ...(recording ? [LANDED, ""] : []),
      "| Fixture | Slack > ours | Where |",
      "| --- | --- | --- |",
      ...added.map((c) => `| ${code(c.name)} | ${code(c.finding)} | ${c.detail} |`),
    );
  if (gone.length > 0)
    lines.push("", "**Differences that disappeared**", "", ...byFindingTable(gone));
  if (unrecorded.length > 0)
    lines.push(
      "",
      `No baseline entry for ${unrecorded.length} ${unrecorded.length === 1 ? "fixture" : "fixtures"}.`,
    );
  if (unseen.length > 0)
    lines.push(
      recording ? "Now recorded for them:" : "Main will record for them:",
      "",
      ...byFindingTable(unseen),
    );
  return `${lines.join("\n")}\n`;
}
