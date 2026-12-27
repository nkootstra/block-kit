/**
 * The fidelity report the docs publish (apps/docs/scripts/fidelity.ts writes it before the build):
 * how many Slack captures the package is compared against, which states each block and element
 * type has a capture in and which it lacks, what the committed baselines record about the last
 * comparison, and when the captures were taken. Every number comes from committed files:
 *
 * - the references (`fixtures/**\/*.reference.html.br`) and their payloads, through coverage.ts's
 *   expected states, so the page and `bun run coverage:visual` agree;
 * - the lock files (lock.ts), for the day each reference was captured;
 * - `fixtures/visual-baseline.linux.json` and `text-baseline.linux.json`, which the Visual
 *   workflow records on main from Linux CI and checks every pull request against;
 * - the payload and behaviour recordings, through coverage.ts;
 * - plan.ts `NOT_CAPTURABLE`, for fixtures Block Kit Builder can't render.
 *
 * `publicReport` is pure, so it can be tested on small inputs; `readPublicReport` reads the files.
 */
import { join } from "node:path";
import { referenceNames, scoresPixels } from "../baseline";
import {
  coverage,
  expectedInputStates,
  expectedStates,
  INTERACTIVE,
  MULTI_SELECT,
  objects,
  OPENS,
  readProbeRecordings,
  readRecordings,
  WIDE,
} from "../coverage";
import { type Lock, readLock, readPayloads } from "../lock";
import { parseReferenceName } from "../names";
import { FIXTURES } from "../paths";
import { KIND_OF_ELEMENT } from "../targets";
import type { TextBaseline } from "../textRuns";
import { type Component, COMPONENTS } from "./components";
import { NOT_CAPTURABLE } from "./plan";

type Obj = Record<string, unknown>;

/** The columns the page shows, in its order. */
export const VARIANTS = [
  "light",
  "dark",
  "mobile",
  "mobile+dark",
  "open",
  "scrolled",
  "hover",
  "focus",
] as const;
export type Variant = (typeof VARIANTS)[number];

/** What a column means, for the page's legend. */
export const VARIANT_LABELS: Record<Variant, string> = {
  light: "Light theme, desktop width",
  dark: "Dark theme, desktop width",
  mobile: "Light theme, the Builder's mobile width",
  "mobile+dark": "Dark theme, mobile width",
  open: "A menu, date picker, confirmation or selection dialog opened, in both themes",
  scrolled: "Wide content shown in full and scrolled to its end",
  hover: "The pointer resting on the first control of each kind",
  focus: "Keyboard focus on the first control of each kind",
};

/** The column an expected state (coverage.ts `expectedStates`, `expectedInputStates`) counts in. */
export function variantOf(state: string): Variant {
  const { interaction, theme, mobile, full } = parseReferenceName(`f${state}`);
  if (interaction?.startsWith("hover-")) return "hover";
  if (interaction?.startsWith("focus-")) return "focus";
  if (full || interaction === "scrolled-end") return "scrolled";
  if (interaction) return "open";
  if (mobile) return theme === "dark" ? "mobile+dark" : "mobile";
  return theme === "dark" ? "dark" : "light";
}

const typeOf = (o: Obj) => (typeof o.type === "string" ? o.type : "");

/**
 * Whether an expected state of a fixture belongs to a type in it: every type is expected in the
 * four plain states, but an open menu is the select's or date picker's, not the divider's next to
 * it. `found` are the type's objects in the fixture, with the key each sits under.
 */
export function attributes(state: string, found: [Obj, string | undefined][]): boolean {
  const { interaction } = parseReferenceName(`f${state}`);
  if (!interaction && !state.includes("full")) return true;
  if (state.includes("full") || interaction === "scrolled-end")
    return found.some(([o]) => WIDE.test(typeOf(o)));
  if (interaction === "open") return found.some(([o]) => OPENS.test(typeOf(o)));
  if (interaction === "confirm")
    return found.some(([o]) => INTERACTIVE.test(typeOf(o)) && "confirm" in o);
  if (interaction === "dialog")
    return found.some(([o, key]) => key === "accessory" && MULTI_SELECT.test(typeOf(o)));
  const kind = /^(?:hover|focus)-(.+)-\d+$/.exec(interaction ?? "")?.[1];
  return found.some(([o]) => KIND_OF_ELEMENT[typeOf(o)] === kind);
}

export interface Count {
  have: number;
  expected: number;
}

