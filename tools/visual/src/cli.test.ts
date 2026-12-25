// Runs changes.ts, fixtureChanges.ts and merge-baseline.ts as CI does, on files in a temporary directory, and checks the
// names visual.yml looks a recording up by, which jobs a label starts and
// when the required check passes.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Compared, Result } from "./baseline";
import { sample } from "./sample";

const result = (name: string, percent: number): Result => ({
  name,
  reference: { width: 1, height: 1 },
  actual: { width: 1, height: 1 },
  mismatch: 0,
  ratio: percent / 100,
  text: { matched: 0, differences: [], motion: [], missing: [], extra: [], findings: [] },
});

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "visual-cli-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const run = (script: string, args: string[]) => {
  const proc = Bun.spawnSync(["bun", join(import.meta.dir, script), ...args], { cwd: dir });
  return { code: proc.exitCode, out: proc.stdout.toString(), err: proc.stderr.toString() };
};
const write = (name: string, value: unknown) => {
  writeFileSync(join(dir, name), JSON.stringify(value));
  return join(dir, name);
};

describe("changes.ts", () => {
  it("compares the reports against the baseline it's given, with its tolerance", () => {
    const report = write("report.json", [
      result("a", 1.3),
      result("b", 0.5),
      { name: "c", reference: { width: 0, height: 0 }, error: "x" },
    ]);
    const baseline = write("baseline.json", { a: 1, b: 1 });
    const loose = run("changes.ts", [
      "--title=T",
      `--baseline=${baseline}`,
      "--tolerance=0.5",
      report,
    ]);
    expect(loose.code).toBe(0);
    expect(loose.out).toContain("0 worse, 0 better of 2 fixtures");
    expect(loose.out).toContain("Failed to render: `c`");
    const tight = run("changes.ts", ["--title=T", `--baseline=${baseline}`, report]);
    expect(tight.out).toContain("1 worse, 1 better of 2 fixtures");
  });

  it("fails without reports, so CI's step can't pass with an empty summary", () => {
    expect(run("changes.ts", ["--title=T"]).code).not.toBe(0);
  });
});

/** A result in which Slack draws a line that ours leaves out. */
const withLine = (name: string): Result => ({
  ...(result(name, 0) as Compared),
  colors: [{ slack: "#eaeaea", ours: "#ffffff", length: 111, direction: "down", x: 11, y: 52 }],
});

describe("fixtureChanges.ts", () => {
  it("lists the new pairs of the platform it's given, against the baselines it's given", () => {
    mkdirSync(join(dir, "base/a"), { recursive: true });
    write("base/a/known.linux.baseline.json", { "": { colors: ["#eaeaea>#ffffff"] } });
    write("base/a/plan.linux.baseline.json", { "@dark": { colors: [] } });
    write("base/a/plan.darwin.baseline.json", { "@dark": { colors: ["#eaeaea>#ffffff"] } });
    const report = write("report.json", [withLine("a/known"), withLine("a/plan@dark")]);
    const { code, out } = run("fixtureChanges.ts", [
      "--title=T",
      "--platform=linux",
      `--fixtures=${join(dir, "base")}`,
      report,
    ]);
    expect(code).toBe(0);
    expect(out).toContain("| `a/plan@dark` | `#eaeaea>#ffffff` | 111px down from 11,52 |");
    expect(out).not.toContain("a/known");
  });
});

