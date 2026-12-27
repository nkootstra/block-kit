import { describe, expect, it } from "bun:test";
import {
  type FidelityData,
  fidelityMarkdown,
  fidelityToMarkdown,
  pct,
  textOnlyNote,
} from "./fidelity-markdown";

const count = (have: number, expected: number) => ({ have, expected });
const none = count(0, 0);
const variants = ["light", "dark", "mobile", "mobile+dark", "open", "scrolled", "hover", "focus"];

const data = {
  report: {
    references: 1876,
    fixtures: 308,
    captured: { first: "2026-10-25", last: "2026-12-07", onLast: 17 },
    coverage: {
      states: count(1383, 1404),
      input: count(29, 554),
      recordings: count(74, 174),
      behaviour: count(146, 147),
    },
    missing: {
      light: 0,
      dark: 0,
      mobile: 1,
      "mobile+dark": 1,
      open: 0,
      scrolled: 3,
      hover: 0,
      focus: 0,
      notCapturable: 16,
    },
    notCapturable: [{ fixture: "extra/file/remote-file.unverified", reason: "Draws nothing" }],
    pixels: {
      scored: 1875,
      zero: 826,
      underOne: 1861,
      worst: { reference: "a@b", mismatch: 22.59 },
    },
    textOnly: 1,
    text: { checked: 1876, clean: 1756 },
    types: [
      {
        id: "table",
        name: "table block",
        kind: "block",
        fixtures: 4,
        references: 24,
        variants: {
          light: count(4, 4),
          dark: count(4, 4),
          mobile: count(4, 4),
          "mobile+dark": count(4, 4),
          open: none,
          scrolled: count(5, 8),
          hover: none,
          focus: none,
        },
        missing: ["extra/table@scrolled-end+mobile", "extra/wide"],
        notCapturable: [],
        pixels: { scored: 24, zero: 17, underOne: 24, worst: null },
        text: { checked: 24, clean: 24 },
      },
      {
        id: "file",
        name: "file block",
        kind: "block",
        fixtures: 0,
        references: 0,
        variants: Object.fromEntries(variants.map((v) => [v, none])),
        missing: [],
        notCapturable: [{ fixture: "extra/file/remote-file.unverified", reason: "Draws nothing" }],
        pixels: { scored: 0, zero: 0, underOne: 0, worst: null },
        text: { checked: 0, clean: 0 },
      },
    ],
  },
  variants,
  labels: {},
  tolerance: 0.1,
  docs: { table: "/blocks/table" },
} as unknown as FidelityData;

describe("fidelityToMarkdown", () => {
  it("gives the summary's numbers", () => {
    const md = fidelityToMarkdown(data, "summary");
    expect(md).toContain("**1,876** captures of Slack's own rendering, of 308 payloads");
    expect(md).toContain("Last captured **December 7, 2026** (17 that day)");
    expect(md).toContain("**1,383 of 1,404** expected states captured (98.5%)");
    expect(md).toContain("**29 of 554** hover and focus states");
  });

  it("states the baselines and the tolerance", () => {
    const md = fidelityToMarkdown(data, "baseline");
    expect(md).toContain("**826 of 1,875** captures at 0.00% pixel mismatch (44%)");
    expect(md).toContain("**22.59%** is the largest mismatch recorded, in `a@b`");
    expect(md).toContain("more than 0.1 percentage points");
    expect(md).toContain("1 capture shows a submitted modal and is compared for text only");
  });

  it("tabulates a kind's types, with incomplete cells in bold and uncapturable types explained", () => {
    const lines = fidelityToMarkdown(data, "types", "block").split("\n");
    expect(lines[0]).toBe(
      "| Type | Payloads | Light | Dark | Mobile | Mobile dark | Opened | Scrolled | Hover | Focus | At 0.00% |",
    );
    expect(lines[2]).toBe(
      "| [`table`](/blocks/table) | 4 | 4 ✓ | 4 ✓ | 4 ✓ | 4 ✓ | – | **5 of 8** | – | – | 17 of 24 |",
    );
    expect(lines[3]).toStartWith("| `file` | 0 | Not captured: Draws nothing. |");
    // Every row has as many cells as the header.
    const cells = (line: string) => line.split(" | ").length;
    for (const line of lines) expect(cells(line)).toBe(cells(lines[0] ?? ""));
    expect(fidelityToMarkdown(data, "types", "element").split("\n")).toHaveLength(2);
  });

  it("lists the gaps", () => {
    const md = fidelityToMarkdown(data, "gaps");
    expect(md).toContain("mobile 1, mobile dark 1, scrolled 3. Another 16");
    expect(md).toContain("525 have no capture yet");
    expect(md).toContain("- `extra/file/remote-file.unverified`: Draws nothing.");
    expect(md).toContain("- `table` (2): `extra/table@scrolled-end+mobile`, `extra/wide (light)`");
  });
});

describe("fidelityMarkdown", () => {
  it("leaves a tag with props it doesn't know as it is", () => {
    expect(fidelityMarkdown({ props: { part: "everything" } })).toBeNull();
    expect(fidelityMarkdown({ props: { part: "types", kind: "composition" } })).toBeNull();
  });
});

describe("textOnlyNote", () => {
  it("agrees with the count, and says nothing when every capture is scored", () => {
    expect(textOnlyNote(0)).toBe("");
    expect(textOnlyNote(2)).toContain("2 captures show a submitted modal and are compared");
  });
});

describe("pct", () => {
  it("rounds down, so nearly all never reads as all", () => {
    expect(pct(1403, 1404)).toBe(" (99.9%)");
    expect(pct(0, 0)).toBe("");
  });
});
