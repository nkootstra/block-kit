import { describe, expect, it } from "bun:test";
import { checkTextBaseline, compareTextRuns, type TextRun, updateTextBaseline } from "./textRuns";

const run = (text: string, overrides: Partial<TextRun> = {}): TextRun => ({
  text,
  x: 10,
  y: 20,
  width: 100,
  fontSize: 15,
  fontWeight: 400,
  fontStyle: "normal",
  color: "rgb(29, 28, 29)",
  opacity: 1,
  background: "rgb(255, 255, 255)",
  linkCard: false,
  ...overrides,
});

describe("compareTextRuns motion", () => {
  const ease = "transition background-color 0.08s cubic-bezier(0.36, 0.19, 0.29, 1) 0s";

  it("reports a run whose element moves differently from Slack's", () => {
    const report = compareTextRuns(
      [run("Save", { motion: ease })],
      [run("Save", { motion: "transition background-color 0.15s ease 0s" })],
    );
    expect(report.motion).toEqual([
      { text: "Save", reference: ease, ours: "transition background-color 0.15s ease 0s" },
    ]);
  });

  it("reports motion Slack has and we don't", () => {
    const report = compareTextRuns([run("Save", { motion: ease })], [run("Save", { motion: "" })]);
    expect(report.motion).toEqual([{ text: "Save", reference: ease, ours: "none" }]);
  });

  it("says nothing when the reference recorded no motion", () => {
    const report = compareTextRuns([run("Save")], [run("Save", { motion: ease })]);
    expect(report.motion).toEqual([]);
  });

  it("reports one element once, however many runs it holds", () => {
    const report = compareTextRuns(
      [run("Save", { motion: ease }), run("Save", { motion: ease })],
      [run("Save", { motion: "" }), run("Save", { motion: "" })],
    );
    expect(report.motion).toHaveLength(1);
  });

  it("keeps motion out of the findings, so a text baseline never fails on it", () => {
    const report = compareTextRuns([run("Save", { motion: ease })], [run("Save", { motion: "" })]);
    expect(report.findings).toEqual([]);
  });
});

