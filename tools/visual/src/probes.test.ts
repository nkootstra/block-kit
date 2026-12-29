import { describe, expect, it } from "bun:test";
import {
  describeStep,
  diffObservations,
  heldSnapshots,
  type Observation,
  parseProbe,
  probeSnapshots,
  replayWidth,
} from "./probes";

const rest: Observation = {
  focus: null,
  layers: [],
  activeOption: null,
  controls: { "field-1": { expanded: "false", value: "Pick" } },
};

describe("probes", () => {
  it("reads steps and refuses anything else", () => {
    expect(
      parseProbe({
        steps: [
          { click: "field-1" },
          { key: "ArrowDown" },
          { click: { role: "option", name: "Bravo" } },
          { type: "hi" },
          { hover: "button-2" },
          { wait: 100 },
          { wheel: 280 },
          { leave: true },
          { scroll: "scroller-1", left: "end" },
          { snapshot: "open-hover-bravo" },
          { press: "confirm-1" },
          { snapshot: "confirm-press-confirm-1" },
        ],
        snapshot: true,
      }),
    ).toMatchObject({ snapshot: true });
    for (const bad of [
      {},
      { steps: [] },
      { steps: [{ click: "nope-1" }] },
      { steps: [{ click: { role: "option" } }] },
      { steps: [{ key: "Enter", wait: 1 }] },
      { steps: [{ wait: -1 }] },
      { steps: [{ key: "Enter" }], extra: true },
      { steps: [{ scroll: "scroller-1" }] },
      { steps: [{ scroll: "scroller-1", left: "far" }] },
      { steps: [{ wheel: 0 }] },
      { steps: [{ wheel: "down" }] },
      { steps: [{ leave: false }] },
      { steps: [{ press: "button-1" }] },
      { steps: [{ press: "button-1" }, { wait: 100 }, { snapshot: "pressed" }] },
      { steps: [{ snapshot: "open" }] },
      { steps: [{ snapshot: "hover-button-1" }] },
      { steps: [{ snapshot: "Bad Name" }] },
    ])
      expect(() => parseProbe(bad)).toThrow();
  });

  it("reads holdActions and lists the references it holds", () => {
    expect(parseProbe({ holdActions: true, steps: [{ click: "button-1" }] })).toEqual({
      holdActions: true,
      steps: [{ click: "button-1" }],
    });
    expect(() => parseProbe({ holdActions: "yes", steps: [{ click: "button-1" }] })).toThrow();
    const probes = new Map([
      [
        "a/b@click-button-1",
        parseProbe({
          holdActions: true,
          steps: [{ click: "button-1" }, { snapshot: "mid-click" }],
          snapshot: true,
        }),
      ],
      ["a/b@open", parseProbe({ steps: [{ click: "field-1" }], snapshot: true })],
    ]);
    expect([...heldSnapshots(probes)].sort()).toEqual(["a/b@click-button-1", "a/b@mid-click"]);
  });

  it("compares a submit-only observation after the click and keeps a recorded initial state", () => {
    const steps = [{ click: "submit-1" }];
    const submitted = {
      ...rest,
      focus: { target: "submit-1", role: "button", name: "Submit", where: "preview" },
    };
    expect(diffObservations(steps, [submitted], [rest, submitted])).toEqual([]);
    expect(diffObservations(steps, [rest], [rest, submitted])).toContain(
      'after step 1 (click submit-1): focus.target: Slack missing, ours "submit-1"',
    );
    expect(diffObservations(steps, [submitted, submitted], [rest, submitted])).toContain(
      'before the first step: focus.target: Slack "submit-1", ours missing',
    );
  });

  it("lists where ours behaves differently, step by step", () => {
    const steps = [{ click: "field-1" }, { key: "ArrowDown" }];
    const slack: Observation[] = [
      rest,
      {
        focus: { target: "field-1", role: "combobox", name: "<member>", where: "preview" },
        layers: [{ kind: "popover", role: "listbox", scrollTop: 0 }],
        activeOption: "Alpha",
        controls: { "field-1": { expanded: "true", value: "Pick" } },
      },
      {
        focus: { target: "field-1", role: "combobox", name: "Pick", where: "preview" },
        layers: [{ kind: "popover", role: "listbox", scrollTop: 36 }],
        activeOption: "Bravo",
        controls: { "field-1": { expanded: "true", value: "Pick" } },
      },
    ];
    const ours: Observation[] = [
      rest,
      {
        focus: { target: "field-1", role: "button", name: "User One", where: "preview" },
        layers: [{ kind: "popover", role: "listbox", scrollTop: 0 }],
        activeOption: "Alpha",
        controls: { "field-1": { expanded: "true", value: "Pick" } },
      },
      {
        focus: { target: "field-1", role: "combobox", name: "Pick", where: "preview" },
        layers: [{ kind: "popover", role: "listbox", scrollTop: 0 }],
        activeOption: "Alpha",
        controls: { "field-1": { expanded: "true", value: "Pick" } },
      },
    ];
    expect(diffObservations(steps, slack, ours)).toEqual([
      'after step 1 (click field-1): focus.role: Slack "combobox", ours "button"',
      "after step 2 (key ArrowDown): layers.0.scrollTop: Slack 36, ours 0",
      'after step 2 (key ArrowDown): activeOption: Slack "Bravo", ours "Alpha"',
    ]);
    expect(diffObservations(steps, slack, slack)).toEqual([]);
  });

  // Slack draws a tooltip in a popover container, which observe.js counts as a layer; ours draws
  // it in .sbk-tooltip, which it doesn't. The tooltip field compares them.
  it("doesn't count Slack's tooltip as an open layer", () => {
    const steps = [{ hover: "copy-1" }];
    const tip = { ...rest, tooltip: "Copy" };
    const slack: Observation[] = [
      rest,
      { ...tip, layers: [{ kind: "popover", role: null, scrollTop: 0 }] },
    ];
    expect(diffObservations(steps, slack, [rest, tip])).toEqual([]);
    expect(diffObservations(steps, slack, [rest, { ...rest, tooltip: null }])).toEqual([
      'after step 1 (hover copy-1): tooltip: Slack "Copy", ours null',
    ]);
  });

  // Slack marks its confirm dialog role "dialog"; ours keeps "alertdialog" on purpose, the role
  // WAI-ARIA gives a dialog that interrupts to ask for confirmation.
  it("treats our alertdialog as Slack's dialog", () => {
    const steps = [{ click: "button-1" }];
    const open = (role: string): Observation => ({
      ...rest,
      focus: { where: "layer", target: null, role, name: "Are you sure?" },
      layers: [{ kind: "dialog", role, scrollTop: 0 }],
    });
    expect(diffObservations(steps, [rest, open("dialog")], [rest, open("alertdialog")])).toEqual(
      [],
    );
    expect(diffObservations(steps, [rest, open("listbox")], [rest, open("alertdialog")])).toEqual([
      'after step 1 (click button-1): focus.role: Slack "listbox", ours "alertdialog"',
      'after step 1 (click button-1): layers: Slack ["dialog listbox"], ours ["dialog alertdialog"]',
    ]);
  });

  it("describes a step for a report line", () => {
    expect(describeStep({ click: { role: "option", name: "Bravo" } })).toBe('click option "Bravo"');
    expect(describeStep({ type: "hi" })).toBe('type "hi"');
  });

  it("names the references a probe captures, with the steps that lead to each", () => {
    const steps = [
      { click: "field-1" },
      { hover: "option-2" },
      { snapshot: "open-hover-bravo" },
      { click: "option-2" },
    ];
    expect(
      probeSnapshots(
        new Map([
          ["x/y@pick", { steps }],
          ["x/y@end", { steps: [{ click: "button-1" }], snapshot: true }],
        ]),
      ),
    ).toEqual(
      new Map([
        ["x/y@open-hover-bravo", steps.slice(0, 2)],
        ["x/y@end", [{ click: "button-1" }]],
      ]),
    );
  });
});

describe("replayWidth", () => {
  const blocks = [{ type: "divider" }];

  it("replays a message and App Home at the 512px they are recorded at", () => {
    expect(replayWidth("extra/section/a", { blocks })).toBe(512);
    expect(replayWidth("extra/home/a", { type: "home", blocks })).toBe(512);
  });

  it("replays a message and App Home in extra/wide at the preview's full width", () => {
    expect(replayWidth("extra/wide/carousel", { blocks })).toBe(660);
    expect(replayWidth("extra/wide/home", { type: "home", blocks })).toBe(660);
  });

  it("replays an attachment at the preview's full width, in any folder", () => {
    expect(replayWidth("extra/a/attachment", { attachments: [{ blocks }] })).toBe(660);
  });

  it("takes a message with blocks and attachments for a message, as the Builder does", () => {
    expect(replayWidth("extra/a/both", { blocks, attachments: [{ blocks }] })).toBe(512);
  });

  it("replays a modal at 520px, also one in extra/wide", () => {
    expect(replayWidth("extra/modal/a", { type: "modal", blocks })).toBe(520);
    expect(replayWidth("extra/wide/modal", { type: "modal", blocks })).toBe(520);
  });
});
