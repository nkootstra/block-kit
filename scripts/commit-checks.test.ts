// Runs the steps of the three required checks on a pull request's commits, as GitHub does.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

interface Workflow {
  jobs: Record<string, { steps: { run?: string }[] }>;
}

let dir: string;
let base: string;
let head: string;

const env = () => ({
  PATH: `${dir}:${process.env.PATH}`,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
});
const git = (...args: string[]) => {
  const { exitCode, stdout, stderr } = Bun.spawnSync(["git", ...args], { cwd: dir, env: env() });
  if (exitCode !== 0) throw new Error(stderr.toString());
  return stdout.toString().trim();
};
const commit = (subject: string) => {
  const author = ["-c", "user.name=Ada Lovelace", "-c", "user.email=name@example.com"];
  git(...author, "commit", "--quiet", "--allow-empty", "-m", subject);
  return git("rev-parse", "HEAD");
};

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "commit-checks-"));
  // GitHub's answer for a signed commit.
  const answer = `#!/bin/bash\necho '{"verified":true,"reason":"valid"}'\n`;
  writeFileSync(join(dir, "gh"), answer, { mode: 0o755 });
  git("init", "--quiet");
  base = commit("chore(repo): start");
  head = commit("fix(select): keep the chosen option");
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe.each(["conventional-commits", "signed-commits", "ai-attribution"])("%s.yml", (name) => {
  const file = join(import.meta.dir, `../.github/workflows/${name}.yml`);
  const { jobs } = Bun.YAML.parse(readFileSync(file, "utf8")) as Workflow;
  const [step] = Object.values(jobs).flatMap(({ steps }) => steps.filter(({ run }) => run));

  const check = (from: string) => {
    const { exitCode, stdout } = Bun.spawnSync(["bash", "-e", "-c", step!.run!], {
      cwd: dir,
      env: { ...env(), BASE_SHA: from, HEAD_SHA: head, REPO: "owner/repo", PR_NUMBER: "1" },
    });
    return { exitCode, out: stdout.toString() };
  };

  it("passes a good commit, and names it", () => {
    const { exitCode, out } = check(base);
    expect(out).toContain(`ok: ${head}`);
    expect(exitCode).toBe(0);
  });

  it("fails when git can't list the commits", () => {
    expect(check("0".repeat(40)).exitCode).not.toBe(0);
  });
});
