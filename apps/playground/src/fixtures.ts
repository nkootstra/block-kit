// Fixture payloads live in folders under fixtures/: the JSON files at its top are
// bookkeeping (the baselines), `*.actions.json` files are payloads recorded in Block Kit Builder,
// `*.probe.json` and `*.behaviour.json` files are behaviour probes and their recordings, and
// `*.lock.json` files tie the references to their payloads, and `*.baseline.json` files list the
// differences from Slack that are already known.
const modules = import.meta.glob<{ default: unknown }>(
  [
    "../../../fixtures/*/**/*.json",
    "!../../../fixtures/**/*.actions.json",
    "!../../../fixtures/**/*.probe.json",
    "!../../../fixtures/**/*.behaviour.json",
    "!../../../fixtures/**/*.lock.json",
    "!../../../fixtures/**/*.baseline.json",
  ],
  { eager: true },
);

export interface Fixture {
  name: string;
  json: string;
}

export const fixtures: Fixture[] = Object.entries(modules)
  .map(([path, mod]) => ({
    name: path.replace(/^.*fixtures\//, "").replace(/\.json$/, ""),
    json: JSON.stringify(mod.default, null, 2),
  }))
  .sort((a, b) => a.name.localeCompare(b.name));
