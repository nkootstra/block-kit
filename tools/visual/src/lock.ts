/**
 * `<fixture>.lock.json`, next to a fixture, ties its reference snapshots to the payload they were
 * captured from. One file per fixture, so two pull requests that add recordings don't conflict.
 * import.ts records an entry when a snapshot arrives from Block Kit Builder and renormalize.ts when
 * a normalize rule rewrites one; verify() then tells a snapshot that still shows its payload apart
 * from one whose payload changed since (stale) or whose HTML was edited by hand.
 */
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { Glob } from "bun";
import { otherLato } from "./fontFaces";
import { metaJson } from "./meta";
import { isReferenceName, parseReferenceName } from "./names";
import { leaks } from "./redact";
import { listReferenceNames, readReference } from "./referenceFile";
import { fixtureSentences, foreignBlocks, foreignState, foreignText, missingText } from "./stale";
import { FIXTURES } from "./paths";

const LOCK_SUFFIX = ".lock.json";
/** What the name of a fixture's baseline ends with, after its platform (fixtureBaseline.ts). */
export const FIXTURE_BASELINE_SUFFIX = ".baseline.json";

export interface LockEntry {
  /** sha256 of the payload's content, see hashPayload(). */
  payload: string;
  /** sha256 of the reference HTML as text; the stored file is compressed (referenceFile.ts). */
  reference: string;
  /** Day the snapshot was captured in Block Kit Builder, YYYY-MM-DD. */
  captured: string;
}

/** The entries of every lock file, by reference name. */
export type Lock = Record<string, LockEntry>;

