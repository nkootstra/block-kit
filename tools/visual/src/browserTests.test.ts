import { describe, expect, it } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, normalize } from "node:path";
import { readPayloads } from "./lock";

// Bun's `expect(promise).rejects` and `.resolves` wait for the promise in a way its test timeout
// can't end. Under load a Playwright call they wait for can stall for good: a realInput.browser.ts
// test then held the Browser tests job until its 20-minute limit, twice in three runs (#552),
// where a plain `await` fails at the test's timeout. Await the promise and assert on the result,
// as capture.browser.ts does. Lint can't catch this: its matcher rules don't know `bun:test`.
describe("browser tests", () => {
  it("never wait on a promise through .rejects or .resolves", async () => {
    // The replays wait in replay.ts, which the browser tests next to it only call.
    const files = ["**/*.browser.ts", "snapshotReplay/replay.ts"]
      .flatMap((pattern) => [...new Bun.Glob(pattern).scanSync(import.meta.dir)])
      .toSorted();
    expect(files).toContain("snapshotReplay/replay.ts");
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

  // A merge that resolves a conflict in the file these tests were split from can bring it back, and
  // then they all run twice. Its tests belong in the file of their component.
  it("don't include interaction.browser.ts, which was split by component", async () => {
    const old = join(import.meta.dir, "interaction/interaction.browser.ts");
    expect(await Bun.file(old).exists()).toBe(false);
  });

  it("have each interaction test once", async () => {
    const names = await testsIn("interaction");
    expect(names.size).toBeGreaterThan(0);
    const twice = [...names].filter(([, files]) => files.length > 1);
    expect(twice.map(([name, files]) => `${name}: ${files.join(", ")}`)).toEqual([]);
  });

  // The replays are dealt out over the files in snapshotReplay/. A file that goes missing, or two
  // that take the same part, would leave fixtures out without any test failing.
  it("replay the snapshot of every fixture once", async () => {
    const files = await testsIn("snapshotReplay");
    const replayed = [...files].flatMap(([name, where]) => where.map(() => name.split(" > ")[1]!));
    const fixtures = [...(await readPayloads()).keys()];
    expect(fixtures.length).toBeGreaterThan(0);
    expect(replayed.toSorted()).toEqual(fixtures.toSorted());
  });
});

/** The full name of every browser test in a folder, with the files that hold it. Runs none of them. */
async function testsIn(folder: string): Promise<Map<string, string[]>> {
  const dir = join(import.meta.dir, folder);
  const files = [...new Bun.Glob("**/*.browser.ts").scanSync(dir)].toSorted();
  const out = await mkdtemp(join(tmpdir(), "browser-tests-"));
  try {
    const report = join(out, "junit.xml");
    // With a filter nothing matches, Bun loads the files and reports each test as skipped. The
    // browsers only start for a test that runs.
    const child = Bun.spawn(
      [
        process.execPath,
        "test",
        ...files.map((file) => `./${file}`),
        `--preload=${join(import.meta.dir, "withoutPlaywright.ts")}`,
        "--test-name-pattern=^$",
        "--reporter=junit",
        `--reporter-outfile=${report}`,
      ],
      {
        cwd: dir,
        env: { ...process.env, SBK_ENGINES: "chromium" },
        stdout: "pipe",
        stderr: "pipe",
      },
    );
    const [log] = await Promise.all([new Response(child.stderr).text(), child.exited]);
    if (!(await Bun.file(report).exists())) throw new Error(`bun test wrote no report:\n${log}`);
    const names = new Map<string, string[]>();
    const cases = (await Bun.file(report).text()).matchAll(
      /<testcase name="([^"]*)" classname="([^"]*)"[^>]* file="([^"]*)"/g,
    );
    for (const [, name, groups, file] of cases) {
      // The report lists the groups from the inside out.
      const full = [...groups!.split(" &gt; ").toReversed(), name!].map(unescapeXml).join(" > ");
      names.set(full, [...(names.get(full) ?? []), file!]);
    }
    // Bun goes on without a file it can't load, such as one that imports something the stand-in for
    // Playwright doesn't have.
    const listed = new Set([...names.values()].flat().map((file) => normalize(file)));
    const missing = files.filter((file) => !listed.has(file));
    if (missing.length > 0) throw new Error(`No tests found in ${missing.join(", ")}:\n${log}`);
    return names;
  } finally {
    await rm(out, { recursive: true, force: true });
  }
}

const unescapeXml = (text: string) =>
  text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
