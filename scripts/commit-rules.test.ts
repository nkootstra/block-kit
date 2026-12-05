import { describe, expect, it } from "bun:test";
import { checkMessage } from "./commit-rules";

describe("checkMessage", () => {
  it("accepts type(scope): subject, with ! for a breaking change", () => {
    expect(checkMessage("fix(select): keep the chosen option after a re-render\n")).toEqual([]);
    expect(checkMessage("feat(provider)!: rename the onAction prop\n\nWhy.\n")).toEqual([]);
  });

  it.each([
    "fix: no scope",
    "Fix(select): capital type",
    "wip(select): unknown type",
    "fix(Select): x",
    "",
  ])("refuses %p", (subject) => {
    expect(checkMessage(`${subject}\n`)).toHaveLength(1);
  });

  it("leaves the subjects git writes alone", () => {
    expect(checkMessage("Merge branch 'main' into fix/select\n")).toEqual([]);
    expect(checkMessage("fixup! fix(select): keep the chosen option\n")).toEqual([]);
  });

  it("ignores comment lines and the diff under the scissors line", () => {
    const message =
      "# Please enter the commit message\nfix(select): x\n# ------------------------ >8 ------------------------\ndiff --git\n+Generated with [Claude Code]\n";
    expect(checkMessage(message)).toEqual([]);
  });

  it.each([
    "Co-authored-by: Claude <noreply@anthropic.com>",
    "Co-Authored-By: some-app[bot] <1+some-app[bot]@users.noreply.github.com>",
    "🤖 Generated with [Claude Code](https://claude.com/claude-code)",
    "Claude-Session: abc",
  ])("refuses AI attribution: %s", (line) => {
    expect(checkMessage(`fix(select): x\n\nBody.\n\n${line}\n`)).toHaveLength(1);
  });

  it("accepts dependabot, the one bot ai-attribution.yml allows", () => {
    const trailer =
      "Co-authored-by: dependabot[bot] <49699333+dependabot[bot]@users.noreply.github.com>";
    expect(checkMessage(`chore(deps): bump vite\n\n${trailer}\n`)).toEqual([]);
  });

  it("accepts a person as co-author", () => {
    expect(
      checkMessage("fix(select): x\n\nCo-authored-by: Ada Lovelace <ada@example.com>\n"),
    ).toEqual([]);
    expect(
      checkMessage("fix(select): x\n\nCo-authored-by: Ada <1+ada@users.noreply.github.com>\n"),
    ).toEqual([]);
  });
});