describe("merge-baseline.ts", () => {
  const names = Array.from({ length: 40 }, (_, i) => `catalog/block-${i}`);
  beforeEach(() => {
    for (const name of names) {
      mkdirSync(join(dir, "fixtures/catalog"), { recursive: true });
      writeFileSync(join(dir, `fixtures/${name}.reference.html.br`), "");
    }
  });
  const merge = (args: string[], reports: Result[][]) =>
    run("merge-baseline.ts", [
      "--update-baseline",
      "--platform=linux",
      `--fixtures=${join(dir, "fixtures")}`,
      ...args,
      ...reports.map((r, i) => write(`report-${i}.json`, r)),
    ]);

  it("records the hinted sample's baseline from slices that cover the sample", () => {
    const sampled = sample(names, "1/4");
    const half = Math.ceil(sampled.length / 2);
    const out = merge(
      ["--hinting", "--sample=1/4"],
      [
        sampled.slice(0, half).map((n) => result(n, 1)),
        sampled.slice(half).map((n) => result(n, 2)),
      ],
    );
    expect(out.code).toBe(0);
    const written = JSON.parse(
      readFileSync(join(dir, "fixtures/visual-baseline.linux-hinted.json"), "utf8"),
    );
    expect(Object.keys(written).toSorted()).toEqual(sampled.toSorted());
  });

  it("records each fixture's own baseline, but not from the hinted comparison", () => {
    const all = names.map((n) => (n === names[0] ? withLine(n) : result(n, 1)));
    const file = join(dir, `fixtures/${names[0]}.linux.baseline.json`);
    expect(merge(["--hinting"], [all]).code).toBe(0);
    expect(existsSync(file)).toBe(false);
    expect(merge([], [all]).code).toBe(0);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({
      "": { colors: ["#eaeaea>#ffffff"] },
    });
  });

  it("records a pair that landed on main unseen, and says so in the summary", () => {
    const [known = "", landed = ""] = names;
    const file = (name: string) => join(dir, `fixtures/${name}.linux.baseline.json`);
    writeFileSync(file(known), JSON.stringify({ "": { colors: ["#eaeaea>#ffffff"] } }));
    writeFileSync(file(landed), JSON.stringify({ "": { colors: [] } }));
    const all = names.map((n) => (n === known || n === landed ? withLine(n) : result(n, 1)));
    const summary = join(dir, "summary.md");
    const reports = [write("report.json", all)];
    const args = ["--platform=linux", `--fixtures=${join(dir, "fixtures")}`];
    const { code } = run("merge-baseline.ts", [
      "--update-baseline=lower",
      ...args,
      `--summary=${summary}`,
      ...reports,
    ]);
    expect(code).toBe(0);
    expect(JSON.parse(readFileSync(file(landed), "utf8"))).toEqual({
      "": { colors: ["#eaeaea>#ffffff"] },
    });
    const text = readFileSync(summary, "utf8");
    expect(text).toContain("These are on main now, so they are recorded");
    expect(text).toContain(`| \`${landed}\` | \`#eaeaea>#ffffff\` | 111px down from 11,52 |`);
    expect(text).not.toContain(`\`${known}\``);
    // The pull requests after it no longer fail on the pair.
    const after = run("fixtureChanges.ts", ["--title=T", ...args, ...reports]);
    expect(after.out).toBe("");
  });

  it("refuses reports that miss part of the sample, writing nothing", () => {
    const sampled = sample(names, "1/4");
    const out = merge(["--hinting", "--sample=1/4"], [sampled.slice(1).map((n) => result(n, 1))]);
    expect(out.code).not.toBe(0);
    expect(() => readFileSync(join(dir, "fixtures/visual-baseline.linux-hinted.json"))).toThrow();
  });

  describe("on a main that moved while the slices ran", () => {
    const git = (...args: string[]) => {
      const proc = Bun.spawnSync(["git", "-C", dir, ...args]);
      if (proc.exitCode !== 0) throw new Error(proc.stderr.toString());
      return proc.stdout.toString().trim();
    };
    const commit = () => {
      git("add", "fixtures");
      git("commit", "--quiet", "--no-verify", "-m", "main");
      return git("rev-parse", "HEAD");
    };
    const reference = (name: string, html = "") =>
      writeFileSync(join(dir, `fixtures/${name}.reference.html.br`), html);
    const baseline = () => join(dir, "fixtures/visual-baseline.linux.json");
    const all = () => [names.map((n) => result(n, 1))];
    let compared: string;
    beforeEach(() => {
      git("init", "--quiet");
      git("config", "user.name", "Ada Lovelace");
      git("config", "user.email", "name@example.com");
      git("config", "commit.gpgsign", "false");
      compared = commit();
    });

    it("records when the references are still the ones that were compared", () => {
      writeFileSync(join(dir, "fixtures/other.json"), "{}");
      commit();
      expect(merge([`--compared=${compared}`], all()).code).toBe(0);
      expect(Object.keys(JSON.parse(readFileSync(baseline(), "utf8")))).toHaveLength(names.length);
    });

    for (const [what, move] of [
      ["added", () => reference("catalog/new")],
      ["recaptured", () => reference(names[0]!, "again")],
      ["removed", () => rmSync(join(dir, `fixtures/${names[0]}.reference.html.br`))],
    ] as const) {
      it(`leaves it to the newer run when a reference was ${what}`, () => {
        move();
        commit();
        const out = merge([`--compared=${compared}`], all());
        expect(out.code).toBe(3);
        expect(out.out).toContain("1 reference");
        expect(() => readFileSync(baseline())).toThrow();
      });
    }

    it("still fails when the reports miss a reference of the commit they compared", () => {
      reference("catalog/new");
      commit();
      const out = merge([`--compared=${compared}`], [all()[0]!.slice(1)]);
      expect(out.code).toBe(1);
      expect(out.err).toContain(`no result for 1: ${names[0]}`);
    });
  });
});

