import { describe, expect, it } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

// Bun's `expect(promise).rejects` and `.resolves` wait for the promise in a way its test timeout
// can't end. Under load a Playwright call they wait for can stall for good: a realInput.browser.ts
// test then held the Browser tests job until its 20-minute limit, twice in three runs (#552),
// where a plain `await` fails at the test's timeout. Await the promise and assert on the result,
// as capture.browser.ts does. Lint can't catch this: its matcher rules don't know `bun:test`.
describe("browser tests", () => {
  it("never wait on a promise through .rejects or .resolves", async () => {
    const files = [...new Bun.Glob("**/*.browser.ts").scanSync(import.meta.dir)].sort();
    const found: string[] = [];
    for (const file of files) {
      const lines = (await readFile(join(import.meta.dir, file), "utf8")).split("\n");
      lines.forEach((line, i) => {
        const code = line.trim();
        if (code.startsWith("//") || code.startsWith("*")) return;
        if (/\.(rejects|resolves)\b/.test(code)) found.push(`${file}:${i + 1}`);
      });
    }
    expect(found).toEqual([]);
  });
});
