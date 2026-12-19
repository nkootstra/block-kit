import { describe, expect, it } from "bun:test";
import { hashPayload, isFixturePayload, type Lock, readPayloads, sha256, verify } from "./lock";

const payload = { blocks: [{ type: "divider" }] };
const html = "<div>divider</div>";
const entry = { payload: hashPayload(payload), reference: sha256(html), captured: "2026-09-28" };

describe("hashPayload", () => {
  it("ignores key order and formatting", () => {
    expect(hashPayload(JSON.parse('{ "b": 1,\n  "a": [ {"y": 2, "x": 1} ] }'))).toBe(
      hashPayload({ a: [{ x: 1, y: 2 }], b: 1 }),
    );
  });

  it("changes with the payload's content", () => {
    expect(hashPayload({ a: [1, 2] })).not.toBe(hashPayload({ a: [2, 1] }));
  });
});

describe("verify", () => {
  const run = (lock: Lock, references: [string, string][], payloads: [string, unknown][]) =>
    verify(lock, new Map(references), new Map(payloads));

  it("accepts a reference captured from its current payload", () => {
    expect(run({ divider: entry }, [["divider", html]], [["divider", payload]])).toEqual({
      problems: [],
      uncaptured: [],
    });
  });

  it("refuses a reference that still shows the Builder workspace's members or IDs", () => {
    const leaky =
      '<span data-qa="member_name">Ada Lovelace</span><img src="https://ca.slack-edge.com/T0EXAMPLE01-U0EXAMPLE02-1">';
    const result = run(
      { divider: { ...entry, reference: sha256(leaky) } },
      [["divider", leaky]],
      [["divider", payload]],
    );
    expect(result.problems.map((p) => p.message)).toEqual([
      expect.stringMatching(/shows the Builder workspace: .*member name "Ada Lovelace"/),
    ]);
  });

  it("refuses a reference drawn with a Lato other than Lato 3, naming each file once", () => {
    const face = (file: string) =>
      `@font-face { font-family: Slack-Lato; font-weight: 400; font-style: normal; src: url("https://a.slack-edge.com/${file}") format("woff2"); }`;
    const lato2 = `<style>${face("lato-regular-ef8e44a.woff2")}\n${face("lato-regular-ef8e44a.woff2")}\n${face("lato-3-lato-bold-1b2c3d4.woff2")}</style>${html}`;
    const result = run(
      { divider: { ...entry, reference: sha256(lato2) } },
      [["divider", lato2]],
      [["divider", payload]],
    );
    expect(result.problems).toEqual([
      {
        name: "divider",
        message:
          "records a Lato other than Lato 3, the one the package ships: lato-regular-ef8e44a.woff2; recapture it in Block Kit Builder",
      },
    ]);
  });

  it("matches a state reference to its fixture's payload", () => {
    const result = run({ "divider@open": entry }, [["divider@open", html]], [["divider", payload]]);
    expect(result.problems).toEqual([]);
  });

  it("matches a dark, mobile or combined capture to its fixture's payload", () => {
    const names = ["divider@dark", "divider@mobile", "divider@open+mobile+dark"];
    const result = run(
      Object.fromEntries(names.map((n) => [n, entry])),
      names.map((n) => [n, html]),
      [["divider", payload]],
    );
    expect(result.problems).toEqual([]);
  });

  it("flags a reference whose name isn't in the one canonical order", () => {
    const result = run(
      { "divider@dark+open": entry },
      [["divider@dark+open", html]],
      [["divider", payload]],
    );
    expect(result.problems.map((p) => p.name)).toEqual(["divider@dark+open"]);
  });

  it("flags a reference whose payload changed after the capture", () => {
    const result = run(
      { divider: entry },
      [["divider", html]],
      [["divider", { blocks: [{ type: "header" }] }]],
    );
    expect(result.problems).toEqual([
      {
        name: "divider",
        message: "payload changed since the 2026-09-28 capture; recapture it in Block Kit Builder",
      },
    ]);
  });

  it("flags a reference edited by hand", () => {
    const result = run(
      { divider: entry },
      [["divider", "<div>edited</div>"]],
      [["divider", payload]],
    );
    expect(result.problems.map((p) => p.message)).toEqual([
      "reference HTML differs from the captured snapshot; edit it through a normalize rule",
    ]);
  });

  it("flags a scrolled reference whose scroll containers never left the start", () => {
    const at = (scrollLeft: number) =>
      `<script type="application/json" id="sbk-reference-meta">{"scrollers":[{"ref":"3","scrollWidth":1408,"clientWidth":320,"scrollLeft":${scrollLeft}}]}</script>${html}`;
    const unscrolled = at(0);
    const scrolled = at(300);
    const result = run(
      {
        "divider@scrolled+mobile": { ...entry, reference: sha256(unscrolled) },
        "divider@scrolled-end": { ...entry, reference: sha256(scrolled) },
      },
      [
        ["divider@scrolled+mobile", unscrolled],
        ["divider@scrolled-end", scrolled],
      ],
      [["divider", payload]],
    );
    expect(result.problems).toEqual([
      {
        name: "divider@scrolled+mobile",
        message:
          "captured before it scrolled: every scroll container is at its start; recapture it in Block Kit Builder",
      },
    ]);
  });

  it("flags a reference that shows a block its payload never names", () => {
    const buttons = {
      blocks: [{ type: "actions", elements: [{ type: "workflow_button", action_id: "run" }] }],
    };
    const refused =
      `<script type="application/json" id="sbk-reference-meta">${JSON.stringify({ payload: buttons })}</script>` +
      '<div role="group" aria-label="Divider block, position 1 of 1"></div>';
    const result = run(
      {
        buttons: {
          payload: hashPayload(buttons),
          reference: sha256(refused),
          captured: "2026-12-13",
        },
      },
      [["buttons", refused]],
      [["buttons", buttons]],
    );
    expect(result.problems).toEqual([
      {
        name: "buttons",
        message:
          "shows a Divider block its payload doesn't have: the Builder refused this payload; recapture it or leave the fixture out",
      },
    ]);
  });

  it("flags a reference at rest whose scroll container an earlier capture left scrolled", () => {
    // area-multi-series@mobile was captured 60px scrolled, where @hover-menu-1+mobile had left the
    // chart (17 December 2026); a held hover may scroll its control into view.
    const scrolled = `<script type="application/json" id="sbk-reference-meta">{"scrollers":[{"ref":"3","scrollWidth":400,"clientWidth":320,"scrollLeft":60}]}</script>${html}`;
    const result = run(
      {
        "divider@mobile": { ...entry, reference: sha256(scrolled) },
        "divider@hover-button-1+mobile": { ...entry, reference: sha256(scrolled) },
      },
      [
        ["divider@mobile", scrolled],
        ["divider@hover-button-1+mobile", scrolled],
      ],
      [["divider", payload]],
    );
    expect(result.problems).toEqual([
      {
        name: "divider@mobile",
        message:
          "captured scrolled, as an earlier item left it: a scroll container isn't at its start; recapture it in Block Kit Builder",
      },
    ]);
  });

  it("flags references missing from the lock, and lock entries without a reference", () => {
    const result = run({ gone: entry }, [["divider", html]], [["divider", payload]]);
    expect(result.problems.map((p) => p.name)).toEqual(["divider", "gone"]);
  });

  it("flags a reference without a fixture", () => {
    expect(run({ divider: entry }, [["divider", html]], []).problems).toHaveLength(1);
  });

  it("reports fixtures that were never captured without failing them", () => {
    expect(run({}, [], [["divider", payload]])).toEqual({
      problems: [],
      uncaptured: ["divider"],
    });
  });
});

describe("isFixturePayload", () => {
  it("accepts a payload inside a fixture folder", () => {
    expect(isFixturePayload("catalog/actions/button.json")).toBe(true);
  });

  it("rejects the bookkeeping files at the top of fixtures/", () => {
    expect(isFixturePayload("references.lock.json")).toBe(false);
    expect(isFixturePayload("visual-baseline.linux.json")).toBe(false);
    expect(isFixturePayload("text-baseline.darwin.json")).toBe(false);
  });

  it("rejects action payloads recorded in Block Kit Builder", () => {
    expect(isFixturePayload("catalog/actions/button@click.actions.json")).toBe(false);
    expect(isFixturePayload("catalog/actions/button@arrows.probe.json")).toBe(false);
    expect(isFixturePayload("catalog/actions/button@arrows.behaviour.json")).toBe(false);
  });
});

describe("readPayloads", () => {
  it("lists only fixture payloads, not the recorded action payloads beside them", async () => {
    const names = [...(await readPayloads()).keys()];
    expect(names.filter((n) => n.endsWith(".actions"))).toEqual([]);
  });
});