export interface PixelStats {
  /** References the visual baseline records a mismatch for. */
  scored: number;
  /** Of those, the ones recorded at 0.00% (the baseline rounds to two decimals). */
  zero: number;
  /** At or under 1%. */
  underOne: number;
  /** The largest recorded mismatch in percent, and its reference; null with nothing scored. */
  worst: { reference: string; mismatch: number } | null;
}

export interface TextStats {
  /** References the text baseline lists. */
  checked: number;
  /** Of those, the ones with no text-run finding. */
  clean: number;
}

export interface TypeRow {
  id: string;
  name: string;
  kind: "block" | "element" | "rich-text";
  /** Fixtures with this type in them, those Block Kit Builder can't render left out. */
  fixtures: number;
  /** References of those fixtures, in any state. */
  references: number;
  variants: Record<Variant, Count>;
  /** Expected states without a reference, as `<fixture>@<state>` (`<fixture>` for light). */
  missing: string[];
  /** Fixtures with this type that Block Kit Builder can't render, with the reason. */
  notCapturable: { fixture: string; reason: string }[];
  pixels: PixelStats;
  text: TextStats;
}

export interface PublicReport {
  /** Reference captures committed under fixtures/. */
  references: number;
  /** Fixture payloads. */
  fixtures: number;
  /** The days references were captured, from the lock. */
  captured: { first: string | null; last: string | null; onLast: number };
  coverage: {
    /** Expected states (light, dark, mobile, open…) with a reference. */
    states: Count;
    /** Hover and focus states with a reference. */
    input: Count;
    /** Interactive fixtures with a recorded Slack payload. */
    recordings: Count;
    /** Behaviour probes with a recording of what Slack did. */
    behaviour: Count;
  };
  /** Expected states without a reference, per column; `notCapturable` counts those of NOT_CAPTURABLE. */
  missing: Record<Variant, number> & { notCapturable: number };
  notCapturable: { fixture: string; reason: string }[];
  /** What the Linux baselines record of the last comparison on main. */
  pixels: PixelStats;
  /** References compared for their text only (`scoresPixels` in baseline.ts), so not in `pixels`. */
  textOnly: number;
  text: TextStats;
  types: TypeRow[];
}

export interface Inputs {
  payloads: Map<string, unknown>;
  references: Set<string>;
  lock: Lock;
  visual: Record<string, number>;
  text: TextBaseline;
  recordings: Set<string>;
  probes: { specs: Set<string>; recorded: Set<string> };
  notCapturable?: Record<string, string>;
}

/** The kinds of COMPONENTS the page lists: what a payload's `type` names. */
const LISTED = new Set<Component["kind"]>(["block", "element", "rich-text"]);

const emptyVariants = (): Record<Variant, Count> =>
  Object.fromEntries(VARIANTS.map((v) => [v, { have: 0, expected: 0 }])) as Record<Variant, Count>;

function pixelStats(names: Iterable<string>, visual: Record<string, number>): PixelStats {
  const stats: PixelStats = { scored: 0, zero: 0, underOne: 0, worst: null };
  for (const name of names) {
    const mismatch = visual[name];
    if (mismatch === undefined) continue;
    stats.scored++;
    if (mismatch === 0) stats.zero++;
    if (mismatch <= 1) stats.underOne++;
    if (!stats.worst || mismatch > stats.worst.mismatch)
      stats.worst = { reference: name, mismatch };
  }
  return stats;
}

function textStats(names: Iterable<string>, text: TextBaseline): TextStats {
  const stats: TextStats = { checked: 0, clean: 0 };
  for (const name of names) {
    const findings = text[name];
    if (findings === undefined) continue;
    stats.checked++;
    if (findings.length === 0) stats.clean++;
  }
  return stats;
}

/** A fixture marked `.unverified` that NOT_CAPTURABLE doesn't explain still says why it's missing. */
const UNVERIFIED_REASON = "Marked unverified: Block Kit Builder can't show it";

