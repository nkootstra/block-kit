import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  hashPayload,
  isFixturePayload,
  leftOver,
  type Lock,
  readLock,
  readPayloads,
  sha256,
  verify,
  writeLock,
} from "./lock";
import { writeReference } from "./referenceFile";
import { splitLock } from "./splitLock";

const payload = { blocks: [{ type: "divider" }] };
const html = "<div>divider</div>";
const entry = { payload: hashPayload(payload), reference: sha256(html), captured: "2026-09-28" };

/** For tests that run git a dozen times, which on a busy computer takes more than 5 seconds. */
const GIT_TIMEOUT = 30_000;

/** Runs git in `dir`: "" when it succeeds, or what it said. */
const gitIn =
  (dir: string) =>
  (...args: string[]) => {
    const config = ["user.name=a", "user.email=a@example.com", "commit.gpgsign=false"];
    const options = config.flatMap((c) => ["-c", c]);
    const done = Bun.spawnSync(["git", ...options, ...args], { cwd: dir });
    return done.exitCode === 0 ? "" : `${done.stdout}${done.stderr}`;
  };

describe("hashPayload", () => {
  it("ignores key order and formatting", () => {
    expect(hashPayload(JSON.parse('{ "b": 1,\n  "a": [ {"y": 2, "x": 1} ] }'))).toBe(
      hashPayload({ a: [{ x: 1, y: 2 }], b: 1 }),
    );
  });

  it("changes with the payload's content", () => {
    expect(hashPayload({ a: [1, 2] })).not.toBe(hashPayload({ a: [2, 1] }));
  });
});

