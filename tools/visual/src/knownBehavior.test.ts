import { describe, expect, it } from "bun:test";
import { join } from "node:path";
import { Glob } from "bun";
import {
  KNOWN_DIFFERENCES,
  type KnownDifference,
  staleDifferences,
  unknownDifferences,
} from "./knownBehavior";
import { FIXTURES } from "./paths";

describe("known behavior differences", () => {
  const LINE = 'after step 1 (key Enter): layers: Slack [], ours ["popover listbox"]';
  const known: KnownDifference[] = [
    { reason: "Enter closes Slack's list.", in: /multi/, line: /\(key Enter\): layers: / },
  ];

  it("lets through only what an entry explains, in the recordings it names", () => {
    const used = new Set<KnownDifference>();
    const other = 'after step 1 (key Enter): focus.where: Slack "preview", ours missing';
    expect(unknownDifferences("multi/actions@pick", [LINE, other], used, known)).toEqual([other]);
    expect(unknownDifferences("single/actions@pick", [LINE], used, known)).toEqual([LINE]);
  });

  it("reports an entry that no replay needed", () => {
    const used = new Set<KnownDifference>();
    expect(staleDifferences(used, known)).toEqual(known);
    unknownDifferences("multi/actions@pick", [LINE], used, known);
    expect(staleDifferences(used, known)).toEqual([]);
  });

  it("names recordings that exist", async () => {
    const names = [...new Glob("**/*.behaviour.json").scanSync(join(FIXTURES))].map((path) =>
      path.replace(/\.behaviour\.json$/, ""),
    );
    const unmatched = KNOWN_DIFFERENCES.filter((k) => k.in && !names.some((n) => k.in!.test(n)));
    expect(unmatched.map((k) => k.reason)).toEqual([]);
  });

  // No step has run yet, so what shows is an earlier capture's: capture the recording again.
  it("never explains a tooltip or card that shows before the first step", () => {
    const leftovers = [
      'before the first step: tooltip: Slack "More actions", ours null',
      'before the first step: layers: Slack ["popover"], ours []',
    ];
    const names = [...new Glob("**/*.behaviour.json").scanSync(join(FIXTURES))].map((path) =>
      path.replace(/\.behaviour\.json$/, ""),
    );
    const explained = names.filter(
      (name) => unknownDifferences(name, leftovers, new Set()).length < leftovers.length,
    );
    expect(names.length).toBeGreaterThan(0);
    expect(explained).toEqual([]);
  });

  // A failed replay compared nothing, so no entry may explain it.
  it("never explains a replay that failed", () => {
    const failed = "replay failed: our rendering has no link-1";
    expect(KNOWN_DIFFERENCES.filter((k) => k.line.test(failed))).toEqual([]);
  });
});
