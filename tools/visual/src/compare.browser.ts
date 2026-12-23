// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// The whole of compare.ts, against references and a playground of its own.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { PNG } from "pngjs";
import type { Result } from "./baseline";
import { writeReference } from "./referenceFile";

const BOX = `<div style="width: 100px; height: 40px; background: #36c"></div>`;
const reference = (
  content: string,
) => `<!doctype html><body><div id="sbk-reference">${content}</div>
<script type="application/json" id="sbk-reference-meta">{"width":100,"height":40}</script></body>`;

/** What each fixture's page does besides drawing the reference's box, by the fixture's name. */
const SCRIPTS: Record<string, string> = {
  "demo/hangs": "for (;;);",
  // Its screenshot is fine, but nothing else can be drawn in that page.
  "demo/hangs-later": `addEventListener("pagehide", () => { for (;;); });`,
};

/** What a side of a fixture draws instead of the box, by the fixture's name. */
type Side = (images: string) => string;
const img = (images: string, name: string) =>
  `<div style="width: 100px; height: 40px"><img src="${images}/${name}" width="40" height="40" alt=""></div>`;
const good: Side = (images) => img(images, "good.png");
const SIDES: Record<string, { slack?: Side; ours?: Side }> = {
  "image/good": { slack: good, ours: good },
  "image/second-try": {
    slack: (images) => img(images, "second-try.png"),
    ours: (images) => img(images, "second-try.png"),
  },
  "image/differs": { slack: good, ours: (images) => img(images, "other.png") },
  "image/slack-failed": { slack: (images) => img(images, "failed.png"), ours: good },
  "image/slack-stalled": { slack: (images) => img(images, "stalled.png"), ours: good },
  "image/ours-failed": { slack: good, ours: (images) => img(images, "failed.png") },
  "image/ours-stalled": { slack: good, ours: (images) => img(images, "stalled.png") },
  // Missing on both sides alike, so no pixel differs.
  "image/both-failed": {
    slack: (images) => img(images, "failed.png"),
    ours: (images) => img(images, "failed.png"),
  },
  "image/background-failed": {
    slack: (images) =>
      `<div style="width: 100px; height: 40px; background: url(${images}/failed.png)"></div>`,
    ours: () => `<div style="width: 100px; height: 40px"></div>`,
  },
  // Added after the page loaded, and served by the playground, which compare.ts doesn't ask again.
  "image/ours-never-answers": {
    slack: good,
    ours: () => `<div id="late" style="width: 100px; height: 40px"></div><script>
      addEventListener("load", () => { late.innerHTML = '<img src="/never.png" width="40" height="40">'; });
    </script>`,
  },
};

const png = (red: number) => {
  const image = new PNG({ width: 40, height: 40 });
  for (let i = 0; i < image.data.length; i += 4) image.data.set([red, 0, 0, 255], i);
  return new Response(new Uint8Array(PNG.sync.write(image)), {
    headers: { "content-type": "image/png" },
  });
};
const never = () => new Promise<Response>(() => {});

let work: string;
/** Another site's images, as Slack's CDN is to the playground. */
let cdn: ReturnType<typeof Bun.serve>;
const images = () => `http://localhost:${cdn.port}`;
/** How often each image was asked for since the last run started. */
let asked: Record<string, number> = {};
let playground: ReturnType<typeof Bun.serve>;
/** The compare.ts running now, for the page of `demo/crashes`. */
let running: number;
beforeAll(async () => {
  work = await mkdtemp(join(tmpdir(), "compare-"));
  cdn = Bun.serve({
    port: 0,
    fetch(req) {
      const path = new URL(req.url).pathname;
      asked[path] = (asked[path] ?? 0) + 1;
      if (path === "/good.png") return png(200);
      if (path === "/other.png") return png(20);
      if (path === "/second-try.png" && asked[path] > 1) return png(200);
      if (path === "/stalled.png") return never();
      return new Response("busy", { status: 503 });
    },
  });
  playground = Bun.serve({
    port: 0,
    fetch(req) {
      if (new URL(req.url).pathname === "/never.png") return never();
      const name = new URL(req.url).searchParams.get("render") ?? "";
      if (name === "demo/crashes") killPages(running);
      const script = SCRIPTS[name] ?? "";
      return new Response(
        `<!doctype html><body><div id="sbk-render">${SIDES[name]?.ours?.(images()) ?? BOX}</div><script>${script}</script></body>`,
        { headers: { "content-type": "text/html" } },
      );
    },
  });
});
afterAll(async () => {
  playground.stop(true);
  cdn.stop(true);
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
  asked = {};
  for (const name of names) {
    const content = SIDES[name]?.slack?.(images()) ?? BOX;
    await writeReference(join(dir, "references"), name, reference(content));
  }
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

describe("compare.ts and images", () => {
  it("fails a reference with an image that doesn't load, and names the image and the side", async () => {
    const names = [
      "image/background-failed",
      "image/both-failed",
      "image/good",
      "image/ours-failed",
      "image/ours-never-answers",
      "image/ours-stalled",
      "image/slack-failed",
      "image/slack-stalled",
    ];
    const { exitCode, stderr, rows } = await compare(names, 4);
    const slack = `waiting for the images on Slack's side: ${images()}`;
    const ours = `waiting for the images on our side: ${images()}`;
    expect(rows).toEqual([
      ["image/background-failed", `${slack}/failed.png didn't load`],
      ["image/both-failed", `${slack}/failed.png didn't load`],
      ["image/good", 0],
      ["image/ours-failed", `${ours}/failed.png didn't load`],
      [
        "image/ours-never-answers",
        `waiting for the images on our side: http://localhost:${playground.port}/never.png didn't answer in 3 seconds`,
      ],
      ["image/ours-stalled", `${ours}/stalled.png didn't load`],
      ["image/slack-failed", `${slack}/failed.png didn't load`],
      ["image/slack-stalled", `${slack}/stalled.png didn't load`],
    ]);
    expect(exitCode).toBe(1);
    expect(stderr).toContain(`image/slack-failed: ${slack}/failed.png didn't load`);
    // Fetched once for the whole run, however many references show them.
    expect(asked).toEqual({ "/good.png": 1, "/failed.png": 3, "/stalled.png": 3 });
  }, 60_000);

  it("compares as usual when an image loads on the second try, and logs the try", async () => {
    const { exitCode, stderr, rows } = await compare(["image/second-try"], 1);
    expect(rows).toEqual([["image/second-try", 0]]);
    expect(exitCode).toBe(0);
    expect(stderr).toContain(`${images()}/second-try.png: HTTP 503, trying again (2 of 3)`);
  }, 60_000);

  it("still reports an image that differs", async () => {
    const { rows } = await compare(["image/differs", "image/good"], 1);
    expect(rows).toEqual([
      ["image/differs", 40 * 40],
      ["image/good", 0],
    ]);
  }, 60_000);
});