describe("verify", () => {
  const run = (lock: Lock, references: [string, string][], payloads: [string, unknown][]) =>
    verify(lock, new Map(references), new Map(payloads));

  it("accepts a reference captured from its current payload", () => {
    expect(run({ divider: entry }, [["divider", html]], [["divider", payload]])).toEqual({
      problems: [],
      uncaptured: [],
    });
  });

  it("refuses a reference that still shows the Builder workspace's members or IDs", () => {
    const leaky =
      '<span data-qa="member_name">Ada Lovelace</span><img src="https://ca.slack-edge.com/T0EXAMPLE01-U0EXAMPLE02-1">';
    const result = run(
      { divider: { ...entry, reference: sha256(leaky) } },
      [["divider", leaky]],
      [["divider", payload]],
    );
    expect(result.problems.map((p) => p.message)).toEqual([
      expect.stringMatching(/shows the Builder workspace: .*member name "Ada Lovelace"/),
    ]);
  });

  it("refuses a reference drawn with a Lato other than Lato 3, naming each file once", () => {
    const face = (file: string) =>
      `@font-face { font-family: Slack-Lato; font-weight: 400; font-style: normal; src: url("https://a.slack-edge.com/${file}") format("woff2"); }`;
    const lato2 = `<style>${face("lato-regular-ef8e44a.woff2")}\n${face("lato-regular-ef8e44a.woff2")}\n${face("lato-3-lato-bold-1b2c3d4.woff2")}</style>${html}`;
    const result = run(
      { divider: { ...entry, reference: sha256(lato2) } },
      [["divider", lato2]],
      [["divider", payload]],
    );
    expect(result.problems).toEqual([
      {
        name: "divider",
        message:
          "records a Lato other than Lato 3, the one the package ships: lato-regular-ef8e44a.woff2; recapture it in Block Kit Builder",
      },
    ]);
  });

  it("matches a state reference to its fixture's payload", () => {
    const result = run({ "divider@open": entry }, [["divider@open", html]], [["divider", payload]]);
    expect(result.problems).toEqual([]);
  });

  it("matches a dark, mobile or combined capture to its fixture's payload", () => {
    const names = ["divider@dark", "divider@mobile", "divider@open+mobile+dark"];
    const result = run(
      Object.fromEntries(names.map((n) => [n, entry])),
      names.map((n) => [n, html]),
      [["divider", payload]],
    );
    expect(result.problems).toEqual([]);
  });

  it("flags a reference whose name isn't in the one canonical order", () => {
    const result = run(
      { "divider@dark+open": entry },
      [["divider@dark+open", html]],
      [["divider", payload]],
    );
    expect(result.problems.map((p) => p.name)).toEqual(["divider@dark+open"]);
  });

  it("flags a reference whose payload changed after the capture", () => {
    const result = run(
      { divider: entry },
      [["divider", html]],
      [["divider", { blocks: [{ type: "header" }] }]],
    );
    expect(result.problems).toEqual([
      {
        name: "divider",
        message: "payload changed since the 2026-09-28 capture; recapture it in Block Kit Builder",
      },
    ]);
  });

  it("flags a reference edited by hand", () => {
    const result = run(
      { divider: entry },
      [["divider", "<div>edited</div>"]],
      [["divider", payload]],
    );
    expect(result.problems.map((p) => p.message)).toEqual([
      "reference HTML differs from the captured snapshot; edit it through a normalize rule",
    ]);
  });

  it("flags a scrolled reference whose scroll containers never left the start", () => {
    const at = (scrollLeft: number) =>
      `<script type="application/json" id="sbk-reference-meta">{"scrollers":[{"ref":"3","scrollWidth":1408,"clientWidth":320,"scrollLeft":${scrollLeft}}]}</script>${html}`;
    const unscrolled = at(0);
    const scrolled = at(300);
    const result = run(
      {
        "divider@scrolled+mobile": { ...entry, reference: sha256(unscrolled) },
        "divider@scrolled-end": { ...entry, reference: sha256(scrolled) },
      },
      [
        ["divider@scrolled+mobile", unscrolled],
        ["divider@scrolled-end", scrolled],
      ],
      [["divider", payload]],
    );
    expect(result.problems).toEqual([
      {
        name: "divider@scrolled+mobile",
        message:
          "captured before it scrolled: every scroll container is at its start; recapture it in Block Kit Builder",
      },
    ]);
  });

  it("flags a reference that shows a block its payload never names", () => {
    const buttons = {
      blocks: [{ type: "actions", elements: [{ type: "workflow_button", action_id: "run" }] }],
    };
    const refused =
      `<script type="application/json" id="sbk-reference-meta">${JSON.stringify({ payload: buttons })}</script>` +
      '<div role="group" aria-label="Divider block, position 1 of 1"></div>';
    const result = run(
      {
        buttons: {
          payload: hashPayload(buttons),
          reference: sha256(refused),
          captured: "2026-12-13",
        },
      },
      [["buttons", refused]],
      [["buttons", buttons]],
    );
    expect(result.problems).toEqual([
      {
        name: "buttons",
        message:
          "shows a Divider block its payload doesn't have: the Builder refused this payload; recapture it or leave the fixture out",
      },
    ]);
  });

  it("flags a reference at rest whose scroll container an earlier capture left scrolled", () => {
    // area-multi-series@mobile was captured 60px scrolled, where @hover-menu-1+mobile had left the
    // chart (17 December 2026); a held hover may scroll its control into view.
    const scrolled = `<script type="application/json" id="sbk-reference-meta">{"scrollers":[{"ref":"3","scrollWidth":400,"clientWidth":320,"scrollLeft":60}]}</script>${html}`;
    const result = run(
      {
        "divider@mobile": { ...entry, reference: sha256(scrolled) },
        "divider@hover-button-1+mobile": { ...entry, reference: sha256(scrolled) },
      },
      [
        ["divider@mobile", scrolled],
        ["divider@hover-button-1+mobile", scrolled],
      ],
      [["divider", payload]],
    );
    expect(result.problems).toEqual([
      {
        name: "divider@mobile",
        message:
          "captured scrolled, as an earlier item left it: a scroll container isn't at its start; recapture it in Block Kit Builder",
      },
    ]);
  });

  it("flags a reference at rest whose container still hides what a focus scrolled past", () => {
    const scrolled = `<script type="application/json" id="sbk-reference-meta">{"hiddenScrollers":[{"ref":"3","scrollWidth":600,"clientWidth":460,"scrollLeft":138}]}</script>${html}`;
    const result = run(
      { divider: { ...entry, reference: sha256(scrolled) } },
      [["divider", scrolled]],
      [["divider", payload]],
    );
    expect(result.problems).toEqual([
      {
        name: "divider",
        message:
          "captured scrolled, as an earlier item left it: a scroll container isn't at its start; recapture it in Block Kit Builder",
      },
    ]);
  });

  it("flags a reference at rest with a container an earlier item left scrolled down", () => {
    const scrolled = `<script type="application/json" id="sbk-reference-meta">{"scrolledDown":[{"ref":"3","scrollHeight":200,"clientHeight":40,"scrollTop":60}]}</script>${html}`;
    const result = run(
      {
        divider: { ...entry, reference: sha256(scrolled) },
        "divider@open": { ...entry, reference: sha256(scrolled) },
      },
      [
        ["divider", scrolled],
        ["divider@open", scrolled],
      ],
      [["divider", payload]],
    );
    expect(result.problems.map((p) => p.name)).toEqual(["divider"]);
  });

  it("flags references missing from the lock, and lock entries without a reference", () => {
    const result = run({ gone: entry }, [["divider", html]], [["divider", payload]]);
    expect(result.problems.map((p) => p.name)).toEqual(["divider", "gone"]);
  });

  it("flags a reference without a fixture", () => {
    expect(run({ divider: entry }, [["divider", html]], []).problems).toHaveLength(1);
  });

  it("reports fixtures that were never captured without failing them", () => {
    expect(run({}, [], [["divider", payload]])).toEqual({
      problems: [],
      uncaptured: ["divider"],
    });
  });
});

