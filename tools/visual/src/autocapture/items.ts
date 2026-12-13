/** What `bun run capture` asks capture.js to capture. */
import { payloadName } from "../lock";
import { parseReferenceName } from "../names";
import { type Probe, probeSnapshots } from "../probes";

export interface Item {
  name: string;
  payload: unknown;
  probe?: Probe;
}

const asPayload = (json: unknown) => (Array.isArray(json) ? { blocks: json } : json);

/**
 * The capture items under the prefixes (all of them with none), sorted by name: every committed
 * reference (its states, themes and widths) with its fixture's payload, every fixture that has no
 * reference yet, and every probe. A reference a probe takes (probes.ts `probeSnapshots`) is
 * captured by running the probe, not on its own.
 */
export function captureItems(options: {
  references: Iterable<string>;
  payloads: Map<string, unknown>;
  probes: Map<string, Probe>;
  prefixes: string[];
}): Item[] {
  const { payloads, probes, prefixes } = options;
  const wanted = (name: string) =>
    prefixes.length === 0 || prefixes.some((prefix) => name.startsWith(prefix));
  const byProbe = probeSnapshots(probes);
  const items = new Map<string, Item>();
  const add = (name: string, probe?: Probe) => {
    const json = payloads.get(payloadName(name));
    if (json === undefined || !wanted(name)) return;
    items.set(name, { name, payload: asPayload(json), ...(probe && { probe }) });
  };
  for (const name of options.references) if (!byProbe.has(name)) add(name);
  for (const name of payloads.keys()) if (!items.has(name) && !byProbe.has(name)) add(name);
  for (const [name, probe] of probes) add(name, probe);
  return [...items.values()].toSorted((a, b) => a.name.localeCompare(b.name));
}

/** The interactions capture.js performs by itself, besides holding a hover or keyboard focus. */
const SCRIPTED = new Set(["open", "confirm", "dialog", "submit-errors", "scrolled-end"]);

/**
 * Whether capturing the item needs a person at the Builder: a fixture-specific interaction
 * (`@expanded`, `@sort-asc`…) that capture.js leaves to whoever runs it. A probe's steps, a held
 * hover or focus and the interactions it scripts are performed with trusted input instead.
 */
export function needsPerson(item: Item): boolean {
  if (item.probe) return false;
  const { interaction } = parseReferenceName(item.name);
  return !!interaction && !SCRIPTED.has(interaction) && !/^(hover|focus)-/.test(interaction);
}
