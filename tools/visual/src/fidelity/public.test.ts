import { describe, expect, it } from "bun:test";
import { attributes, badge, publicReport, variantOf, type Inputs } from "./public";

const divider = { blocks: [{ type: "divider" }] };
const select = {
  blocks: [
    { type: "divider" },
    { type: "actions", elements: [{ type: "static_select", action_id: "s", options: [] }] },
  ],
};
const modal = { type: "modal", blocks: [{ type: "divider" }] };
const unverified = { blocks: [{ type: "file", external_id: "F0123456789", source: "remote" }] };

function inputs(overrides: Partial<Inputs> = {}): Inputs {
  return {
    payloads: new Map<string, unknown>([
      ["extra/divider", divider],
      ["extra/select", select],
      ["extra/modal", modal],
      ["extra/remote-file.unverified", unverified],
    ]),
    references: new Set([
      "extra/divider",
      "extra/divider@dark",
      "extra/divider@mobile",
      "extra/divider@mobile+dark",
      "extra/select",
      "extra/select@dark",
      "extra/select@open",
      "extra/select@hover-field-1",
      "extra/select@expanded",
      "extra/modal",
      "extra/modal@dark",
    ]),
    lock: {
      "extra/divider": { payload: "a", reference: "b", captured: "2026-11-01" },
      "extra/select": { payload: "a", reference: "b", captured: "2026-12-02" },
      "extra/modal": { payload: "a", reference: "b", captured: "2026-12-02" },
    },
    visual: { "extra/divider": 0, "extra/divider@dark": 0.5, "extra/select": 3.25 },
    text: { "extra/divider": [], "extra/select": ["width|Pick|1"] },
    recordings: new Set(),
    probes: { specs: new Set(), recorded: new Set() },
    notCapturable: {},
    ...overrides,
  };
}

describe("variantOf", () => {
  it("puts each expected state in its column", () => {
    expect(variantOf("")).toBe("light");
    expect(variantOf("@dark")).toBe("dark");
    expect(variantOf("@mobile")).toBe("mobile");
    expect(variantOf("@mobile+dark")).toBe("mobile+dark");
    expect(variantOf("@open+dark")).toBe("open");
    expect(variantOf("@confirm")).toBe("open");
    expect(variantOf("@dialog+dark")).toBe("open");
    expect(variantOf("@mobile+full")).toBe("scrolled");
    expect(variantOf("@full")).toBe("scrolled");
    expect(variantOf("@scrolled-end+mobile")).toBe("scrolled");
    expect(variantOf("@hover-button-1")).toBe("hover");
    expect(variantOf("@focus-field-1")).toBe("focus");
  });
});

describe("attributes", () => {
  const dividerFound: [Record<string, unknown>, string | undefined][] = [
    [{ type: "divider" }, "blocks"],
  ];
  const selectFound: [Record<string, unknown>, string | undefined][] = [
    [{ type: "static_select" }, "elements"],
  ];
  it("gives every type the plain states", () => {
    expect(attributes("", dividerFound)).toBe(true);
    expect(attributes("@mobile+dark", dividerFound)).toBe(true);
  });
  it("gives an open menu and a held control only to the type that has them", () => {
    expect(attributes("@open", dividerFound)).toBe(false);
    expect(attributes("@open", selectFound)).toBe(true);
    expect(attributes("@hover-field-1", dividerFound)).toBe(false);
    expect(attributes("@hover-field-1", selectFound)).toBe(true);
    expect(attributes("@hover-button-1", selectFound)).toBe(false);
  });
  it("gives the wide states only to wide blocks", () => {
    expect(attributes("@mobile+full", dividerFound)).toBe(false);
    expect(attributes("@scrolled-end+mobile", [[{ type: "table" }, "blocks"]])).toBe(true);
  });
});