describe("isFixturePayload", () => {
  it("accepts a payload inside a fixture folder", () => {
    expect(isFixturePayload("catalog/actions/button.json")).toBe(true);
  });

  it("rejects the bookkeeping files at the top of fixtures/", () => {
    expect(isFixturePayload("visual-baseline.linux.json")).toBe(false);
    expect(isFixturePayload("text-baseline.darwin.json")).toBe(false);
  });

  it("rejects action payloads recorded in Block Kit Builder", () => {
    expect(isFixturePayload("catalog/actions/button@click.actions.json")).toBe(false);
    expect(isFixturePayload("catalog/actions/button@arrows.probe.json")).toBe(false);
    expect(isFixturePayload("catalog/actions/button@arrows.behaviour.json")).toBe(false);
  });

  it("rejects a lock file", () => {
    expect(isFixturePayload("catalog/actions/button.lock.json")).toBe(false);
  });

  it("rejects a fixture's baseline", () => {
    expect(isFixturePayload("catalog/actions/button.linux.baseline.json")).toBe(false);
  });
});

describe("readPayloads", () => {
  it("lists only fixture payloads, not the recorded action payloads beside them", async () => {
    const names = [...(await readPayloads()).keys()];
    expect(names.filter((n) => n.endsWith(".actions"))).toEqual([]);
  });
});

describe("lock files", () => {
  const other = { ...entry, captured: "2026-10-01" };
  let dir = "";
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "block-kit-lock-"));
  });
  afterEach(() => rm(dir, { recursive: true }));
  const files = async () =>
    (await readdir(dir, { recursive: true })).filter((f) => f.endsWith(".json")).sort();

  it("hold the entries of one fixture each, by the rest of the reference's name", async () => {
    const lock = { "a/button": entry, "a/button@open+dark": other, "a/button-long@dark": entry };
    await writeLock(lock, dir);
    expect(await files()).toEqual(["a/button-long.lock.json", "a/button.lock.json"]);
    expect(await Bun.file(join(dir, "a/button.lock.json")).json()).toEqual({
      "": entry,
      "@open+dark": other,
    });
    expect(await readLock(dir)).toEqual(lock);
  });

  it("go when their last entry does", async () => {
    await writeLock({ "a/button": entry, "a/select": entry }, dir);
    await writeLock({ "a/select": entry }, dir);
    expect(await files()).toEqual(["a/select.lock.json"]);
  });

  it("are refused when they hold no entry", async () => {
    await Bun.write(join(dir, "a/button.lock.json"), "{}");
    await expect(readLock(dir)).rejects.toThrow("a/button.lock.json locks nothing");
  });

  it("are refused when an entry or the file belongs to another fixture", async () => {
    await Bun.write(join(dir, "a/link.lock.json"), JSON.stringify({ "s@dark": entry }));
    await expect(readLock(dir)).rejects.toThrow('a/link.lock.json has an entry "s@dark"');
    await rm(join(dir, "a/link.lock.json"));
    await Bun.write(join(dir, "a/link@dark.lock.json"), JSON.stringify({ "": entry }));
    await expect(readLock(dir)).rejects.toThrow("a/link@dark.lock.json");
  });

  it(
    "don't conflict when two branches each add a recording next to the other's",
    async () => {
      const git = gitIn(dir);
      const commit = async (lock: Lock) => {
        await writeLock(lock, dir);
        return git("add", "-A") + git("commit", "-qm", "recordings");
      };
      const base = { "a/hint": entry, "a/title": entry };
      expect(git("init", "-qb", "main") + (await commit(base))).toBe("");
      expect(git("switch", "-qc", "one")).toBe("");
      expect(await commit({ ...base, "a/hint-endings": entry })).toBe("");
      expect(git("switch", "-qc", "two", "main")).toBe("");
      expect(await commit({ ...base, "a/hint-scripts": other })).toBe("");

      expect(git("merge", "-q", "--no-edit", "one")).toBe("");
      expect(await readLock(dir)).toEqual({
        ...base,
        "a/hint-endings": entry,
        "a/hint-scripts": other,
      });
    },
    GIT_TIMEOUT,
  );
});

