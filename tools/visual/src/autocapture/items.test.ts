import { describe, expect, it } from "bun:test";
import { causeOf } from "./giveups";
import { captureItems, needsFile, needsFileError, needsPerson } from "./items";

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
        references: ["catalog/agents/feedback@clicked", "catalog/agents/feedback@poke-1"],
      },
    ]);
  });

  it("runs a probe again, only taking snapshots, for a theme or width of what it snapshots", () => {
    const items = captureItems({
      references: [
        ...references,
        "catalog/agents/feedback@clicked+dark",
        "catalog/agents/feedback@clicked+mobile",
        "catalog/agents/feedback@poke-1+mobile",
      ],
      payloads,
      probes,
      prefixes: ["catalog/agents/feedback@poke-1+"],
    });
    expect(items).toEqual([
      {
        name: "catalog/agents/feedback@poke-1+dark",
        payload: { blocks: [{ type: "actions" }] },
        probe,
        references: ["catalog/agents/feedback@clicked+dark"],
      },
      {
        name: "catalog/agents/feedback@poke-1+mobile",
        payload: { blocks: [{ type: "actions" }] },
        probe,
        references: [
          "catalog/agents/feedback@clicked+mobile",
          "catalog/agents/feedback@poke-1+mobile",
        ],
      },
    ]);
    expect(items.map(needsPerson)).toEqual([false, false]);
  });
});

describe("captureItems with interaction steps", () => {
  const interactions = { "message/approval@expanded": [{ click: "pill-1" }] };

  it("gives a fixture-specific interaction its steps, in every theme and width", () => {
    const items = captureItems({
      references: ["message/approval@expanded", "message/approval@expanded+mobile+dark"],
      payloads,
      probes: new Map(),
      prefixes: ["message/approval@"],
      interactions,
    });
    expect(items.map((i) => i.steps)).toEqual([[{ click: "pill-1" }], [{ click: "pill-1" }]]);
    expect(items.map(needsPerson)).toEqual([false, false]);
  });

  it("gives other items no steps", () => {
    const items = captureItems({
      references: ["message/approval", "message/approval@sort-asc"],
      payloads,
      probes: new Map(),
      prefixes: ["message/approval"],
      interactions,
    });
    expect(items.every((i) => i.steps === undefined)).toBe(true);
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

describe("needsFile", () => {
  const placeholder = "https://files.slack.com/files-pri/T0000001-F0000001/file";
  const image = {
    name: "catalog/image/slack-image",
    payload: { blocks: [{ type: "image", slack_file: { url: placeholder }, alt_text: "x" }] },
  };

  it("holds an item whose payload uses the placeholder file when nothing maps it", () => {
    expect(needsFile(image, {})).toBe(true);
  });

  it("holds an item whose placeholder file maps to nothing", () => {
    expect(needsFile(image, { [placeholder]: "" })).toBe(true);
  });

  it("lets an item through once the placeholder file maps to a real file", () => {
    expect(
      needsFile(image, { [placeholder]: "https://files.slack.com/files-pri/T1-F1/beagle.jpg" }),
    ).toBe(false);
  });

  it("lets an item through whose payload uses no Slack file", () => {
    expect(
      needsFile({ name: "message/approval", payload: { blocks: [{ type: "divider" }] } }, {}),
    ).toBe(false);
  });

  it("gives up on such an item under its own cause, naming capture.local.json", () => {
    const error = needsFileError("catalog/image/slack-image");
    expect(causeOf(error)).toBe("needs-file");
    expect(error).toContain("tools/visual/capture.local.json");
  });
});
