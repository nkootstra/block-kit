import { describe, expect, it } from "bun:test";
import { resolve } from "node:path";

describe("compare.ts --references", () => {
  // The baselines record the committed references: checking them against other ones would pass a
  // regression or fail on a reference nobody committed. (--update-baseline is refused the same
  // way; it isn't run here, because a regression would rewrite the baselines.)
  it("refuses --check, before it starts a browser", async () => {
    const proc = Bun.spawn(
      ["bun", resolve(import.meta.dir, "compare.ts"), "--references=test-results/drift", "--check"],
      { stdout: "pipe", stderr: "pipe" },
    );
    const stderr = await new Response(proc.stderr).text();
    expect(await proc.exited).not.toBe(0);
    expect(stderr).toContain(
      "--references compares other references than the baselines record; drop --check/--update-baseline",
    );
  }, 30_000);
});
