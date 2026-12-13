import { describe, expect, it } from "bun:test";
import { captureItems, needsPerson } from "./items";

const payloads = new Map<string, unknown>([
  ["message/approval", [{ type: "divider" }]],
  ["message/deploy-approval", { blocks: [] }],
  ["message/new", [{ type: "divider" }]],
  ["catalog/agents/feedback", [{ type: "actions" }]],
]);
const references = [
  "message/approval",
  "message/approval@dark",
  "message/approval@mobile+dark",
  "message/deploy-approval",
  "catalog/agents/feedback@poke-1",
  "catalog/agents/feedback@clicked",
  "gone/fixture",
];
const probe = { steps: [{ click: "button-1" }, { snapshot: "clicked" }], snapshot: true };
const probes = new Map([["catalog/agents/feedback@poke-1", probe]]);

describe("captureItems", () => {
  it("lists every state, theme and width of the references under a prefix, with its payload", () => {
    expect(captureItems({ references, payloads, probes, prefixes: ["message/approval"] })).toEqual([
      { name: "message/approval", payload: { blocks: [{ type: "divider" }] } },
      { name: "message/approval@dark", payload: { blocks: [{ type: "divider" }] } },
      { name: "message/approval@mobile+dark", payload: { blocks: [{ type: "divider" }] } },
    ]);
  });

  it("adds fixtures without a reference and leaves out references without a fixture", () => {
    const names = captureItems({ references, payloads, probes, prefixes: [] }).map((i) => i.name);
    expect(names).toContain("message/new");
    expect(names).toContain("catalog/agents/feedback");
    expect(names).not.toContain("gone/fixture");
  });

  it("captures what a probe snapshots by running the probe", () => {
    const items = captureItems({ references, payloads, probes, prefixes: ["catalog/"] });
    expect(items).toEqual([
      { name: "catalog/agents/feedback", payload: { blocks: [{ type: "actions" }] } },
      {
        name: "catalog/agents/feedback@poke-1",
        payload: { blocks: [{ type: "actions" }] },
        probe,
      },
    ]);
  });
});

describe("needsPerson", () => {
  const item = (name: string) => ({ name, payload });
  const payload = { blocks: [] };

  it("is false for rest captures, scripted interactions, held input and probes", () => {
    for (const name of [
      "a",
      "a@dark",
      "a@mobile+dark",
      "a@open+dark",
      "a@confirm",
      "a@dialog",
      "a@submit-errors",
      "a@scrolled-end",
      "a@hover-button-1+dark",
      "a@focus-field-2",
      "a+full",
    ])
      expect([name, needsPerson(item(name))]).toEqual([name, false]);
    expect(needsPerson({ ...item("a@poke-1"), probe: { steps: [] } })).toBe(false);
  });

  it("is true for a fixture-specific interaction", () => {
    expect(needsPerson(item("a@expanded"))).toBe(true);
    expect(needsPerson(item("a@sort-asc+dark"))).toBe(true);
  });
});
