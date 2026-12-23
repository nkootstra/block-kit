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

  // The scripts name files by pattern, so a new one runs without being listed. One in a folder no
  // pattern reaches would never run, and nothing else would say so.
  it.each([
    ["test:browser", "**/*.browser.ts"],
    ["test:interaction", "interaction/**/*.browser.ts"],
  ])("all run with %s", async (script, files) => {
    const root = join(import.meta.dir, "..");
    const { scripts } = await Bun.file(join(root, "package.json")).json();
    const patterns = scripts[script].split(" ").filter((arg: string) => arg.startsWith("./src/"));
    const run = patterns.flatMap((p: string) => [...new Bun.Glob(p.slice(2)).scanSync(root)]);
    const all = [...new Bun.Glob(`src/${files}`).scanSync(root)];
    expect(all.length).toBeGreaterThan(0);
    expect(run.toSorted()).toEqual(all.toSorted());
  });
});