describe("splitLock", () => {
  let dir = "";
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "block-kit-split-"));
    await Bun.write(join(dir, "a/divider.json"), JSON.stringify(payload));
    await writeReference(dir, "a/divider", html);
  });
  afterEach(() => rm(dir, { recursive: true }));
  const old = (lock: Lock) => Bun.write(join(dir, "references.lock.json"), JSON.stringify(lock));

  it("moves an entry to its fixture's lock file and deletes the old file", async () => {
    await old({ "a/divider": entry });
    expect(await leftOver(dir)).toMatchObject([{ name: "references.lock.json" }]);
    expect(await splitLock(dir)).toEqual({ moved: ["a/divider"], dropped: [] });
    expect(await readLock(dir)).toEqual({ "a/divider": entry });
    expect(await leftOver(dir)).toEqual([]);
  });

  it(
    "drops what the branch removed in a merge, and keeps the entries of other missing recordings",
    async () => {
      const git = gitIn(dir);
      const commit = () => git("add", "-A") + git("commit", "-qm", "recordings");
      const kept = { "a/divider": entry, "a/listed": entry };
      const before = { ...kept, "a/divider@dark": entry, "a/gone": entry };
      await old(before);
      expect(git("init", "-qb", "main") + commit()).toBe("");
      expect(git("switch", "-qc", "branch")).toBe("");
      await old(kept);
      expect(commit() + git("switch", "-q", "main")).toBe("");
      await rm(join(dir, "references.lock.json"));
      await writeLock({ ...before, "a/new": entry }, dir);
      expect(commit() + git("switch", "-q", "branch")).toBe("");
      expect(git("merge", "main")).toContain("CONFLICT (modify/delete): references.lock.json");

      expect(await splitLock(dir)).toEqual({ moved: [], dropped: ["a/divider@dark", "a/gone"] });
      expect(await readLock(dir)).toEqual({ ...kept, "a/new": entry });
      expect(await Bun.file(join(dir, "a/gone.lock.json")).exists()).toBe(false);
    },
    GIT_TIMEOUT,
  );

  it(
    "drops nothing without a merge, when an old checkout wrote a small old file",
    async () => {
      const lock = { "a/divider": entry, "a/divider@dark": entry };
      const git = gitIn(dir);
      await old(lock);
      expect(git("init", "-q") + git("add", "-A") + git("commit", "-qm", "recordings")).toBe("");
      await writeLock(lock, dir);
      await old({ "a/divider": entry });
      expect(await splitLock(dir)).toEqual({ moved: [], dropped: [] });
      expect(await readLock(dir)).toEqual(lock);
    },
    GIT_TIMEOUT,
  );

  it("changes nothing without the old file", async () => {
    const lock = { "a/divider": entry, "a/divider@dark": entry };
    await writeLock(lock, dir);
    expect(await splitLock(dir)).toBeUndefined();
    expect(await readLock(dir)).toEqual(lock);
  });

  it("replaces an entry of main's that the branch recaptured", async () => {
    await writeLock({ "a/divider": { ...entry, reference: sha256("<div>before</div>") } }, dir);
    await old({ "a/divider": entry });
    expect(await splitLock(dir)).toEqual({ moved: ["a/divider"], dropped: [] });
    expect(await readLock(dir)).toEqual({ "a/divider": entry });
  });

  it("keeps an entry main has newer than the branch", async () => {
    await writeLock({ "a/divider": entry }, dir);
    await old({ "a/divider": { ...entry, reference: sha256("<div>before</div>") } });
    expect(await splitLock(dir)).toEqual({ moved: [], dropped: [] });
    expect(await readLock(dir)).toEqual({ "a/divider": entry });
  });

  it("leaves out a reference edited by hand and one whose payload changed", async () => {
    await writeReference(dir, "a/divider@dark", "<div>edited</div>");
    await old({ "a/divider": { ...entry, payload: "changed" }, "a/divider@dark": entry });
    expect(await splitLock(dir)).toEqual({ moved: [], dropped: [] });
    expect(await readLock(dir)).toEqual({});
  });
});
