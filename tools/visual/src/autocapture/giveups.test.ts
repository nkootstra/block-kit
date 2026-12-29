import { describe, expect, it } from "bun:test";
import { mkdtemp, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type Cause,
  causeOf,
  collectGiveUps,
  formatGiveUps,
  summarizeGiveUps,
  writeGiveUps,
} from "./giveups";

// The errors are the ones the live full run (2004 items, --unattended) gave up on.
const ERRORS: [string, Cause][] = [
  [
    "Error: contexts/multi_users_select/accessory@open: needs a person at the Builder, and nobody is at the terminal",
    "needs-person",
  ],
  [
    "Error: extra/fidelity/carousel/many-items@poke-arrow-2: step 1 finds no arrow-2",
    "missing-control",
  ],
  ["Error: extra/fidelity/carousel/x@poke: step 1 finds no scroller-1", "missing-control"],
  ["Error: x@scrolled-end+mobile: nothing in the preview scrolls sideways", "missing-control"],
  ["Error: x@poke: the preview has no arrow-1", "missing-control"],
  ["Error: x@poke: step 2 finds no option-2", "missing-control"],
  ["Error: x@open: timed out waiting for the interaction", "timeout"],
  ["Error: x: timed out waiting for the Builder window to render", "timeout"],
  [
    "Error: x: the preview never settled: it still showed the previous payload (the Builder didn't take the new one)",
    "previous-payload",
  ],
  ["Error: x: the Builder kept showing the previous payload", "previous-payload"],
  ["Error: x: the preview never settled: it kept changing", "never-settled"],
  ["Error: x: stalled: no progress for 5 min (waiting on: hover)", "stalled"],
  [
    "Error: catalog/image/slack-image: needs a workspace file: tools/visual/capture.local.json maps no file to https://files.slack.com/files-pri/T0000001-F0000001/file",
    "needs-file",
  ],
  [
    "Error: x: the Builder rejected the payload: Message timed out: reload the arrow. (line 7)",
    "rejected",
  ],
  ["Error: x: the Builder drew none of the payload's blocks", "rejected"],
  ["Error: x: Slack's server didn't check the payload: ratelimited", "server"],
  ["Error: evaluate: Target page, context or browser has been closed", "other"],
];

describe("causeOf", () => {
  for (const [error, cause] of ERRORS)
    it(`files "${error.slice(0, 70)}" under ${cause}`, () => {
      expect(causeOf(error)).toBe(cause);
    });
});

describe("summarizeGiveUps", () => {
  const failed = new Map(ERRORS.map(([error], i) => [`item-${i}`, error]));

  it("counts the give-ups by cause so the counts add up to all of them", () => {
    const summary = summarizeGiveUps(failed);
    expect(summary.total).toBe(17);
    expect(summary.byCause).toEqual({
      "needs-person": ["item-0"],
      "missing-control": ["item-1", "item-2", "item-3", "item-4", "item-5"],
      timeout: ["item-6", "item-7"],
      "previous-payload": ["item-8", "item-9"],
      "never-settled": ["item-10"],
      stalled: ["item-11"],
      "needs-file": ["item-12"],
      rejected: ["item-13", "item-14"],
      server: ["item-15"],
      other: ["item-16"],
    });
  });

  it("is empty when nothing was given up on", () => {
    expect(summarizeGiveUps(new Map())).toEqual({ total: 0, byCause: {} });
    expect(formatGiveUps(summarizeGiveUps(new Map()), failed)).toBe("");
  });
});

describe("formatGiveUps", () => {
  it("lists each cause with its count, what it means and its items", () => {
    const failed = new Map([
      ["a@open", "Error: a@open: needs a person at the Builder, and nobody is at the terminal"],
      ["b@poke", "Error: b@poke: step 1 finds no arrow-2"],
      ["c@poke", "Error: c@poke: step 1 finds no arrow-2"],
    ]);
    expect(formatGiveUps(summarizeGiveUps(failed), failed)).toBe(
      [
        "gave up on 3 items:",
        "  2 missing arrow or scroller: the preview has no control the item's steps need",
        "    b@poke: step 1 finds no arrow-2",
        "    c@poke: step 1 finds no arrow-2",
        "  1 needs a person at the Builder: an interaction capture.js can't script",
        "    a@open: needs a person at the Builder, and nobody is at the terminal",
        "",
      ].join("\n"),
    );
  });
});

describe("collectGiveUps", () => {
  const held = new Map([["catalog/image/slack-image", "Error: x: needs a workspace file: …"]]);

  it("drops an earlier give-up once its item has been captured", () => {
    const failed = collectGiveUps({
      prior: { "a@open": "Error: a@open: timed out waiting for the interaction" },
      failed: new Map([["b", "Error: b: the preview never settled: it kept changing"]]),
      held: new Map(),
      captured: (name) => name === "a@open",
    });
    expect([...failed.keys()]).toEqual(["b"]);
  });

  it("keeps an item held for its file even when the profile kept an earlier capture of it", () => {
    const failed = collectGiveUps({ prior: {}, failed: new Map(), held, captured: () => true });
    expect(failed).toEqual(held);
  });
});

describe("writeGiveUps", () => {
  it("writes the list of give-ups, named after the session, and the session's record", async () => {
    const dir = await mkdtemp(join(tmpdir(), "giveups-"));
    const failed = new Map([
      [
        "catalog/image/slack-image",
        "Error: catalog/image/slack-image: needs a workspace file: map it",
      ],
    ]);
    const report = await writeGiveUps(failed, {
      dir,
      stamp: "2026-12-17T22-00-00-000Z",
      record: join(dir, "capture-gave-up.json"),
    });
    expect(report).toBe(join(dir, "gave-up-2026-12-17T22-00-00-000Z.txt"));
    expect((await readdir(dir)).toSorted()).toEqual([
      "capture-gave-up.json",
      "gave-up-2026-12-17T22-00-00-000Z.txt",
    ]);
    expect(await Bun.file(report!).text()).toBe(
      [
        "gave up on 1 items:",
        "  1 needs a workspace file: the payload uses the placeholder Slack file, and capture.local.json maps no file to it",
        "    catalog/image/slack-image: needs a workspace file: map it",
        "",
      ].join("\n"),
    );
    expect(await Bun.file(join(dir, "capture-gave-up.json")).json()).toEqual(
      Object.fromEntries(failed),
    );
  });

  it("writes only the session's record when nothing was given up on", async () => {
    const dir = await mkdtemp(join(tmpdir(), "giveups-"));
    const record = join(dir, "capture-gave-up.json");
    expect(await writeGiveUps(new Map(), { dir, stamp: "s", record })).toBeUndefined();
    expect(await readdir(dir)).toEqual(["capture-gave-up.json"]);
  });

  it("names what the run left out with its reason, also when nothing was given up on", async () => {
    const dir = await mkdtemp(join(tmpdir(), "giveups-"));
    const leftOut = new Map([["demo/refused", "the Builder refuses it"]]);
    const report = await writeGiveUps(new Map(), { dir, stamp: "s", leftOut });
    expect(await Bun.file(report!).text()).toBe(
      "left out 1 items Block Kit Builder can't show:\n  demo/refused: the Builder refuses it\n",
    );
  });

  it("leaves the session's record alone when given none", async () => {
    const dir = await mkdtemp(join(tmpdir(), "giveups-"));
    const failed = new Map([["x", "Error: x: needs a workspace file: map it"]]);
    await writeGiveUps(failed, { dir, stamp: "s" });
    expect(await readdir(dir)).toEqual(["gave-up-s.txt"]);
  });
});