export function publicReport(inputs: Inputs): PublicReport {
  const { payloads, references, lock, visual, text } = inputs;
  const reasons = inputs.notCapturable ?? NOT_CAPTURABLE;
  const reasonOf = (fixture: string) =>
    reasons[fixture] ?? (fixture.endsWith(".unverified") ? UNVERIFIED_REASON : undefined);

  // References by fixture, every state included.
  const byFixture = new Map<string, string[]>();
  for (const name of references) {
    const fixture = parseReferenceName(name).fixture;
    byFixture.set(fixture, [...(byFixture.get(fixture) ?? []), name]);
  }

  const totals = coverage(payloads, references, inputs.recordings, inputs.probes).totals;
  const missing = {
    ...Object.fromEntries(VARIANTS.map((v) => [v, 0])),
    notCapturable: 0,
  } as PublicReport["missing"];
  const notCapturable: PublicReport["notCapturable"] = [];
  for (const [fixture, payload] of [...payloads].sort(([a], [b]) => a.localeCompare(b))) {
    const reason = reasonOf(fixture);
    if (reason) notCapturable.push({ fixture, reason });
    for (const state of expectedStates(payload)) {
      if (references.has(fixture + state)) continue;
      if (reason) missing.notCapturable++;
      else missing[variantOf(state)]++;
    }
  }

  const types: TypeRow[] = [];
  for (const component of COMPONENTS) {
    if (!LISTED.has(component.kind)) continue;
    const row: TypeRow = {
      id: component.id,
      name: component.name,
      kind: component.kind as TypeRow["kind"],
      fixtures: 0,
      references: 0,
      variants: emptyVariants(),
      missing: [],
      notCapturable: [],
      pixels: { scored: 0, zero: 0, underOne: 0, worst: null },
      text: { checked: 0, clean: 0 },
    };
    const names: string[] = [];
    for (const [fixture, payload] of [...payloads].sort(([a], [b]) => a.localeCompare(b))) {
      const root = (payload ?? {}) as Obj;
      const found = [...objects(payload)].filter(([o, key]) => component.match(o, key, root));
      if (found.length === 0) continue;
      const reason = reasonOf(fixture);
      if (reason) {
        row.notCapturable.push({ fixture, reason });
        continue;
      }
      row.fixtures++;
      const own = byFixture.get(fixture) ?? [];
      row.references += own.length;
      names.push(...own);
      for (const state of [...expectedStates(payload), ...expectedInputStates(payload)]) {
        if (!attributes(state, found)) continue;
        const count = row.variants[variantOf(state)];
        count.expected++;
        if (references.has(fixture + state)) count.have++;
        else row.missing.push(fixture + state);
      }
    }
    row.pixels = pixelStats(names, visual);
    row.text = textStats(names, text);
    types.push(row);
  }

  const days = Object.values(lock)
    .map((e) => e.captured)
    .toSorted();
  const last = days.at(-1) ?? null;

  return {
    references: references.size,
    fixtures: payloads.size,
    captured: {
      first: days[0] ?? null,
      last,
      onLast: days.filter((d) => d === last).length,
    },
    coverage: {
      states: { have: totals.captured, expected: totals.expected },
      input: { have: totals.input.captured, expected: totals.input.expected },
      recordings: { have: totals.recordings.have, expected: totals.recordings.expected },
      behaviour: { have: totals.behaviour.have, expected: totals.behaviour.expected },
    },
    missing,
    notCapturable,
    pixels: pixelStats(references, visual),
    textOnly: [...references].filter((name) => !scoresPixels(name)).length,
    text: textStats(references, text),
    types,
  };
}

/** A shields.io endpoint badge (https://shields.io/badges/endpoint-badge) for the report. */
export function badge(report: Pick<PublicReport, "references">): {
  schemaVersion: 1;
  label: string;
  message: string;
  color: string;
} {
  return {
    schemaVersion: 1,
    label: "checked against Slack",
    message: `${report.references.toLocaleString("en-US")} captures`,
    // The docs' accent blue: the badge counts captures, it doesn't claim a pass.
    color: "3565fd",
  };
}

/** The report from the files committed under fixtures/. */
export async function readPublicReport(): Promise<PublicReport> {
  const json = async <T>(file: string, fallback: T): Promise<T> => {
    const f = Bun.file(join(FIXTURES, file));
    return (await f.exists()) ? ((await f.json()) as T) : fallback;
  };
  const [payloads, references, lock, visual, text, recordings, probes] = await Promise.all([
    readPayloads(),
    referenceNames(FIXTURES),
    readLock(),
    json<Record<string, number>>("visual-baseline.linux.json", {}),
    json<TextBaseline>("text-baseline.linux.json", {}),
    readRecordings(),
    readProbeRecordings(),
  ]);
  return publicReport({
    payloads,
    references: new Set(references),
    lock,
    visual,
    text,
    recordings,
    probes,
  });
}