describe("publicReport", () => {
  const report = publicReport(inputs());

  it("counts every committed capture and fixture", () => {
    expect(report.references).toBe(11);
    expect(report.fixtures).toBe(4);
  });

  it("dates the captures from the lock", () => {
    expect(report.captured).toEqual({ first: "2026-11-01", last: "2026-12-02", onLast: 2 });
  });

  it("agrees with coverage.ts on expected states", () => {
    // divider 4, select 4 + 2 open, modal 2 (no mobile), the unverified file 4.
    expect(report.coverage.states).toEqual({ have: 9, expected: 16 });
    expect(report.coverage.input).toEqual({ have: 1, expected: 2 });
  });

  it("keeps what Block Kit Builder can't render apart from what isn't captured yet", () => {
    expect(report.notCapturable).toEqual([
      {
        fixture: "extra/remote-file.unverified",
        reason: "Marked unverified: Block Kit Builder can't show it",
      },
    ]);
    expect(report.missing).toMatchObject({
      mobile: 1,
      "mobile+dark": 1,
      open: 1,
      notCapturable: 4,
    });
    const file = report.types.find((t) => t.id === "file");
    expect(file?.fixtures).toBe(0);
    expect(file?.notCapturable.map((n) => n.fixture)).toEqual(["extra/remote-file.unverified"]);
  });

  it("uses NOT_CAPTURABLE's reason when it has one", () => {
    const withReason = publicReport(
      inputs({ notCapturable: { "extra/remote-file.unverified": "Needs a real remote file" } }),
    );
    expect(withReason.notCapturable[0]?.reason).toBe("Needs a real remote file");
  });

  it("lists per type what it has and what it lacks, without charging the open state to the divider", () => {
    const dividerRow = report.types.find((t) => t.id === "divider");
    expect(dividerRow?.fixtures).toBe(3);
    expect(dividerRow?.variants.light).toEqual({ have: 3, expected: 3 });
    expect(dividerRow?.variants.mobile).toEqual({ have: 1, expected: 2 });
    expect(dividerRow?.variants.open).toEqual({ have: 0, expected: 0 });
    expect(dividerRow?.missing).toEqual(["extra/select@mobile", "extra/select@mobile+dark"]);

    const selectRow = report.types.find((t) => t.id === "static_select");
    expect(selectRow?.fixtures).toBe(1);
    expect(selectRow?.references).toBe(5);
    expect(selectRow?.variants.open).toEqual({ have: 1, expected: 2 });
    expect(selectRow?.variants.hover).toEqual({ have: 1, expected: 1 });
    expect(selectRow?.variants.focus).toEqual({ have: 0, expected: 1 });
    expect(selectRow?.missing).toContain("extra/select@open+dark");
    expect(selectRow?.missing).toContain("extra/select@focus-field-1");
  });

  it("reports the baselines as recorded, not as a pass", () => {
    expect(report.pixels).toEqual({
      scored: 3,
      zero: 1,
      underOne: 2,
      worst: { reference: "extra/select", mismatch: 3.25 },
    });
    expect(report.text).toEqual({ checked: 2, clean: 1 });
  });

  it("counts the submitted modals, whose pixels aren't scored", () => {
    expect(report.textOnly).toBe(0);
    const { references } = inputs();
    const submitted = publicReport(
      inputs({ references: new Set([...references, "extra/modal@submit-errors"]) }),
    );
    expect(submitted.textOnly).toBe(1);
    expect(submitted.references).toBe(12);
  });

  it("lists types without fixtures too, so missing coverage shows", () => {
    const video = report.types.find((t) => t.id === "video");
    expect(video?.fixtures).toBe(0);
    expect(video?.pixels.worst).toBeNull();
  });
});

describe("badge", () => {
  it("is a shields.io endpoint that counts captures", () => {
    expect(badge({ references: 1876 })).toEqual({
      schemaVersion: 1,
      label: "checked against Slack",
      message: "1,876 captures",
      color: "3565fd",
    });
  });
});