describe("compareTextRuns", () => {
  // A reference captured before snapshots kept placeholder colours paints them in the browser's
  // grey, which says nothing about Slack's.
  it("leaves out the colour of a run whose colour the reference didn't record", () => {
    const report = compareTextRuns(
      [run("Select a date", { color: "rgb(117, 117, 117)", colorUnknown: true })],
      [run("Select a date", { color: "rgb(97, 96, 97)" })],
    );
    expect(report.findings).toEqual([]);
  });

  it("matches identical runs without flagging anything", () => {
    const report = compareTextRuns([run("Hello")], [run("Hello")]);
    expect(report.matched).toBe(1);
    expect(report.differences).toEqual([]);
    expect(report.missing).toEqual([]);
    expect(report.extra).toEqual([]);
  });

  it("flags a run that moved by more than half a pixel", () => {
    const report = compareTextRuns([run("Hello", { x: 10 })], [run("Hello", { x: 13.33 })]);
    expect(report.differences).toEqual([
      { text: "Hello", property: "x", reference: "10", ours: "13.33" },
    ]);
  });

  it("ignores sub-pixel movement within half a pixel", () => {
    const report = compareTextRuns(
      [run("Hello", { y: 20, width: 100 })],
      [run("Hello", { y: 20.4, width: 99.6 })],
    );
    expect(report.differences).toEqual([]);
  });

  it("flags a different width, font size, weight and style", () => {
    const report = compareTextRuns(
      [run("Hello", { width: 100, fontSize: 15, fontWeight: 700, fontStyle: "italic" })],
      [run("Hello", { width: 96.67, fontSize: 13, fontWeight: 400, fontStyle: "normal" })],
    );
    expect(report.differences.map((d) => d.property)).toEqual([
      "width",
      "font-size",
      "font-weight",
      "font-style",
    ]);
  });

  it("flags a link that shows its address on hover on one side only", () => {
    const withCard = run("the docs", { linkCard: true });
    const without = run("the docs", { linkCard: false });
    expect(compareTextRuns([withCard], [without]).findings).toEqual(["link-card|the docs|0"]);
    expect(compareTextRuns([without], [withCard]).differences).toEqual([
      { text: "the docs", property: "link-card", reference: "none", ours: "card" },
    ]);
    expect(compareTextRuns([withCard], [withCard]).findings).toEqual([]);
  });

  it("accepts a known difference in a link's card", () => {
    const report = compareTextRuns(
      [run("h", { linkCard: true, linkCardKnown: true })],
      [run("h", { linkCard: false })],
    );
    expect(report.findings).toEqual([]);
  });

  it("flags a known difference in a link's card that is gone, whichever side changed", () => {
    for (const linkCard of [true, false]) {
      const report = compareTextRuns(
        [run("h", { linkCard, linkCardKnown: true })],
        [run("h", { linkCard })],
      );
      expect(report.findings).toEqual(["known-link-card|h|0"]);
    }
  });

  it("flags a colour three RGB steps off", () => {
    const report = compareTextRuns(
      [run("We'll only use this for receipts.", { color: "rgb(94, 93, 96)" })],
      [run("We'll only use this for receipts.", { color: "rgb(97, 96, 97)" })],
    );
    expect(report.differences).toEqual([
      {
        text: "We'll only use this for receipts.",
        property: "color",
        reference: "rgb(94, 93, 96)",
        ours: "rgb(97, 96, 97)",
      },
    ]);
  });

  it("compares colour as painted: a translucent colour over white equals its opaque blend", () => {
    const report = compareTextRuns(
      [run("Subtext", { color: "rgba(29, 28, 29, 0.7)" })],
      [run("Subtext", { color: "rgb(97, 96, 97)" })],
    );
    expect(report.differences).toEqual([]);
  });

  it("compares colour as painted: element opacity equals the same alpha in the colour", () => {
    const report = compareTextRuns(
      [run("This block isn't supported", { color: "rgba(29, 28, 29, 0.5)" })],
      [run("This block isn't supported", { color: "rgb(29, 28, 29)", opacity: 0.5 })],
    );
    expect(report.differences).toEqual([]);
  });

  it("blends a translucent colour over the run's own background", () => {
    const report = compareTextRuns(
      [run("Dark", { color: "rgba(255, 255, 255, 0.5)", background: "rgb(0, 0, 0)" })],
      [run("Dark", { color: "rgba(255, 255, 255, 0.5)", background: "rgb(255, 255, 255)" })],
    );
    expect(report.differences).toEqual([
      {
        text: "Dark",
        property: "color",
        reference: "rgb(128, 128, 128)",
        ours: "rgb(255, 255, 255)",
      },
    ]);
  });

  it("matches runs in order and reports the ones only one side has", () => {
    const report = compareTextRuns(
      [run("Title"), run("(optional)"), run("Body")],
      [run("Title"), run("Body"), run("Press 'enter' to submit")],
    );
    expect(report.matched).toBe(2);
    expect(report.missing.map((r) => r.text)).toEqual(["(optional)"]);
    expect(report.extra.map((r) => r.text)).toEqual(["Press 'enter' to submit"]);
  });

  // Slack keeps a picker's value in an <input> placed after the field's other text, we draw it
  // before; the same text, painted in the same place, is one run that sits elsewhere in the DOM.
  it("pairs a text the two sides hold in a different document order", () => {
    const report = compareTextRuns(
      [run("Pick a date"), run("04/28/1990", { x: 300 })],
      [run("04/28/1990", { x: 300 }), run("Pick a date")],
    );
    expect(report.matched).toBe(2);
    expect([report.missing, report.extra, report.differences]).toEqual([[], [], []]);
  });

  it("pairs repeated texts in order rather than all with the first", () => {
    const report = compareTextRuns(
      [run("Option", { y: 0 }), run("Option", { y: 30 })],
      [run("Option", { y: 0 }), run("Option", { y: 30 })],
    );
    expect(report.matched).toBe(2);
    expect(report.differences).toEqual([]);
  });

  // A select's field and its open menu's first row both read "--Select an item--"; Slack's snapshot
  // lists the menu row first and ours the field, so pairing them in order swapped the two.
  it("pairs repeated texts by where they paint when the two sides list them in another order", () => {
    const field = { x: 12, y: 40, width: 110, fontSize: 13 };
    const row = { x: 30, y: 82, width: 104, fontSize: 15, color: "rgb(255, 255, 255)" };
    const report = compareTextRuns(
      [run("--Select an item--", row), run("--Select an item--", field)],
      [run("--Select an item--", field), run("--Select an item--", row)],
    );
    expect(report.matched).toBe(2);
    expect(report.findings).toEqual([]);
  });

  it("still flags a repeated run that sits somewhere else, against its nearest counterpart", () => {
    const report = compareTextRuns(
      [run("Option", { y: 0 }), run("Option", { y: 30 })],
      [run("Option", { y: 0 }), run("Option", { y: 34 })],
    );
    expect(report.findings).toEqual(["y|Option|1"]);
  });

  it("matches texts that differ only in whitespace", () => {
    const report = compareTextRuns(
      [run("Press  'enter'\nto submit")],
      [run(" Press 'enter' to submit")],
    );
    expect(report.matched).toBe(1);
  });
});

