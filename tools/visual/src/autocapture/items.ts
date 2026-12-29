/** What `bun run capture` asks capture.js to capture. */
import { payloadName } from "../lock";
import { isReferenceName, parseReferenceName } from "../names";
import { needsFileSubstitute, NOT_CAPTURABLE } from "../fidelity/plan";
import type { Probe, Step } from "../probes";
import { SLACK_FILE_PLACEHOLDER, SLACK_FILE_SAMPLES } from "../redact";

export interface Item {
  name: string;
  payload: unknown;
  probe?: Probe;
  /** A fixture-specific interaction's steps (interactions.ts), performed with trusted input. */
  steps?: Step[];
  /** The references a probe item keeps: the ones it takes (captureItems). */
  references?: string[];
}

const asPayload = (json: unknown) => (Array.isArray(json) ? { blocks: json } : json);

/**
 * The capture items under the prefixes (all of them with none), sorted by name: every committed
 * reference (its states, themes and widths) with its fixture's payload, every fixture that has no
 * reference yet, and every probe. A reference a probe takes (its own name, or a snapshot step's
 * label) is captured by running the probe, not on its own; one in another theme or width by running
 * the probe in it (`<probe>+dark`), which only takes snapshots. A probe item lists the references it
 * keeps: all it takes, or in another theme or width the committed ones. A reference of a
 * fixture-specific interaction that `interactions` (keyed `<fixture>@<interaction>`) has steps for
 * carries them. A prefix that is a whole reference name of a fixture (`<fixture>@open+dark`) is
 * captured even when nothing has that name yet: a new fixture's states, themes and widths. Throws
 * when a prefix with an `@` can't be a reference's name and starts none.
 */
export function captureItems(options: {
  references: Iterable<string>;
  payloads: Map<string, unknown>;
  probes: Map<string, Probe>;
  prefixes: string[];
  interactions?: Record<string, Step[]>;
}): Item[] {
  const { payloads, probes, prefixes, interactions = {} } = options;
  const wanted = (name: string) =>
    prefixes.length === 0 || prefixes.some((prefix) => name.startsWith(prefix));
  // The probe that takes each reference, by its name in light at desktop width.
  const takenBy = new Map<string, string>();
  for (const [name, probe] of probes) {
    const fixture = name.split("@")[0]!;
    for (const step of probe.steps)
      if ("snapshot" in step) takenBy.set(`${fixture}@${step.snapshot}`, name);
    if (probe.snapshot) takenBy.set(name, name);
  }
  const items = new Map<string, Item>();
  const add = (name: string, extra: Partial<Item> = {}) => {
    const json = payloads.get(payloadName(name));
    if (json === undefined || ![name, ...(extra.references ?? [])].some(wanted)) return;
    items.set(name, { name, payload: asPayload(json), ...extra });
  };
  const variants = new Map<string, { probe: string; references: string[] }>();
  const known = [...options.references];
  const named = [...known, ...probes.keys(), ...takenBy.keys()];
  const startsSome = (text: string) => named.some((name) => name.startsWith(text));
  const suffixed = prefixes.filter((p) => p.includes("@"));
  const wrong = suffixed.filter((p) => !isReferenceName(p) && !startsSome(p));
  if (wrong.length > 0)
    throw new Error(`not a reference name (tools/visual/src/names.ts): ${wrong.join(", ")}`);
  // One that existing names start with may be the start of theirs (`@po` of `@poke-1`). It's a whole
  // name when they are variants of it (`@pick+dark` of `@pick`) or a capture performs its state.
  const asked = suffixed.filter(
    (p) =>
      isReferenceName(p) &&
      !known.includes(p) &&
      (!startsSome(p) || startsSome(`${p}+`) || !needsPerson({ name: p, payload: undefined })),
  );
  for (const name of [...known, ...asked]) {
    const { fixture, interaction } = parseReferenceName(name);
    const base = interaction ? `${fixture}@${interaction}` : fixture;
    const probe = takenBy.get(base);
    if (probe === undefined) {
      const steps = interaction ? interactions[base] : undefined;
      add(name, steps && { steps });
    } else if (name !== base) {
      const run = `${probe}${name.slice(base.length)}`;
      const variant = variants.get(run) ?? { probe, references: [] };
      variant.references.push(name);
      variants.set(run, variant);
    }
  }
  for (const name of payloads.keys()) if (!items.has(name) && !takenBy.has(name)) add(name);
  for (const [name, probe] of probes) {
    const references = [...takenBy].filter(([, by]) => by === name).map(([ref]) => ref);
    add(name, { probe, references: references.toSorted() });
  }
  for (const [name, { probe, references }] of variants)
    add(name, { probe: probes.get(probe)!, references: references.toSorted() });
  return [...items.values()].toSorted((a, b) => a.name.localeCompare(b.name));
}

/** The interactions capture.js performs by itself, besides holding a hover or keyboard focus. */
const SCRIPTED = new Set(["open", "confirm", "dialog", "submit-errors", "scrolled-end"]);

/**
 * Whether capturing the item needs a person at the Builder: a fixture-specific interaction
 * (`@expanded`, `@sort-asc`…) that capture.js leaves to whoever runs it. A probe's steps, a held
 * hover or focus, the interactions it scripts and an interaction's steps are performed with trusted
 * input instead.
 */
export function needsPerson(item: Item): boolean {
  if (item.probe || item.steps) return false;
  const { interaction } = parseReferenceName(item.name);
  return !!interaction && !SCRIPTED.has(interaction) && !/^(hover|focus)-/.test(interaction);
}

/**
 * The items `bun run capture` holds back, each with its give-up: those whose payload shows a real
 * workspace file (`needsFileSubstitute`) while `substitute` (tools/visual/capture.local.json) maps
 * no file to the placeholder it names. The Builder can't load the placeholder: it draws nothing for it or
 * keeps the previous payload, which a capture would record as Slack's rendering.
 */
export function holdForFile(
  items: Item[],
  substitute: Record<string, string>,
): Map<string, string> {
  const held = new Map<string, string>();
  for (const { name, payload } of items) {
    if (!needsFileSubstitute(payload)) continue;
    const text = JSON.stringify(payload);
    const named = Object.keys(SLACK_FILE_SAMPLES).filter((p) => text.includes(p));
    const missing = (named.length > 0 ? named : [SLACK_FILE_PLACEHOLDER]).find(
      (p) => !substitute[p],
    );
    if (missing)
      held.set(
        name,
        `Error: ${name}: needs a workspace file: tools/visual/capture.local.json maps no file to ${missing}`,
      );
  }
  return held;
}

/**
 * The items `bun run capture` leaves out because Block Kit Builder can't show their fixture
 * (`NOT_CAPTURABLE` in fidelity/plan.ts), each with the reason. One whose fixture or whole name is
 * among the prefixes is captured all the same, to see whether the Builder still can't.
 */
export function notCapturable(
  items: Item[],
  prefixes: string[],
  reasons: Record<string, string> = NOT_CAPTURABLE,
): Map<string, string> {
  return new Map(
    items.flatMap(({ name }) => {
      const { fixture } = parseReferenceName(name);
      const reason = reasons[fixture];
      const named = prefixes.includes(fixture) || prefixes.includes(name);
      return reason === undefined || named ? [] : [[name, reason] as const];
    }),
  );
}
