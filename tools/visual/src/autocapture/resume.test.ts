import { describe, expect, it } from "bun:test";
import { hashPayload } from "../lock";
import type { Item } from "./items";
import { isCaptured, planRun, recoveryFor } from "./resume";

const payload = { blocks: [] };
const items: Item[] = [
  { name: "message/approval", payload },
  { name: "message/approval@dark", payload },
  {
    name: "x@poke-1",
    payload,
    probe: { steps: [{ click: "button-1" }], snapshot: true },
  },
];
const now = new Date("2026-12-13T10:00:00Z");
const hashes = Object.fromEntries(items.map((i) => [i.name, hashPayload(i.payload)]));
const session = {
  names: items.map((i) => i.name),
  hashes,
  started: "2026-12-12T09:00:00.000Z",
};

describe("isCaptured", () => {
  it("counts a reference once recorded, a probe once its recording and snapshot are", () => {
    const recorded = {
      references: ["message/approval", "x@poke-1"],
      behaviour: [],
    };
    expect(isCaptured(items[0]!, recorded)).toBe(true);
    expect(isCaptured(items[1]!, recorded)).toBe(false);
    expect(isCaptured(items[2]!, recorded)).toBe(false);
    expect(isCaptured(items[2]!, { ...recorded, behaviour: ["x@poke-1"] })).toBe(true);
  });
});

describe("isCaptured for a probe's snapshots", () => {
  const probe = { steps: [{ snapshot: "a" }, { snapshot: "b" }] };

  it("counts a probe once its recording and every reference it lists are", () => {
    const item = { name: "x@poke", payload, probe, references: ["x@a", "x@b"] };
    expect(isCaptured(item, { references: ["x@a"], behaviour: ["x@poke"] })).toBe(false);
    expect(isCaptured(item, { references: ["x@a", "x@b"], behaviour: ["x@poke"] })).toBe(true);
  });

  it("counts a probe run at +full by its references and its recording, kept without +full", () => {
    const item = {
      name: "x@poke+full",
      payload,
      probe,
      references: ["x@a+full"],
    };
    expect(isCaptured(item, { references: ["x@a+full"], behaviour: [] })).toBe(false);
    expect(isCaptured(item, { references: ["x@a+full"], behaviour: ["x@poke"] })).toBe(true);
  });

  it("counts a probe run in another theme or width by its references alone", () => {
    const item = {
      name: "x@poke+dark",
      payload,
      probe,
      references: ["x@a+dark"],
    };
    expect(isCaptured(item, { references: ["x@a+dark"], behaviour: [] })).toBe(true);
  });
});

describe("planRun", () => {
  it("resumes an unfinished session of the same items from what the page recorded", () => {
    const recorded = { references: ["message/approval"], behaviour: [] };
    expect(planRun({ items, session, recorded, fresh: false, now })).toEqual({
      reset: false,
      forget: [],
      session,
      todo: items.slice(1),
    });
  });

  it("leaves out the items this run gave up on", () => {
    const recorded = { references: ["message/approval"], behaviour: [] };
    const failed = new Set(["message/approval@dark"]);
    expect(planRun({ items, session, recorded, fresh: false, now, failed }).todo).toEqual([
      items[2]!,
    ]);
  });

  it("starts over, clearing the page's records, without a session, for other items or --fresh", () => {
    const recorded = { references: ["message/approval"], behaviour: [] };
    const fresh = {
      reset: true,
      forget: [],
      session: { names: session.names, hashes, started: now.toISOString() },
      todo: items,
    };
    expect(planRun({ items, session: undefined, recorded, fresh: false, now })).toEqual(fresh);
    expect(planRun({ items, session, recorded, fresh: true, now })).toEqual(fresh);
    const other = { ...session, names: ["message/approval"] };
    expect(planRun({ items, session: other, recorded, fresh: false, now })).toEqual(fresh);
    // A session file from before payload hashes were kept.
    const { hashes: _, ...unhashed } = session;
    expect(
      planRun({
        items,
        session: unhashed as typeof session,
        recorded,
        fresh: false,
        now,
      }),
    ).toEqual(fresh);
  });

  it("recaptures an item whose payload changed since the session captured it", () => {
    // Both captured; then message/approval's fixture is edited before the rerun.
    const recorded = {
      references: ["message/approval", "message/approval@dark"],
      behaviour: [],
    };
    const edited = { blocks: [{ type: "divider" }] };
    const now2 = [{ ...items[0]!, payload: edited }, items[1]!, items[2]!];
    const plan = planRun({ items: now2, session, recorded, fresh: false, now });
    expect(plan.reset).toBe(false);
    expect(plan.forget).toEqual(["message/approval"]);
    expect(plan.todo.map((i) => i.name)).toEqual(["message/approval", "x@poke-1"]);
    // The session now holds the new hash, so a stop after the recapture resumes without it.
    expect(plan.session.hashes["message/approval"]).toBe(hashPayload(edited));
    expect(plan.session.started).toBe(session.started);
  });
});

