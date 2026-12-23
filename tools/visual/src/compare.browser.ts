// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// The whole of compare.ts, against references and a playground of its own.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Result } from "./baseline";
import { writeReference } from "./referenceFile";

const BOX = `<div style="width: 100px; height: 40px; background: #36c"></div>`;
const REFERENCE = `<!doctype html><body><div id="sbk-reference">${BOX}</div>
<script type="application/json" id="sbk-reference-meta">{"width":100,"height":40}</script></body>`;

/** What each fixture's page does besides drawing the reference's box, by the fixture's name. */
const SCRIPTS: Record<string, string> = {
  "demo/hangs": "for (;;);",
  // Its screenshot is fine, but nothing else can be drawn in that page.
  "demo/hangs-later": `addEventListener("pagehide", () => { for (;;); });`,
};

let work: string;
let playground: ReturnType<typeof Bun.serve>;
/** The compare.ts running now, for the page of `demo/crashes`. */
let running: number;
beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), "compare-"));
  playground = Bun.serve({
    port: 0,
    fetch(req) {
      const name = new URL(req.url).searchParams.get("render") ?? "";
      if (name === "demo/crashes") killPages(running);
      const script = SCRIPTS[name] ?? "";
      return new Response(
        `<!doctype html><body><div id="sbk-render">${BOX}</div><script>${script}</script></body>`,
        { headers: { "content-type": "text/html" } },
      );
    },
  });
});
afterAll(async () => {
  playground.stop(true);
  await rm(work, { recursive: true, force: true });
});

/** Kills the processes that draw the pages of the browser `pid` started, as running out of memory does. */
function killPages(pid: number): void {
  const processes = Bun.spawnSync(["ps", "-axo", "pid=,ppid=,command="])
    .stdout.toString()
    .split("\n")
    .map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line))
    .filter((match) => match !== null)
    .map(([, id, parent, command]) => ({ id: Number(id), parent: Number(parent), command }));
  const kill = (parent: number) => {
    for (const child of processes.filter((p) => p.parent === parent)) {
      if (child.command!.includes("--type=renderer")) process.kill(child.id, "SIGKILL");
      kill(child.id);
    }
  };
  kill(pid);
}

/** Runs compare.ts on references named `names`, and reads what it wrote. */
async function compare(names: string[], workers: number) {
  const dir = await mkdtemp(join(work, "run-"));
  for (const name of names) await writeReference(join(dir, "references"), name, REFERENCE);
  const child = Bun.spawn(
    [
      "bun",
      resolve(import.meta.dir, "compare.ts"),
      `--references=${join(dir, "references")}`,
      `--out=${join(dir, "out")}`,
      `--base=http://localhost:${playground.port}`,
      `--workers=${workers}`,
      "--timeout=10",
    ],
    { stdout: "pipe", stderr: "pipe" },
  );
  running = child.pid;
  const [exitCode, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
  const results = (await Bun.file(join(dir, "out/report.json")).json()) as Result[];
  return { exitCode, stderr, rows: results.map((r) => [r.name, r.error ?? r.mismatch]) };
}

describe("compare.ts --workers", () => {
  it("reports every reference in the same order, whatever the number of workers", async () => {
    const names = ["a", "b", "c", "d", "e", "f"].map((name) => `demo/${name}`);
    const [one, four] = [await compare(names, 1), await compare(names, 4)];
    expect(one).toEqual({ exitCode: 0, stderr: "", rows: names.map((name) => [name, 0]) });
    expect(four).toEqual(one);
  }, 60_000);

  it("fails a reference whose page hangs, during or after its screenshot, and draws the rest", async () => {
    const { exitCode, stderr, rows } = await compare(
      ["demo/a", "demo/b", "demo/hangs", "demo/hangs-later", "demo/x", "demo/y"],
      2,
    );
    const error = "the browser crashed or hung: Not finished after 10 seconds";
    expect(rows).toEqual([
      ["demo/a", 0],
      ["demo/b", 0],
      ["demo/hangs", error],
      ["demo/hangs-later", error],
      ["demo/x", 0],
      ["demo/y", 0],
    ]);
    expect(exitCode).toBe(1);
    expect(stderr).toContain(`demo/hangs: ${error}`);
  }, 60_000);

  it("fails a reference whose page crashes, and draws the rest", async () => {
    const { exitCode, stderr, rows } = await compare(["demo/a", "demo/crashes", "demo/x"], 1);
    const error = "the browser crashed or hung: goto: Page crashed";
    expect(rows).toEqual([
      ["demo/a", 0],
      ["demo/crashes", error],
      ["demo/x", 0],
    ]);
    expect(exitCode).toBe(1);
    expect(stderr).toContain(`demo/crashes: ${error}`);
  }, 60_000);
});