export function sha256(text: string): string {
  return new Bun.CryptoHasher("sha256").update(text).digest("hex");
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** Hashes what a payload says, not how it's formatted, so reformatting a fixture keeps it fresh. */
export function hashPayload(payload: unknown): string {
  return sha256(canonical(payload));
}

/** `<fixture>@<state>` references are captured from their fixture's payload. */
export function payloadName(reference: string): string {
  return reference.split("@")[0] ?? reference;
}

/**
 * JSON files that sit next to a fixture without being one: `<fixture>@<interaction>.actions.json`,
 * payloads recorded in Block Kit Builder's Actions Preview; `<fixture>@<probe>.probe.json`, a
 * behaviour probe's steps; `<fixture>@<probe>.behaviour.json`, what Slack did (probes.ts);
 * `<fixture>.lock.json`, the lock of its references; `<fixture>.<platform>.baseline.json`, its known
 * differences (fixtureBaseline.ts).
 */
export const SIDECARS = [
  ".actions.json",
  ".probe.json",
  ".behaviour.json",
  LOCK_SUFFIX,
  FIXTURE_BASELINE_SUFFIX,
];

/**
 * Whether a JSON file under fixtures/ (its path relative to it) is a fixture payload. Files at the
 * top of fixtures/ are bookkeeping (the baselines), and SIDECARS aren't blocks to render.
 */
export function isFixturePayload(path: string): boolean {
  return path.includes("/") && path.endsWith(".json") && !SIDECARS.some((s) => path.endsWith(s));
}

/** Fixture payloads by name; JSON files at the top of fixtures/ are bookkeeping, not fixtures. */
export async function readPayloads(fixtures = FIXTURES): Promise<Map<string, unknown>> {
  const payloads = new Map<string, unknown>();
  for await (const path of new Glob("*/**/*.json").scan(fixtures)) {
    if (!isFixturePayload(path)) continue;
    payloads.set(path.replace(/\.json$/, ""), await Bun.file(join(fixtures, path)).json());
  }
  return payloads;
}

export async function readReferences(fixtures = FIXTURES): Promise<Map<string, string>> {
  const references = new Map<string, string>();
  for (const name of await listReferenceNames(fixtures)) {
    references.set(name, await readReference(fixtures, name));
  }
  return references;
}

/** Where all entries were before the lock files; splitLock.ts moves them. */
export const OLD_LOCK = "references.lock.json";

/** The old lock file, when a merge left it behind or an old checkout's tools wrote it again. */
export async function leftOver(fixtures = FIXTURES): Promise<Problem[]> {
  if (!(await Bun.file(join(fixtures, OLD_LOCK)).exists())) return [];
  return [
    {
      name: OLD_LOCK,
      message:
        "nothing reads it any more; run bun tools/visual/src/splitLock.ts to move its entries",
    },
  ];
}

const byName = ([a]: [string, unknown], [b]: [string, unknown]) => a.localeCompare(b);

/** A lock file's entries, by what follows the fixture in the reference's name: "" or "@open+dark". */
type LockFile = Record<string, LockEntry>;

/** The lock file that holds a reference's entry, under `fixtures`. */
export function lockPath(fixtures: string, reference: string): string {
  return join(fixtures, `${payloadName(reference)}${LOCK_SUFFIX}`);
}

async function readLockFiles(fixtures: string): Promise<Map<string, LockFile>> {
  const paths = await Array.fromAsync(new Glob(`*/**/*${LOCK_SUFFIX}`).scan(fixtures));
  return new Map(
    await Promise.all(
      paths.map(async (path): Promise<[string, LockFile]> => {
        const file = (await Bun.file(join(fixtures, path)).json()) as LockFile;
        const states = Object.keys(file);
        if (states.length === 0) throw new Error(`${path} locks nothing; delete it`);
        const fixture = path.slice(0, -LOCK_SUFFIX.length);
        if (payloadName(fixture) !== fixture) {
          throw new Error(`${path} is named after a reference; its fixture's file holds the entry`);
        }
        const foreign = states.find((state) => state !== "" && !state.startsWith("@"));
        if (foreign !== undefined) {
          throw new Error(`${path} has an entry "${foreign}"; a key is "" or starts with "@"`);
        }
        return [fixture, file];
      }),
    ),
  );
}

export async function readLock(fixtures = FIXTURES): Promise<Lock> {
  const entries = [...(await readLockFiles(fixtures))].flatMap(([fixture, file]) =>
    Object.entries(file).map(([state, entry]): [string, LockEntry] => [fixture + state, entry]),
  );
  return Object.fromEntries(entries.sort(byName));
}

/** Makes the lock files say what `lock` says; a file that says it already isn't written. */
export async function writeLock(lock: Lock, fixtures = FIXTURES): Promise<void> {
  const files = new Map<string, LockFile>();
  for (const [name, entry] of Object.entries(lock).sort(byName)) {
    const fixture = payloadName(name);
    files.set(fixture, { ...files.get(fixture), [name.slice(fixture.length)]: entry });
  }
  const text = (file?: LockFile) => `${JSON.stringify(file, null, 2)}\n`;
  const current = await readLockFiles(fixtures);
  for (const fixture of new Set([...current.keys(), ...files.keys()])) {
    const path = lockPath(fixtures, fixture);
    const file = files.get(fixture);
    if (!file) await rm(path);
    else if (text(file) !== text(current.get(fixture))) await Bun.write(path, text(file));
  }
}

export interface Problem {
  name: string;
  message: string;
}

export interface Verification {
  problems: Problem[];
  /** Fixtures nobody has captured yet; reported, since a fixture may predate its reference. */
  uncaptured: string[];
}

/**
 * References whose capture didn't change any element's state: the rest state, the generic open,
 * confirm and dialog states, real input held on a control, a scrolled block. A fixture-specific
 * state or a probe's snapshot can have picked or typed something.
 */
function keepsState(name: string): boolean {
  const { interaction } = parseReferenceName(name);
  return !interaction || /^(open|confirm|dialog|scrolled-end|hover-.+|focus-.+)$/.test(interaction);
}

/**
 * A `@scrolled…` state whose recorded scroll containers all sit at their start: the capture froze
 * it before the scroll, as a 23 October 2026 recapture of a carousel's mobile `@scrolled` did.
 */
function unscrolled(name: string, html: string): boolean {
  if (!parseReferenceName(name).interaction?.startsWith("scrolled")) return false;
  const meta = metaJson(html);
  const scrollers = (meta ? JSON.parse(meta).scrollers : undefined) as
    | { scrollLeft: number }[]
    | undefined;
  return !!scrollers?.length && scrollers.every((s) => s.scrollLeft === 0);
}

/**
 * A rest-state reference with a scroll container off its start: the Builder kept the position an
 * earlier item scrolled it to, as area-multi-series@mobile kept @hover-menu-1+mobile's 60px
 * (17 December 2026). Every `@` state is exempt: held input, a fixture's steps or a probe may
 * scroll a control into view.
 */
function leftScrolled(name: string, html: string): boolean {
  if (parseReferenceName(name).interaction) return false;
  const meta = metaJson(html);
  const {
    scrollers = [],
    hiddenScrollers = [],
    scrolledDown = [],
  } = (meta ? JSON.parse(meta) : {}) as Record<string, { scrollLeft: number }[]>;
  // Only what is scrolled down is in `scrolledDown`.
  return (
    scrolledDown.length > 0 || [...scrollers, ...hiddenScrollers].some((s) => s.scrollLeft !== 0)
  );
}

export function verify(
  lock: Lock,
  references: Map<string, string>,
  payloads: Map<string, unknown>,
): Verification {
  const problems: Problem[] = [];
  const sentences = fixtureSentences(payloads.values());
  for (const [name, html] of references) {
    if (!isReferenceName(name)) {
      problems.push({
        name,
        message: "not a valid reference name; see names.ts (e.g. <fixture>@open+mobile+dark)",
      });
      continue;
    }
    const entry = lock[name];
    const payload = payloads.get(payloadName(name));
    const foreign = foreignBlocks(html);
    if (payload === undefined) {
      problems.push({ name, message: `no fixture ${payloadName(name)}.json to compare it with` });
    } else if (!entry) {
      problems.push({
        name,
        message: `not in ${payloadName(name)}.lock.json; import it with import.ts`,
      });
    } else if (entry.reference !== sha256(html)) {
      problems.push({
        name,
        message:
          "reference HTML differs from the captured snapshot; edit it through a normalize rule",
      });
    } else if (otherLato(html).length > 0) {
      problems.push({
        name,
        message: `records a Lato other than Lato 3, the one the package ships: ${otherLato(html).join(", ")}; recapture it in Block Kit Builder`,
      });
    } else if (leaks(html).length > 0) {
      problems.push({
        name,
        message: `shows the Builder workspace: ${leaks(html).join(", ")}; re-import it so redact.ts replaces them`,
      });
    } else if (foreignText(html, sentences).length > 0) {
      problems.push({
        name,
        message: `shows another fixture ("${foreignText(html, sentences)[0]}"): the Builder refused this payload and kept the previous one; recapture it or leave the fixture out`,
      });
    } else if (missingText(html).length > 0) {
      problems.push({
        name,
        message: `shows none of its own text ("${missingText(html)[0]}"): the Builder refused this payload and kept the previous one; recapture it or leave the fixture out`,
      });
    } else if (foreign.length > 0) {
      problems.push({
        name,
        message: `shows a ${foreign[0]} block its payload doesn't have: the Builder refused this payload; recapture it or leave the fixture out`,
      });
    } else if (keepsState(name) && foreignState(html, payload).length > 0) {
      problems.push({
        name,
        message: `shows state its payload doesn't set (${foreignState(html, payload).join("; ")}): the Builder kept an earlier item's choice; recapture it after a neutral payload`,
      });
    } else if (unscrolled(name, html)) {
      problems.push({
        name,
        message:
          "captured before it scrolled: every scroll container is at its start; recapture it in Block Kit Builder",
      });
    } else if (leftScrolled(name, html)) {
      problems.push({
        name,
        message:
          "captured scrolled, as an earlier item left it: a scroll container isn't at its start; recapture it in Block Kit Builder",
      });
    } else if (entry.payload !== hashPayload(payload)) {
      problems.push({
        name,
        message: `payload changed since the ${entry.captured} capture; recapture it in Block Kit Builder`,
      });
    }
  }
  for (const name of Object.keys(lock)) {
    if (!references.has(name)) {
      problems.push({
        name,
        message: `in ${payloadName(name)}.lock.json without a reference snapshot`,
      });
    }
  }
  const captured = new Set([...references.keys()].map(payloadName));
  const uncaptured = [...payloads.keys()].filter((name) => !captured.has(name));
  problems.sort((a, b) => a.name.localeCompare(b.name));
  return { problems, uncaptured: uncaptured.sort() };
}
