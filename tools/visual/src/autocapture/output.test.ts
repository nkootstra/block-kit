import { describe, expect, it } from "bun:test";
import type { DriftReport } from "../drift";
import type { Behaviour } from "../probes";
import { importPartners, isEmpty, leftOut, notCompared, selectCaptured, toImport } from "./output";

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

describe("leftOut", () => {
  it("names the snapshots a probe took in a theme no item asks for and the items the Builder can't show", () => {
    const output = {
      references: { "t@details+dark": "<d>", "t@card": "<c>", "t@card+dark": "<cd>" },
      actions: {},
      behaviour: {},
    };
    const probe = { steps: [] };
    const items = [
      { name: "t@details", payload, probe, references: ["t@card"] },
      { name: "t@details+dark", payload, probe, references: ["t@details+dark"] },
    ];
    expect(leftOut(output, items, new Map([["a/workflow", "refused"]]))).toEqual([
      { name: "a/workflow", why: "refused" },
      {
        name: "t@card+dark",
        why: "captured with a probe's other snapshots, no committed reference",
      },
    ]);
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

describe("toImport after the pixel check", () => {
  const capture = {
    references: { moved: "1", markup: "2", broken: "3", fresh: "4", same: "5" },
    actions: {},
    behaviour: {},
  };
  const report: DriftReport = {
    unchanged: ["same"],
    drifted: [
      {
        name: "moved",
        captured: "2026-01-01",
        changes: [],
        pixels: { name: "moved", before: 0.5, after: 0.75, gained: [] },
      },
      {
        name: "broken",
        captured: "2026-01-01",
        changes: [],
        pixels: { name: "broken", gained: [], error: "not compared" },
      },
    ],
    markupOnly: ["markup"],
    payloadChanged: [],
    new: ["fresh"],
    skipped: [],
    notCaptured: [],
  };

  it("imports what moves pixels and what is new, never what drifted in markup only", () => {
    expect(Object.keys(toImport(capture, report).references).toSorted()).toEqual([
      "fresh",
      "moved",
    ]);
  });

  it("leaves out and lists a reference the pixel check couldn't compare", () => {
    expect(toImport(capture, report).references).not.toHaveProperty("broken");
    expect(notCompared(report)).toEqual(["broken"]);
  });

  it("lists nothing as not compared when every drifted reference was", () => {
    expect(notCompared({ ...report, drifted: report.drifted.slice(0, 1) })).toEqual([]);
    expect(
      notCompared({ ...report, drifted: [{ name: "m", captured: "x", changes: [] }] }),
    ).toEqual([]);
  });
});

const moved = (name: string) => ({
  name,
  captured: "2026-01-01",
  changes: [],
  pixels: { name, before: 0.5, after: 2, gained: [] },
});

describe("toImport keeps a @pick with the @open it reads its list from", () => {
  const base: DriftReport = {
    unchanged: [],
    drifted: [],
    payloadChanged: [],
    new: [],
    skipped: [],
    notCaptured: [],
  };
  const capture = {
    references: { "f@open": "o", "f@pick": "p", "f@pick+dark": "pd", "g@open": "go" },
    actions: {},
    behaviour: {},
  };

  it("pulls in only the same fixture's picks, and only for its plain @open", () => {
    const wider = {
      ...capture,
      references: {
        ...capture.references,
        "f@open+dark": "od",
        "f@hover": "h",
        "g@pick": "gp",
      },
    };
    // compare.ts reads a pick's list from `<fixture>@open`, never from its dark or mobile form.
    expect(
      Object.keys(toImport(wider, { ...base, drifted: [moved("f@open+dark")] }).references),
    ).toEqual(["f@open+dark"]);
    expect(
      Object.keys(toImport(wider, { ...base, drifted: [moved("f@open")] }).references).toSorted(),
    ).toEqual(["f@open", "f@pick", "f@pick+dark"]);
  });

  it("imports the captured @open of a @pick that moved, and so the @open's other picks", () => {
    const report = { ...base, drifted: [moved("f@pick+dark")], markupOnly: ["f@open", "f@pick"] };
    expect(Object.keys(toImport(capture, report).references).toSorted()).toEqual([
      "f@open",
      "f@pick",
      "f@pick+dark",
    ]);
  });

  it("imports every captured @pick of an @open that moved", () => {
    const report = { ...base, drifted: [moved("f@open")], markupOnly: ["f@pick"] };
    expect(Object.keys(toImport(capture, report).references).toSorted()).toEqual([
      "f@open",
      "f@pick",
      "f@pick+dark",
    ]);
  });

  it("never imports a partner the pixel check couldn't compare", () => {
    const report = {
      ...base,
      drifted: [
        moved("f@pick"),
        { ...moved("f@open"), pixels: { ...moved("f@open").pixels, error: "not compared" } },
      ],
    };
    expect(Object.keys(toImport(capture, report).references)).toEqual(["f@pick"]);
  });
});

describe("importPartners", () => {
  const capture = {
    references: { "f@open": "o", "f@pick": "p", "f@pick+dark": "pd", "g@pick": "gp" },
    actions: {},
    behaviour: {},
  };
  const base: DriftReport = {
    unchanged: [],
    drifted: [],
    payloadChanged: [],
    new: [],
    skipped: [],
    notCaptured: [],
  };

  it("names each reference imported only as a partner, and the one it goes in with", () => {
    const report = { ...base, drifted: [moved("f@pick+dark"), moved("f@pick")] };
    expect(importPartners(capture, report)).toEqual([{ name: "f@open", with: "f@pick+dark" }]);
  });

  it("names none when every reference moves on its own or has no captured partner", () => {
    const report = { ...base, drifted: [moved("f@open"), moved("f@pick"), moved("f@pick+dark")] };
    expect(importPartners(capture, report)).toEqual([]);
    expect(importPartners(capture, { ...base, drifted: [moved("g@pick")] })).toEqual([]);
  });
});
