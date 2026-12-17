import { describe, expect, it } from "bun:test";
import { type Cause, causeOf, formatGiveUps, summarizeGiveUps } from "./giveups";

// The errors are the ones the live full run (2004 items, --unattended) gave up on.
const ERRORS: [string, Cause][] = [
  [
    "Error: contexts/multi_users_select/accessory@open: needs a person at the Builder, and nobody is at the terminal",
    "needs-person",
  ],
  [
    "Error: extra/fidelity/carousel/many-items@poke-arrow-2: step 1 finds no arrow-2",
    "missing-control",
  ],
  ["Error: extra/fidelity/carousel/x@poke: step 1 finds no scroller-1", "missing-control"],
  ["Error: x@scrolled-end+mobile: nothing in the preview scrolls sideways", "missing-control"],
  ["Error: x@poke: the preview has no arrow-1", "missing-control"],
  ["Error: x@poke: step 2 finds no option-2", "missing-control"],
  ["Error: x@open: timed out waiting for the interaction", "timeout"],
  ["Error: x: timed out waiting for the Builder window to render", "timeout"],
  [
    "Error: x: the preview never settled: it still showed the previous payload (the Builder didn't take the new one)",
    "previous-payload",
  ],
  ["Error: x: the Builder kept showing the previous payload", "previous-payload"],
  ["Error: x: the preview never settled: it kept changing", "never-settled"],
  ["Error: x: stalled: no progress for 5 min (waiting on: hover)", "stalled"],
  [
    "Error: catalog/image/slack-image: needs a workspace file: tools/visual/capture.local.json maps no file to https://files.slack.com/files-pri/T0000001-F0000001/file",
    "needs-file",
  ],
  ["Error: evaluate: Target page, context or browser has been closed", "other"],
];

describe("causeOf", () => {
  for (const [error, cause] of ERRORS)
    it(`files "${error.slice(0, 70)}" under ${cause}`, () => {
      expect(causeOf(error)).toBe(cause);
    });
});

describe("summarizeGiveUps", () => {
  const failed = new Map(ERRORS.map(([error], i) => [`item-${i}`, error]));

  it("counts the give-ups by cause so the counts add up to all of them", () => {
    const summary = summarizeGiveUps(failed);
    expect(summary.total).toBe(14);
    expect(summary.byCause).toEqual({
      "needs-person": ["item-0"],
      "missing-control": ["item-1", "item-2", "item-3", "item-4", "item-5"],
      timeout: ["item-6", "item-7"],
      "previous-payload": ["item-8", "item-9"],
      "never-settled": ["item-10"],
      stalled: ["item-11"],
      "needs-file": ["item-12"],
      other: ["item-13"],
    });
  });

  it("is empty when nothing was given up on", () => {
    expect(summarizeGiveUps(new Map())).toEqual({ total: 0, byCause: {} });
    expect(formatGiveUps(summarizeGiveUps(new Map()), failed)).toBe("");
  });
});

describe("formatGiveUps", () => {
  it("lists each cause with its count, what it means and its items", () => {
    const failed = new Map([
      ["a@open", "Error: a@open: needs a person at the Builder, and nobody is at the terminal"],
      ["b@poke", "Error: b@poke: step 1 finds no arrow-2"],
      ["c@poke", "Error: c@poke: step 1 finds no arrow-2"],
    ]);
    expect(formatGiveUps(summarizeGiveUps(failed), failed)).toBe(
      [
        "gave up on 3 items:",
        "  2 missing arrow or scroller: the preview has no control the item's steps need",
        "    b@poke: step 1 finds no arrow-2",
        "    c@poke: step 1 finds no arrow-2",
        "  1 needs a person at the Builder: an interaction capture.js can't script",
        "    a@open: needs a person at the Builder, and nobody is at the terminal",
        "",
      ].join("\n"),
    );
  });
});
