import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// CI runs `turbo run build type-check test --affected` on a pull request. These tests make a
// change in a throwaway worktree of this commit and read which tasks Turbo selects for it.

const root = join(import.meta.dir, "..");
const turbo = join(root, "node_modules/.bin/turbo");
let tree = "";
let base = "";

function run(cmd: string[], cwd: string, env: Record<string, string> = {}): string {
  const done = Bun.spawnSync(cmd, { cwd, env: { ...process.env, ...env } });
  const out = done.stdout.toString();
  if (done.exitCode !== 0)
    throw new Error(`${cmd.join(" ")} exited ${done.exitCode}: ${done.stderr.toString()}${out}`);
  return out.trim();
}

const git = (...args: string[]) => run(["git", ...args], tree);

/** The tasks `--affected` selects for the change `edit` makes to the worktree, uncommitted. */
function affectedBy(edit: (path: (file: string) => string) => void): string[] {
  edit((file) => join(tree, file));
  try {
    const dry = run(
      [turbo, "run", "build", "type-check", "test", "--affected", "--dry=json"],
      tree,
      { TURBO_SCM_BASE: base },
    );
    return (JSON.parse(dry) as { tasks: { taskId: string }[] }).tasks.map((t) => t.taskId);
  } finally {
    git("checkout", "--", ".");
    git("clean", "-fdq");
  }
}

/** A tracked file under `dir` whose name ends with `suffix`. */
function tracked(dir: string, suffix: string): string {
  const file = run(["git", "ls-files", dir], root)
    .split("\n")
    .find((f) => f.endsWith(suffix));
  if (!file) throw new Error(`no tracked file under ${dir} ends with ${suffix}`);
  return file;
}

beforeAll(() => {
  tree = mkdtempSync(join(tmpdir(), "turbo-affected-"));
  rmSync(tree, { recursive: true });
  run(["git", "worktree", "add", "--detach", tree, "HEAD"], root);
  // The base carries this checkout's Turbo config, committed or not, so only the change differs.
  for (const file of run(["git", "ls-files", "--", "turbo.json", "**/turbo.json"], root).split(
    "\n",
  ))
    copyFileSync(join(root, file), join(tree, file));
  git("add", "-A");
  run(
    [
      "git",
      "-c",
      "user.name=turbo-affected",
      "-c",
      "user.email=turbo-affected@example.com",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "--allow-empty",
      "--no-verify",
      "-qm",
      "base",
    ],
    tree,
  );
  base = git("rev-parse", "HEAD");
});

afterAll(() => {
  if (tree) run(["git", "worktree", "remove", "--force", tree], root);
});

describe("turbo --affected", () => {
  it("runs the tools/visual tests for a pull request that only recaptures a reference", () => {
    const reference = tracked("fixtures", ".reference.html.br");
    const tasks = affectedBy((path) => appendFileSync(path(reference), "x"));
    expect(tasks).toContain("@block-kit/visual#test");
  }, 30_000);

  it("runs the tools/visual tests for a pull request that only changes a lock file", () => {
    const lock = tracked("fixtures", ".lock.json");
    const tasks = affectedBy((path) => appendFileSync(path(lock), "\n"));
    expect(tasks).toContain("@block-kit/visual#test");
  }, 30_000);

  // cli.test.ts runs the workflow's steps.
  it("runs the tools/visual tests for a pull request that only changes visual.yml", () => {
    const tasks = affectedBy((path) => appendFileSync(path(".github/workflows/visual.yml"), "\n"));
    expect(tasks).toContain("@block-kit/visual#test");
  }, 30_000);

  // samples.test.ts reads RenderOnly.tsx, and playground.test.ts builds the playground.
  it("runs the tools/visual tests for a pull request that only changes the playground", () => {
    const file = "apps/playground/src/RenderOnly.tsx";
    const tasks = affectedBy((path) => appendFileSync(path(file), "\n"));
    expect(tasks).toContain("@block-kit/visual#test");
  }, 30_000);

  it("leaves the package's tests out for a reference change, which they don't read", () => {
    const reference = tracked("fixtures", ".reference.html.br");
    const tasks = affectedBy((path) => appendFileSync(path(reference), "x"));
    expect(tasks).not.toContain("@nkootstra/block-kit#test");
  }, 30_000);

  /** The files that decide whether the tools/visual tests come from the cache. */
  const inputs = () => {
    const dry = run([turbo, "run", "test", "--filter=@block-kit/visual", "--dry=json"], tree);
    const task = (
      JSON.parse(dry) as { tasks: { taskId: string; inputs: Record<string, string> }[] }
    ).tasks.find((t) => t.taskId === "@block-kit/visual#test");
    if (!task) throw new Error("turbo planned no @block-kit/visual#test");
    return Object.keys(task.inputs);
  };

  it("keeps tools/visual's own files among its test inputs, so an edit to them misses the cache", () => {
    expect(inputs()).toContain("src/drift.ts");
  }, 30_000);

  it("leaves a build of the playground out of those inputs, so it doesn't miss the cache", () => {
    const written = ["dist/index.html", ".turbo/turbo-build.log"];
    const folders = ["dist", ".turbo"].map((name) => join(tree, "apps/playground", name));
    try {
      for (const folder of folders) mkdirSync(folder);
      for (const file of written) writeFileSync(join(tree, "apps/playground", file), "");
      const playground = inputs().filter((file) => file.includes("apps/playground/"));
      expect(playground).toContain("../../apps/playground/src/RenderOnly.tsx");
      for (const file of written) expect(playground).not.toContain(`../../apps/playground/${file}`);
    } finally {
      for (const folder of folders) rmSync(folder, { recursive: true, force: true });
    }
  }, 30_000);

  it("leaves the tools/visual tests out for a change to the repository docs", () => {
    const doc = tracked("docs", ".md");
    const tasks = affectedBy((path) => appendFileSync(path(doc), "\n"));
    expect(tasks).not.toContain("@block-kit/visual#test");
  }, 30_000);
});
