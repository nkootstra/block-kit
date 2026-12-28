import { describe, expect, it } from "bun:test";
import { causeOf } from "./giveups";
import { captureItems, holdForFile, needsPerson, notCapturable } from "./items";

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

  it("captures a state, theme or width that has no reference yet when its name is given", () => {
    const names = [
      "message/new@open+dark",
      "message/new@mobile",
      "catalog/agents/feedback@clicked+dark",
    ];
    const items = captureItems({ references, payloads, probes, prefixes: names });
    expect(items).toEqual([
      {
        name: "catalog/agents/feedback@poke-1+dark",
        payload: { blocks: [{ type: "actions" }] },
        probe,
        references: ["catalog/agents/feedback@clicked+dark"],
      },
      { name: "message/new@mobile", payload: { blocks: [{ type: "divider" }] } },
      { name: "message/new@open+dark", payload: { blocks: [{ type: "divider" }] } },
    ]);
  });

  // `new@open+dark` was captured first, `new@pick-down` is another state and `@focus-field-10` a
  // tenth field: none of them is the state asked for.
  it.each([
    ["a variant of it", "message/new@pick", ["message/new@pick+dark"]],
    [
      "a variant of it and a longer state",
      "message/new@pick",
      ["message/new@pick+mobile", "message/new@pick-down"],
    ],
    ["a longer state", "message/new@open", ["message/new@open-pick-option-1"]],
    ["a tenth control", "message/new@focus-field-1", ["message/new@focus-field-10"]],
  ])("captures a new name when %s has a reference already", (_, name, existing) => {
    const items = captureItems({
      references: [...references, ...existing],
      payloads,
      probes,
      prefixes: [name],
    });
    expect(items.map((i) => i.name)).toEqual(expect.arrayContaining([name, ...existing]));
    expect(items).toHaveLength(1 + existing.length);
  });

  it("takes part of a name as a prefix, not as a state of its own", () => {
    const names = ["message/approval@mob", "catalog/agents/feedback@po", "message/gone@dark"];
    const items = captureItems({ references, payloads, probes, prefixes: names });
    expect(items.map((i) => i.name)).toEqual([
      "catalog/agents/feedback@poke-1",
      "message/approval@mobile+dark",
    ]);
  });

  it("takes part of a name only a probe takes as a prefix", () => {
    const [known, prefixes] = [["message/approval"], ["catalog/agents/feedback@click"]];
    const items = captureItems({ references: known, payloads, probes, prefixes });
    expect(items.map((i) => i.name)).toEqual(["catalog/agents/feedback@poke-1"]);
  });

  it("refuses names that no reference can have, all at once", () => {
    const wrong = ["message/new@dark+mobile", "message/new@Open", "message/new@hover-buton-1"];
    const prefixes = ["message/approval", ...wrong];
    expect(() => captureItems({ references, payloads, probes, prefixes })).toThrow(
      `not a reference name (tools/visual/src/names.ts): ${wrong.join(", ")}`,
    );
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

describe("notCapturable", () => {
  const item = (name: string) => ({ name, payload: { blocks: [] } });
  const items = ["demo/refused", "demo/refused@dark", "demo/refused-too", "demo/shown"].map(item);
  const reasons = { "demo/refused": "the Builder refuses it" };

  it("leaves out every item of a fixture the Builder can't show, with its reason", () => {
    const expected = new Map([
      ["demo/refused", "the Builder refuses it"],
      ["demo/refused@dark", "the Builder refuses it"],
    ]);
    expect(notCapturable(items, [], reasons)).toEqual(expected);
    expect(notCapturable(items, ["demo/"], reasons)).toEqual(expected);
  });

  it("tries one again when it is named whole", () => {
    expect([...notCapturable(items, ["demo/refused"], reasons).keys()]).toEqual([]);
    expect([...notCapturable(items, ["demo/refused@dark"], reasons).keys()]).toEqual([
      "demo/refused",
    ]);
  });

  it("knows the fixtures without a reference that the Builder can't show", () => {
    const names = [
      "extra/actions/workflow-button.unverified",
      "extra/fidelity/message-attachments/mixed",
      "extra/fidelity/workflow-button/mixed",
      "extra/file/remote-file.unverified",
    ];
    expect([...notCapturable(names.map(item), []).keys()]).toEqual(names);
  });
});

describe("holdForFile", () => {
  const placeholder = "https://files.slack.com/files-pri/T0000001-F0000001/file";
  const image = {
    name: "catalog/image/slack-image",
    payload: { blocks: [{ type: "image", slack_file: { url: placeholder }, alt_text: "x" }] },
  };
  const divider = { name: "message/approval", payload: { blocks: [{ type: "divider" }] } };

  it("holds an item whose payload uses the placeholder file when nothing maps it", () => {
    expect([...holdForFile([divider, image], {}).keys()]).toEqual(["catalog/image/slack-image"]);
  });

  it("holds an item whose placeholder file maps to nothing", () => {
    expect([...holdForFile([image], { [placeholder]: "" }).keys()]).toEqual([
      "catalog/image/slack-image",
    ]);
  });

  it("holds nothing once the placeholder file maps to a real file", () => {
    const real = "https://files.slack.com/files-pri/T1-F1/beagle.jpg";
    expect(holdForFile([divider, image], { [placeholder]: real }).size).toBe(0);
  });

  it("holds an item whose own placeholder file isn't mapped, though another is", () => {
    const landscape = "https://files.slack.com/files-pri/T0000001-F0000002/file";
    const wide = {
      name: "extra/image/wide",
      payload: { blocks: [{ type: "image", slack_file: { url: landscape }, alt_text: "x" }] },
    };
    const real = "https://files.slack.com/files-pri/T1-F1/beagle.jpg";
    const held = holdForFile([image, wide], { [placeholder]: real });
    expect([...held.keys()]).toEqual(["extra/image/wide"]);
    expect(held.get("extra/image/wide")).toContain(landscape);
  });

  it("holds nothing when no payload uses a Slack file", () => {
    expect(holdForFile([divider], {}).size).toBe(0);
  });

  it("gives up on a held item under its own cause, naming capture.local.json", () => {
    const error = holdForFile([image], {}).get("catalog/image/slack-image")!;
    expect(causeOf(error)).toBe("needs-file");
    expect(error).toContain("tools/visual/capture.local.json");
  });
});