describe("visual.yml", () => {
  interface Workflow {
    jobs: Record<
      string,
      {
        name: string;
        if?: string;
        needs?: string | string[];
        strategy?: { matrix: Record<string, string[]> };
        steps: {
          id?: string;
          name?: string;
          run?: string;
          env?: Record<string, string>;
          with?: Record<string, string | number | boolean>;
        }[];
      }
    >;
  }
  const file = join(import.meta.dir, "../../../.github/workflows/visual.yml");
  const { jobs } = Bun.YAML.parse(readFileSync(file, "utf8")) as Workflow;

  describe("the required check `compare`", () => {
    /** Whether its step passes after these results of the jobs it needs. */
    const passes = (changes: string, visual: string, slices: string) => {
      const { needs, steps } = jobs.compare!;
      const results: Record<string, string> = {
        "needs.changes.result": changes,
        "needs.changes.outputs.visual": visual,
        "needs.compare-shard.result": slices,
      };
      // As on GitHub, the result of a job that isn't in `needs` is empty.
      const value = (expression: string) =>
        [needs].flat().includes(expression.split(".")[1]) ? results[expression]! : "";
      const env = Object.entries(steps[0]!.env!).map(([name, text]) => [
        name,
        text.replace(/\$\{\{ (.+?) \}\}/g, (_, expression: string) => value(expression)),
      ]);
      const { exitCode } = Bun.spawnSync(["bash", "-e", "-c", steps[0]!.run!], {
        env: { PATH: process.env.PATH, ...Object.fromEntries(env) },
      });
      return exitCode === 0;
    };

    it.each([
      ["every slice passed", "success", "true", "success", true],
      ["there is nothing to compare", "success", "false", "skipped", true],
      ["a slice failed", "success", "true", "failure", false],
      ["a slice was cancelled", "success", "true", "cancelled", false],
      [
        "the slices never ran, though there is something to compare",
        "success",
        "true",
        "skipped",
        false,
      ],
      ["the decision failed", "failure", "", "skipped", false],
      ["the decision failed after it was written", "failure", "false", "skipped", false],
      ["the decision was cancelled", "cancelled", "", "skipped", false],
    ])("when %s", (_, changes, visual, slices, expected) => {
      expect(passes(changes, visual, slices)).toBe(expected);
    });

    it("runs also when a job it needs failed, as GitHub counts a skipped check as passed", () => {
      expect(jobs.compare!.if).toBe("${{ !cancelled() }}");
    });

    it("decides nothing when the changed files can't be read", () => {
      const step = jobs.changes!.steps.find(({ id }) => id === "diff")!.run!;
      writeFileSync(join(dir, "git"), "#!/bin/bash\nexit 128\n", { mode: 0o755 });
      writeFileSync(join(dir, "output"), "");
      const { exitCode } = Bun.spawnSync(["bash", "-e", "-c", step], {
        cwd: dir,
        env: {
          PATH: `${dir}:${process.env.PATH}`,
          GITHUB_EVENT_NAME: "pull_request",
          GITHUB_OUTPUT: join(dir, "output"),
          BASE_SHA: "a",
          HEAD_SHA: "b",
        },
      });
      expect(exitCode).toBe(128);
      expect(readFileSync(join(dir, "output"), "utf8")).toBe("");
    });
  });

  it("compares a pull request with the baseline of the main it was merged into, not a newer one", () => {
    const origin = join(dir, "origin");
    const work = join(dir, "work");
    const git = (...args: string[]) => {
      const proc = Bun.spawnSync(["git", "-C", origin, ...args]);
      if (proc.exitCode !== 0) throw new Error(proc.stderr.toString());
    };
    /** Commits what the baselines say, and with it a file the comparison doesn't need. */
    const commit = (says: string) => {
      for (const file of ["visual-baseline.linux", "text-baseline.linux", "a/plan.linux.baseline"])
        writeFileSync(join(origin, `fixtures/${file}.json`), says);
      writeFileSync(join(origin, "fixtures/a/plan.json"), says);
      git("add", "fixtures");
      git("commit", "--quiet", "--no-verify", "-m", says);
    };
    mkdirSync(join(origin, "fixtures/a"), { recursive: true });
    git("init", "--quiet", "--initial-branch=main");
    git("config", "user.name", "Ada Lovelace");
    git("config", "user.email", "name@example.com");
    git("config", "commit.gpgsign", "false");
    commit("before");
    git("switch", "--quiet", "--create", "change");
    git("commit", "--quiet", "--no-verify", "--allow-empty", "-m", "the pull request");
    git("switch", "--quiet", "main");
    commit("when the run was created");
    git("switch", "--quiet", "--create", "merge");
    git("merge", "--quiet", "--no-ff", "--no-verify", "-m", "Merge change into main", "change");
    git("switch", "--quiet", "main");
    commit("after a repair that landed since");

    const { steps } = jobs["compare-shard"]!;
    const depth = steps[0]!.with!["fetch-depth"];
    const clone = ["git", "clone", "--quiet", `--depth=${depth}`, "--branch=merge"];
    expect(Bun.spawnSync([...clone, `file://${origin}`, work]).exitCode).toBe(0);
    const step = steps.find(({ id }) => id === "base")!.run!;
    const { exitCode } = Bun.spawnSync(["sh", "-e", "-c", step], {
      cwd: work,
      env: { PATH: process.env.PATH, HOME: dir, GITHUB_WORKSPACE: work },
    });
    expect(exitCode).toBe(0);
    const base = join(work, "base/fixtures");
    for (const file of ["visual-baseline.linux", "text-baseline.linux", "a/plan.linux.baseline"])
      expect(readFileSync(join(base, `${file}.json`), "utf8")).toBe("when the run was created");
    expect(existsSync(join(base, "a/plan.json"))).toBe(false);
    // About twenty git commands, which are slow on a busy machine.
  }, 30_000);

  describe("a label's run", () => {
    /** The names of a job's checks, one for each value of its matrix. */
    const checksOf = (job: string) => {
      const { name, strategy } = jobs[job]!;
      const [values] = Object.values(strategy?.matrix ?? {});
      return values?.map((value) => name.replace(/\$\{\{.*?\}\}/, value)) ?? [name];
    };
    type Check = { name: string; conclusion: string | null; app: { slug: string } };
    const check = (name: string, conclusion: string | null = "success", slug = "github-actions") =>
      ({ name, conclusion, app: { slug } }) as Check;
    const passed = ["browser-tests", "compare-hinted", "behavior", "render-diff"]
      .flatMap(checksOf)
      .map((name) => check(name));

    /** The jobs the step `passed` starts for a commit with these checks, with `gh` faked. */
    const started = (checks: Check[]) => {
      writeFileSync(join(dir, "checks.json"), JSON.stringify({ check_runs: checks }));
      writeFileSync(join(dir, "output"), "");
      writeFileSync(join(dir, "gh"), '#!/bin/bash\njq -r "${@: -1}" checks.json\n', {
        mode: 0o755,
      });
      const step = jobs.changes!.steps.find(({ id }) => id === "passed")!.run!;
      const { exitCode } = Bun.spawnSync(["bash", "-e", "-c", step], {
        cwd: dir,
        env: {
          PATH: `${dir}:${process.env.PATH}`,
          GITHUB_REPOSITORY: "owner/repo",
          GITHUB_OUTPUT: join(dir, "output"),
          HEAD_SHA: "abc",
        },
      });
      expect(exitCode).toBe(0);
      const lines = readFileSync(join(dir, "output"), "utf8").trim().split("\n");
      expect(lines).toHaveLength(4);
      return lines.filter((line) => line.endsWith("=true")).map((line) => line.split("=")[0]);
    };
    const ALL = ["browser", "hinted", "behavior", "render"];

    it("starts every job when it cancelled the run of a pull request opened with a label", () => {
      const names = ["browser-tests", "compare-hinted", "behavior", "render-diff"];
      expect(started(names.map((job) => check(jobs[job]!.name, "cancelled")))).toEqual(ALL);
    });

    it("starts none that passed, also after another label skipped them", () => {
      const skipped = ["Recorded behavior", "Render changed fixtures"];
      expect(started(passed)).toEqual([]);
      expect(started([...passed, ...skipped.map((name) => check(name, "skipped"))])).toEqual([]);
    });

    it.each(["failure", "timed_out", "cancelled", null])(
      "starts a job again that has the result %p in one of its checks",
      (conclusion) => {
        for (const [job, output] of [
          ["browser-tests", "browser"],
          ["compare-hinted", "hinted"],
          ["behavior", "behavior"],
          ["render-diff", "render"],
        ] as const) {
          const last = checksOf(job).at(-1)!;
          const checks = passed.map((c) => (c.name === last ? check(last, conclusion) : c));
          expect(started(checks)).toEqual([output]);
        }
      },
    );

    it("counts no check of another app", () => {
      expect(started(passed.map(({ name }) => check(name, "success", "other")))).toEqual(ALL);
    });
  });

  it("commits the fixtures' baselines that were added, changed and deleted, and nothing else", () => {
    const git = (...args: string[]) => {
      const proc = Bun.spawnSync(["git", "-C", dir, ...args]);
      if (proc.exitCode !== 0) throw new Error(proc.stderr.toString());
      return proc.stdout.toString().trim();
    };
    mkdirSync(join(dir, "fixtures/a/b"), { recursive: true });
    for (const name of ["visual-baseline", "text-baseline"])
      write(`fixtures/${name}.linux.json`, {});
    write("fixtures/a/changed.linux.baseline.json", {});
    write("fixtures/a/deleted.linux.baseline.json", {});
    write("fixtures/a/payload.json", {});
    git("init", "--quiet", "--initial-branch=main");
    git("config", "user.name", "Ada Lovelace");
    git("config", "user.email", "name@example.com");
    git("config", "commit.gpgsign", "false");
    git("add", "fixtures");
    git("commit", "--quiet", "--no-verify", "-m", "main");
    git("init", "--quiet", "--bare", "origin.git");
    git("remote", "add", "origin", join(dir, "origin.git"));
    git("push", "--quiet", "origin", "main");

    write("fixtures/a/changed.linux.baseline.json", { "": { colors: [] } });
    write("fixtures/a/b/added.linux.baseline.json", { "": { colors: [] } });
    rmSync(join(dir, "fixtures/a/deleted.linux.baseline.json"));
    write("fixtures/a/other.json", {});
    const step = jobs.record!.steps.find(({ name }) => name === "Commit the baseline")!.run!;
    const { exitCode, stderr } = Bun.spawnSync(["bash", "-e", "-c", step], {
      cwd: dir,
      env: { PATH: process.env.PATH, HOME: dir, HINTED: "skipped", GITHUB_SHA: "0123456789" },
    });
    expect(stderr.toString()).not.toContain("fatal");
    expect(exitCode).toBe(0);
    expect(git("show", "--format=%s", "--name-status", "--no-renames", "origin/main")).toBe(
      [
        "test(visual): record the Linux baseline for 0123456",
        "",
        "A\tfixtures/a/b/added.linux.baseline.json",
        "M\tfixtures/a/changed.linux.baseline.json",
        "D\tfixtures/a/deleted.linux.baseline.json",
      ].join("\n"),
    );
    // A dozen git commands, which a busy machine doesn't finish in the usual five seconds.
  }, 30_000);

  it("looks up the last recording by a job and a step it has", () => {
    const lookup = jobs.record!.steps.find((step) => step.run?.includes("/jobs?per_page"))!.run!;
    // The jq filter's names: a renamed job or step would make it find nothing, without an error.
    const [job, step, ...others] = [...lookup.matchAll(/\.name == "([^"]+)"/g)].map((m) => m[1]);
    expect(others).toEqual([]);
    const named = Object.values(jobs).filter(({ name }) => name === job);
    expect(named).toHaveLength(1);
    expect(named[0]!.steps.filter(({ name }) => name === step)).toHaveLength(1);
  });
});