describe("recoveryFor", () => {
  it("skips an item the Builder doesn't draw, whatever words the Builder's message has", () => {
    expect(
      recoveryFor("Error: a/b@dark: the Builder rejected the payload: Reload this url. (line 7)"),
    ).toBe("skip");
    expect(recoveryFor("Error: a: the Builder drew none of the payload's blocks")).toBe("skip");
  });

  it("reloads when Slack's server didn't check the payload, which the next try can pass", () => {
    expect(recoveryFor("Error: a/b@dark: Slack's server didn't check the payload: HTTP 502")).toBe(
      "reload",
    );
  });

  it("reloads when the Builder's stylesheets or state drifted, or the page navigated", () => {
    expect(
      recoveryFor(
        "Error: a@dark: before the snapshot, the Builder loaded a stylesheet that repeats rules it already had, which changes 2 styles in the preview (x); reload the Builder, paste snapshot.js and capture.js again, and resume",
      ),
    ).toBe("reload");
    expect(recoveryFor("a: the Builder kept showing the previous payload")).toBe("reload");
    expect(
      recoveryFor(
        "Error: the preview never settled: it still showed the previous payload (the Builder didn't take the new one)",
      ),
    ).toBe("reload");
    // A multi-select's list ignores Escape, so only a fresh page closes one an earlier item opened.
    expect(
      recoveryFor(
        "Error: a: a list an earlier item opened is still open; reload the Builder and resume",
      ),
    ).toBe("reload");
    expect(
      recoveryFor(
        "page.evaluate: Execution context was destroyed, most likely because of a navigation",
      ),
    ).toBe("reload");
    // Slack keeps an earlier item's keyboard focus marked across payloads; only a reload clears it.
    expect(
      recoveryFor(
        "Error: a: the preview still marks an earlier item's keyboard focus (c-link--focus-visible); reload the Builder and resume",
      ),
    ).toBe("reload");
  });

  it("reloads after a stall, where the page may be anywhere", () => {
    expect(recoveryFor("Error: a: stalled: no progress for 5 min (recorded=3 seq=9)")).toBe(
      "reload",
    );
  });

  it("retries in place when a held state or the focus slipped", () => {
    expect(recoveryFor("a: the Builder page lost focus during the snapshot; resume")).toBe("retry");
    expect(recoveryFor("a: the hover didn't hold until the snapshot")).toBe("retry");
  });

  it("gives up on what a rerun won't fix", () => {
    expect(recoveryFor("make the window wider: the viewport is 1200px")).toBe("fatal");
    expect(
      recoveryFor(
        "a: the Builder's preview is 660px wide, not 512px. The Builder remembers ... and reload",
      ),
    ).toBe("fatal");
    expect(recoveryFor("a@expanded: timed out waiting for the interaction")).toBe("fatal");
    expect(recoveryFor("TypeError: x is undefined")).toBe("fatal");
  });
});
