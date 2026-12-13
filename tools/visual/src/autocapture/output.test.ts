import { describe, expect, it } from "bun:test";
import type { DriftReport } from "../drift";
import type { Behaviour } from "../probes";
import { isEmpty, selectCaptured, toImport } from "./output";

const payload = { blocks: [] };
const behaviour = {} as Behaviour;

describe("selectCaptured", () => {
  it("keeps only what the run asked for, recordings by name without theme or width", () => {
    const output = {
      references: { a: "<a>", "a@dark": "<b>", old: "<c>" },
      actions: { "a@expanded": {}, "old@expanded": {} },
      behaviour: { "a@poke-1": behaviour, "old@poke-1": behaviour },
    };
    const items = [
      { name: "a", payload },
      { name: "a@dark", payload },
      { name: "a@expanded+dark", payload },
      { name: "a@poke-1", payload, probe: { steps: [] } },
    ];
    expect(selectCaptured(output, items)).toEqual({
      references: { a: "<a>", "a@dark": "<b>" },
      actions: { "a@expanded": {} },
      behaviour: { "a@poke-1": behaviour },
    });
  });
});

describe("selectCaptured with a probe's snapshots", () => {
  it("keeps every reference an item lists, a probe's snapshots too", () => {
    const output = {
      references: { "t@filter-match": "<m>", "t@filter-empty": "<e>", "t@filter": "<f>" },
      actions: {},
      behaviour: { "t@filter": behaviour },
    };
    const probe = { steps: [] };
    const items = [
      { name: "t@filter", payload, probe, references: ["t@filter-empty", "t@filter-match"] },
    ];
    expect(selectCaptured(output, items).references).toEqual({
      "t@filter-match": "<m>",
      "t@filter-empty": "<e>",
    });
  });
});

describe("toImport", () => {
  it("leaves out unchanged references so they keep their capture day", () => {
    const capture = {
      references: { same: "1", moved: "2", fresh: "3", changed: "4" },
      actions: { "same@x": {} },
      behaviour: {},
    };
    const report: DriftReport = {
      unchanged: ["same"],
      drifted: [{ name: "moved", captured: "2026-01-01", changes: [] }],
      payloadChanged: [{ name: "changed", captured: "2026-01-01" }],
      new: ["fresh"],
      skipped: [],
      notCaptured: [],
    };
    expect(toImport(capture, report)).toEqual({
      references: { moved: "2", fresh: "3", changed: "4" },
      actions: { "same@x": {} },
      behaviour: {},
    });
    expect(
      isEmpty(
        toImport(
          { ...capture, actions: {} },
          { ...report, drifted: [], new: [], payloadChanged: [] },
        ),
      ),
    ).toBe(true);
  });
});
