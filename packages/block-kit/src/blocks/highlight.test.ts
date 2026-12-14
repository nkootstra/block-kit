import { afterEach, describe, expect, it, vi } from "vitest";
import { highlight } from "./highlight";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("highlight", () => {
  // Slack's highlighter stops on a line after 20ms and leaves the rest of it one token; Shiki's
  // default stops after 500ms, which a busy machine's first run of a grammar can take. Every read
  // of the clock here is a second later than the last.
  it("tokenizes every line in full however long the grammar takes", async () => {
    let now = 0;
    vi.spyOn(Date, "now").mockImplementation(() => (now += 1000));
    const tokens = await highlight('let s = "hi";\nf(1);', "typescript");
    expect(
      tokens.lines?.map((line) => line.map((token) => [token.text, token.kind ?? null])),
    ).toEqual([
      [
        ["let s = ", null],
        ['"', "punctuation"],
        ["hi", "string"],
        ['"', "punctuation"],
        [";", "punctuation"],
      ],
      [
        ["f", "entity"],
        // A call's parentheses are `meta.brace.round`, which Slack's theme leaves uncoloured.
        ["(", null],
        ["1", "constant"],
        [")", null],
        [";", "punctuation"],
      ],
    ]);
  });

  // No capture shows a diff; these are the kinds Slack's theme gives its scopes, which the CSS
  // colours over Slack's indigo, tomato and cilantro backgrounds.
  it("marks a diff's range, deleted and inserted lines", async () => {
    const { name, lines } = await highlight("@@ -1 +1 @@\n-old\n+new", "diff");
    expect(name).toBe("Diff");
    expect(lines?.map((line) => line.map((token) => [token.text, token.kind ?? null]))).toEqual([
      [
        ["@@", "punctuation"],
        [" -1 +1 ", "diff-range"],
        ["@@", "punctuation"],
      ],
      [["-old", "deleted"]],
      [["+new", "inserted"]],
    ]);
  });
});