describe("finding keys", () => {
  it("keys a difference by property, text and occurrence among runs with that text", () => {
    const report = compareTextRuns(
      [run("Option"), run("Option", { color: "rgb(94, 93, 96)" })],
      [run("Option"), run("Option", { color: "rgb(97, 96, 97)" })],
    );
    expect(report.findings).toEqual(["color|Option|1"]);
  });

  it("keys runs only one side has as missing or extra", () => {
    const report = compareTextRuns([run("Title"), run("(optional)")], [run("Title"), run("Hint")]);
    expect(report.findings).toEqual(["missing|(optional)|0", "extra|Hint|0"]);
  });
});

describe("checkTextBaseline", () => {
  it("fails when one finding is fixed and another appears, even though the count is unchanged", () => {
    const verdict = checkTextBaseline(
      { "input/hint": ["x|Press 'enter' to submit|0"] },
      { "input/hint": ["color|We'll only use this for receipts.|0"] },
    );
    expect(verdict.failures).toEqual(["input/hint: new text finding x|Press 'enter' to submit|0"]);
    expect(verdict.improved).toEqual([
      "input/hint: resolved text finding color|We'll only use this for receipts.|0",
    ]);
  });

  it("passes a fixture whose findings are all in its baseline", () => {
    const verdict = checkTextBaseline({ same: ["color|A|0"] }, { same: ["color|A|0", "x|B|0"] });
    expect(verdict.failures).toEqual([]);
    expect(verdict.improved).toEqual(["same: resolved text finding x|B|0"]);
  });

  it("reports a fixture without a baseline entry instead of failing it", () => {
    const verdict = checkTextBaseline({ fresh: ["color|A|0", "x|B|0"] }, {});
    expect(verdict.failures).toEqual([]);
    expect(verdict.unrecorded).toEqual(["fresh: 2 text findings"]);
  });
});

describe("updateTextBaseline", () => {
  it("records every fixture's findings on a full run, dropping fixtures no longer compared", () => {
    expect(
      updateTextBaseline(
        { gone: ["x|A|0"], kept: ["x|B|0"] },
        { kept: ["color|C|0"] },
        { full: true, lowerOnly: false },
      ),
    ).toEqual({ kept: ["color|C|0"] });
  });

  it("keeps fixtures a filtered run didn't compare", () => {
    expect(
      updateTextBaseline(
        { other: ["x|A|0"], kept: ["x|B|0"] },
        { kept: ["color|C|0"] },
        { full: false, lowerOnly: false },
      ),
    ).toEqual({ kept: ["color|C|0"], other: ["x|A|0"] });
  });

  it("with lowerOnly drops resolved findings, never adds new ones, and records new fixtures", () => {
    expect(
      updateTextBaseline(
        { known: ["color|A|0", "x|B|0"] },
        { known: ["color|A|0", "width|C|0"], fresh: ["x|D|0"] },
        { full: true, lowerOnly: true },
      ),
    ).toEqual({ fresh: ["x|D|0"], known: ["color|A|0"] });
  });
});
