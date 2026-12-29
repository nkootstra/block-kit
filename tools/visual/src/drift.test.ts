import { rendering } from "./rendering";
import { describe, expect, it } from "bun:test";
import { mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Result } from "./baseline";
import {
  compareCapture,
  type DriftReport,
  describeChanges,
  formatMarkdown,
  formatText,
  checkPixels,
  pixelChanges,
  pixelResults,
  pixelSides,
  withPixels,
} from "./drift";
import {
  hashPayload,
  type Lock,
  lockPath,
  readLock,
  readPayloads,
  readReferences,
  sha256,
} from "./lock";
import { normalize } from "./normalize";
import { parseCaptureFile } from "./recordings";
import { FIXTURES, ROOT } from "./paths";

const payload = { blocks: [{ type: "section", text: { type: "mrkdwn", text: "Hello" } }] };
const other = { blocks: [{ type: "section", text: { type: "mrkdwn", text: "Goodbye" } }] };

/** A snapshot as capture.js records it: the meta script, then the preview. */
function snapshot(p: unknown, style = "padding:4px", capturedAt = "2026-10-01T12:00:00.000Z") {
  const meta = JSON.stringify({ capturedAt, payload: p, height: 40 });
  return `<!doctype html>\n<html><head><script type="application/json" id="sbk-reference-meta">${meta}</script></head><body><div class="p-block" style="${style}"><span>Hello</span></div></body></html>`;
}

const committed = normalize(snapshot(payload));
const lock: Lock = {
  "demo/section": {
    payload: hashPayload(payload),
    reference: sha256(committed),
    captured: "2026-10-01",
  },
};
const references = new Map([["demo/section", committed]]);
const payloads = new Map<string, unknown>([["demo/section", payload]]);

const run = (captured: Record<string, string>, prefixes: string[] = []) =>
  compareCapture({
    capture: parseCaptureFile({ references: captured, actions: {}, behaviour: {} }),
    lock,
    references,
    payloads,
    redactions: {},
    prefixes,
  });

describe("compareCapture", () => {
  it("counts a capture that renders the same as unchanged, whenever it was taken", () => {
    const report = run({
      "demo/section": snapshot(payload, "padding:4px", "2026-10-21T08:00:00.000Z"),
    });
    expect(report.unchanged).toEqual(["demo/section"]);
    expect(report.drifted).toEqual([]);
    expect(report.payloadChanged).toEqual([]);
  });

  it("counts a capture that also records exact widths and the window's edges as unchanged", () => {
    const newer = snapshot(payload)
      .replace("<span>", '<span data-sbk-width="28.0078125">')
      .replace('"height":40', '"height":40,"room":{"left":-300,"right":900}');
    const report = run({ "demo/section": newer });
    expect(report.unchanged).toEqual(["demo/section"]);
  });

  it("reports a changed style as drift, naming the property", () => {
    const report = run({ "demo/section": snapshot(payload, "padding:6px") });
    expect(report.unchanged).toEqual([]);
    expect(report.drifted).toEqual([
      {
        name: "demo/section",
        captured: "2026-10-01",
        changes: ["1 of 6 nodes differ", "<div.p-block> style padding: 4px -> 6px"],
      },
    ]);
  });

  it("reports a captured state without a committed reference as new", () => {
    const report = run({ "demo/section@mobile": snapshot(payload) });
    expect(report.new).toEqual(["demo/section@mobile"]);
    expect(report.drifted).toEqual([]);
  });

  it("skips names import.ts would skip", () => {
    const report = run({ "demo/missing": snapshot(payload), "Not A Name": snapshot(payload) });
    expect(report.skipped.map((s) => s.name)).toEqual(["demo/missing", "Not A Name"]);
  });

  it("reports a capture of another payload separately from Builder drift", () => {
    const report = run({ "demo/section": snapshot(other, "padding:6px") });
    expect(report.drifted).toEqual([]);
    expect(report.payloadChanged).toEqual([{ name: "demo/section", captured: "2026-10-01" }]);
  });

  it("matches a fixture saved as a bare block array to its wrapped capture", () => {
    const blocks = payload.blocks;
    const report = compareCapture({
      capture: parseCaptureFile({ "demo/section": snapshot(payload) }),
      lock: { "demo/section": { ...lock["demo/section"]!, payload: hashPayload(blocks) } },
      references,
      payloads: new Map([["demo/section", blocks]]),
      redactions: {},
    });
    expect(report.unchanged).toEqual(["demo/section"]);
  });

  it("lists committed references under the prefixes that the capture left out", () => {
    expect(run({}, ["demo/"]).notCaptured).toEqual(["demo/section"]);
    expect(run({}, ["other/"]).notCaptured).toEqual([]);
  });
});

/**
 * The reference as snapshot.js numbers it when the first tag `element` matches gets a data-ref:
 * `ref`, with every later ref, in the markup, the meta and the pseudo-element rules, one higher.
 */
function addRef(html: string, ref: number, element: RegExp): string {
  const raise = (n: string) => String(Number(n) >= ref ? Number(n) + 1 : n);
  const [, json] = /<script[^>]*id="sbk-reference-meta"[^>]*>([\s\S]*?)<\/script>/.exec(html)!;
  const meta = JSON.parse(json!);
  const rekey = (o: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(o).map(([k, v]) => [raise(k), v]));
  meta.motion = rekey(meta.motion);
  if (meta.stateStyles) meta.stateStyles = rekey(meta.stateStyles);
  meta.targets = Object.fromEntries(
    Object.entries(meta.targets as Record<string, string>).map(([k, v]) => [k, raise(v)]),
  );
  return html
    .replace(json!, JSON.stringify(meta))
    .replace(/data-ref="(\d+)"/g, (_, n: string) => `data-ref="${raise(n)}"`)
    .replace(element, `$& data-ref="${ref}"`);
}

/** The element around catalog/actions/all-selects' first select, which no meta entry names. */
const FIRST_SELECT_WRAPPER =
  /<div [^>]*?data-qa="_r_0_-block_kit_builder-actionId-0-bKo12-wrapper"/;

describe("rendering", () => {
  /** Two containers, one of them scrolled: which one, how far, and the number that marks it. */
  const scrolled = (which: "Pets" | "Notes", scrollLeft: number, ref: string) =>
    `<script type="application/json" id="sbk-reference-meta">{"hiddenScrollers":[{"ref":"${ref}","scrollWidth":600,"clientWidth":460,"scrollLeft":${scrollLeft}}]}</script>${[
      "Pets",
      "Notes",
    ]
      .map((name) => `<div data-ref="${name === which ? ref : "1"}">${name}</div>`)
      .join("")}`;

  it("is the same whatever number marks a scrolled container", () => {
    expect(rendering(scrolled("Pets", 138, "7"))).toEqual(rendering(scrolled("Pets", 138, "3")));
  });

  it("differs when a container is scrolled further, or another one is scrolled", () => {
    const pets = rendering(scrolled("Pets", 138, "7"));
    expect(rendering(scrolled("Pets", 146, "7"))).not.toEqual(pets);
    expect(rendering(scrolled("Notes", 138, "7"))).not.toEqual(pets);
  });

  it("differs when a list is scrolled further down, whatever number marks it", () => {
    const list = (scrollTop: number, ref: string) =>
      `<script type="application/json" id="sbk-reference-meta">{"scrolledDown":[{"ref":"${ref}","scrollHeight":560,"clientHeight":100,"scrollTop":${scrollTop}}]}</script><div data-ref="${ref}">Options</div>`;
    expect(rendering(list(252, "7"))).toEqual(rendering(list(252, "3")));
    expect(rendering(list(224, "7"))).not.toEqual(rendering(list(252, "7")));
  });
});

// Committed references with what the Builder changed between two captures of the same rendering
// (the 2026-12-13 and 2026-12-17 captures): none of it moves a pixel.
describe("compareCapture with committed references", async () => {
  const [realLock, realReferences, realPayloads] = await Promise.all([
    readLock(),
    readReferences(),
    readPayloads(),
  ]);
  const reference = (name: string) => realReferences.get(name)!;
  const check = (name: string, html: string) =>
    compareCapture({
      capture: parseCaptureFile({ references: { [name]: html }, actions: {}, behaviour: {} }),
      lock: realLock,
      references: realReferences,
      payloads: realPayloads,
      redactions: {},
    });

  it("counts a capture whose only changes are React ids, hashed attribute names and attribute order as unchanged", () => {
    const name = "catalog/actions/all-selects";
    const html = reference(name)
      .replaceAll('"_r_0_-block_kit_builder-actionId', '"_r_1k_-block_kit_builder-actionId')
      .replace("<input ", '<input data-c13="true" ')
      .replace(/(<input [^>]*?)( data-qa="[^"]*")([^>]*?)( aria-required="true")/, "$1$4$3$2");
    expect(html).not.toBe(reference(name));
    expect(check(name, html).unchanged).toEqual([name]);
  });

  it("counts a capture whose font files were rebuilt under another hash as unchanged", () => {
    const name = "catalog/actions/all-selects";
    const html = reference(name)
      .replace("lato-3-lato-regular-e68cf62.woff2", "lato-3-lato-regular-0d1e2f3.woff2")
      .replace("slack-icons-v2-05e8fec.woff2", "slack-icons-v2-9a8b7c6.woff2");
    expect(html).toContain("lato-3-lato-regular-0d1e2f3.woff2");
    expect(html).toContain("slack-icons-v2-9a8b7c6.woff2");
    expect(check(name, html).unchanged).toEqual([name]);
  });

  it("refuses a capture on the Lato before Lato 3, which the package doesn't ship", () => {
    const name = "catalog/actions/all-selects";
    const html = reference(name).replace(
      "lato-3-lato-regular-e68cf62.woff2",
      "lato-regular-ef8e44a.woff2",
    );
    expect(() => check(name, html)).toThrow(`  ${name}: lato-regular-ef8e44a.woff2\n`);
  });

  it("names every capture on another Lato, not only the first", () => {
    const names = ["catalog/actions/all-selects", "catalog/actions/all-selects@dark"];
    const lato2 = (name: string) => reference(name).replaceAll("/lato-3-lato-", "/lato-");
    const run = () =>
      compareCapture({
        capture: parseCaptureFile({
          references: Object.fromEntries(names.map((n) => [n, lato2(n)])),
          actions: {},
          behaviour: {},
        }),
        lock: realLock,
        references: realReferences,
        payloads: realPayloads,
        redactions: {},
      });
    expect(run).toThrow(`  ${names[0]}: lato-`);
    expect(run).toThrow(`  ${names[1]}: lato-`);
  });

  it("refuses a capture on a Lato after Lato 3, rather than counting it unchanged", () => {
    const name = "catalog/actions/all-selects";
    const html = reference(name).replaceAll("/lato-3-lato-", "/lato-4-lato-");
    expect(() => check(name, html)).toThrow(`  ${name}: lato-4-lato-`);
  });

  it("reports a font weight the capture gained, by family and weight", () => {
    const name = "catalog/actions/all-selects";
    const html = reference(name).replace(
      "@font-face {",
      '@font-face { font-family: Slack-Lato; font-weight: 300; font-style: normal; src: url("https://a.slack-edge.com/lato-3-lato-light-0000000.woff2") format("woff2"); }\n@font-face {',
    );
    const report = check(name, html);
    expect(report.drifted.map((d) => d.changes)).toEqual([["font faces: + Slack-Lato 300"]]);
  });

  it("counts a capture that numbers its data-refs differently as unchanged", () => {
    const name = "catalog/actions/all-selects";
    // An element that no meta entry or rule names takes a ref (as the Builder's own motion did
    // before snapshot.js left it out), so every later ref is one higher.
    const html = addRef(reference(name), 3, FIRST_SELECT_WRAPPER);
    expect(html).toContain('"field-1":"4"');
    expect(check(name, html).unchanged).toEqual([name]);
  });

  it("counts a capture with other generated ids and reordered classes as unchanged", () => {
    const charts = "catalog/data-visualization/area-multi-series";
    const chart = reference(charts)
      .replace(/_echarts_instance_="ec_\d+"/, '_echarts_instance_="ec_1797519224624"')
      .replaceAll("zr0-c", "zr12-c");
    expect(check(charts, chart).unchanged).toEqual([charts]);

    const tooltip = "catalog/agents/message-feedback@focus-feedback-1";
    const described = reference(tooltip).replace(/sk-tooltip-\d+/, "sk-tooltip-269");
    expect(check(tooltip, described).unchanged).toEqual([tooltip]);

    const open = "catalog/actions/all-selects@open";
    const reordered = reference(open)
      .replace(/aria-owns="[0-9a-f-]{36}"/, 'aria-owns="3a1bcc5e-3bdb-4681-8119-a60ea98a8bbf"')
      .replace(
        'class="ReactVirtualized__Grid ReactVirtualized__List c-select_options_list__virtual_list"',
        'class="c-select_options_list__virtual_list ReactVirtualized__List ReactVirtualized__Grid"',
      );
    expect(check(open, reordered).unchanged).toEqual([open]);
  });

  it("reports a space gained or lost between inline elements", () => {
    const name = "catalog/actions/all-selects";
    const html = reference(name).replace("</span> <span", "</span><span");
    expect(html).not.toBe(reference(name));
    expect(check(name, html).drifted.map((d) => d.name)).toEqual([name]);
  });

  it("reports a measurement the meta records", () => {
    const name = "catalog/actions/all-selects";
    const html = reference(name).replace('"rects":[{', '"rects":[{"moved":1,');
    expect(check(name, html).drifted.map((d) => d.changes)).toEqual([["meta: rects"]]);
  });

  it("reports an element that closes later, around the space after it", () => {
    const name = "catalog/actions/all-selects";
    // The timestamp's span ends after the space that follows it: the same elements and text,
    // nested differently.
    const before = reference(name);
    const at = before.indexOf("</span></span> </div>");
    const html = `${before.slice(0, at)}</span> </span></div>${before.slice(at + 21)}`;
    expect(at).toBeGreaterThan(0);
    expect(check(name, html).drifted.map((d) => d.name)).toEqual([name]);
  });

  it("reports a target and its placeholder rule moving to another element", () => {
    const name = "catalog/actions/all-selects";
    // field-1 is the first select's input, data-ref 3; its wrapper is the element around it.
    const html = reference(name)
      .replace(/(<input [^>]*?) data-ref="3"/, "$1")
      .replace(FIRST_SELECT_WRAPPER, '$& data-ref="3"');
    expect(html).not.toBe(reference(name));
    expect(check(name, html).drifted.map((d) => d.name)).toEqual([name]);
  });

  it("still reports what moves pixels: a narrower app name", () => {
    const name = "catalog/actions/all-selects";
    const html = addRef(
      reference(name)
        .replaceAll('"_r_0_-block_kit_builder-actionId', '"block_kit_builder-actionId')
        .replace("flex-basis:62.0625px", "flex-basis:61.859375px"),
      3,
      /<div [^>]*?data-qa="block_kit_builder-actionId-0-bKo12-wrapper"/,
    );
    expect(check(name, html).drifted).toEqual([
      {
        name,
        captured: realLock[name]!.captured,
        changes: [
          "1 of 67 nodes differ",
          "<span.p-bkb_preview__app_name> style flex-basis: 62.0625px -> 61.859375px",
        ],
      },
    ]);
  });
});

describe("describeChanges", () => {
  it("names changed text and meta fields", () => {
    const a =
      '<script type="application/json" id="sbk-reference-meta">{"height":40}</script><b>Hi</b>';
    const b =
      '<script type="application/json" id="sbk-reference-meta">{"height":42}</script><b>Hey</b>';
    expect(describeChanges(a, b)).toEqual([
      "1 of 2 nodes differ",
      'text "Hi" -> "Hey"',
      "meta: height",
    ]);
  });
});

const result = (name: string, percent: number, findings: string[] = []): Result => ({
  name,
  reference: { width: 500, height: 100 },
  actual: { width: 500, height: 100 },
  mismatch: percent * 500,
  ratio: percent / 100,
  text: { matched: 0, findings, differences: [], missing: [], extra: [], motion: [] },
});

describe("pixelChanges", () => {
  it("lists a fixture whose mismatch moves more than 0.1 point either way", () => {
    const moved = pixelChanges(
      [result("a", 0.5), result("b", 0.5), result("c", 0.5), result("d", 0.5)],
      [result("a", 0.6), result("b", 0.61), result("c", 0.39), result("d", 0.55)],
    );
    expect(moved).toEqual([
      { name: "b", before: 0.5, after: 0.61, gained: [] },
      { name: "c", before: 0.5, after: 0.39, gained: [] },
    ]);
  });

  it("lists a fixture that gains text findings, not one that loses them", () => {
    const moved = pixelChanges(
      [result("a", 0.5, ["x|Hi|0"]), result("b", 0.5, ["x|Hi|0", "y|Hi|0"])],
      [result("a", 0.5, ["x|Hi|0", "width|Hello|0"]), result("b", 0.5, ["x|Hi|0"])],
    );
    expect(moved).toEqual([{ name: "a", before: 0.5, after: 0.5, gained: ["width|Hello|0"] }]);
  });

  it("scores a submitted modal by its text alone", () => {
    const name = "extra/modal/required@submit-errors";
    expect(pixelChanges([result(name, 1)], [result(name, 9)])).toEqual([]);
  });

  // compare.ts records a fixture it couldn't render, with the playground gone, as an error and
  // goes on: such a reference has no pixels to compare, so it can't count as markup only.
  it("lists a fixture that fails to render on both sides", () => {
    const failed = {
      name: "a",
      reference: { width: 0, height: 0 },
      error: "Target page, context or browser has been closed",
    };
    expect(pixelChanges([failed], [failed])).toEqual([
      { name: "a", gained: [], error: failed.error },
    ]);
  });

  it("lists a fixture that renders on one side only", () => {
    const failed = { name: "a", reference: { width: 0, height: 0 }, error: "timeout" };
    expect(pixelChanges([result("a", 0.5)], [failed])).toEqual([
      { name: "a", before: 0.5, gained: [], error: "timeout" },
    ]);
  });
});

describe("withPixels", () => {
  const report: DriftReport = {
    unchanged: [],
    drifted: [
      { name: "demo/moved", captured: "2026-10-01", changes: ["meta: rects"] },
      { name: "demo/still", captured: "2026-10-01", changes: ["meta: motion"] },
    ],
    payloadChanged: [],
    new: [],
    skipped: [],
    notCaptured: [],
  };
  const checked = withPixels(report, [
    { name: "demo/moved", before: 0.5, after: 0.75, gained: ["width|Hello|0"] },
  ]);

  it("lists only what moves pixels as drifted, and counts the rest", () => {
    expect(formatText(checked)).toBe(
      [
        "drifted   demo/moved (captured 2026-10-01): 0.50% -> 0.75%, new text finding width|Hello|0",
        "          meta: rects",
        "0 unchanged, 1 drifted, 1 drifted in markup only, 0 captured from another payload, 0 new, 0 skipped, 0 not captured",
        "",
      ].join("\n"),
    );
  });

  it("says how many references weren't compared because one side failed to render", () => {
    const failed = withPixels(report, [{ name: "demo/moved", gained: [], error: "not compared" }]);
    expect(formatText(failed)).toContain(
      "failed    1 drifted reference failed to render or wasn't compared: its pixels are unknown, so it counts as drifted",
    );
  });

  it("puts what moves pixels on the issue's checklist", () => {
    const markdown = formatMarkdown(checked);
    expect(markdown).toContain(
      "- [ ] `demo/moved` (captured 2026-10-01): 0.50% -> 0.75%, new text finding width|Hello|0; meta: rects",
    );
    expect(markdown).not.toContain("- [ ] `demo/still`");
    expect(markdown).toContain("Drifted in markup only (1)");
  });

  it("lists a reference it couldn't compare in its own section, off the checklist", () => {
    const failed = withPixels(report, [{ name: "demo/moved", gained: [], error: "not compared" }]);
    const markdown = formatMarkdown(failed);
    expect(markdown).not.toContain("- [ ] `demo/moved`");
    expect(markdown).toContain(
      "## Not compared: pixels unknown, never imported (1)\n\n- `demo/moved` (captured 2026-10-01): one side failed to render: not compared; meta: rects",
    );
  });
});

describe("a report with captures the run left out", () => {
  const report: DriftReport = {
    unchanged: ["demo/section"],
    drifted: [],
    payloadChanged: [],
    new: [],
    leftOut: [
      { name: "demo/section@card+dark", why: "captured with a probe's other snapshots" },
      { name: "demo/workflow", why: "Block Kit Builder refuses it" },
    ],
    skipped: [],
    notCaptured: [],
  };

  it("names and counts them on stdout", () => {
    expect(formatText(report)).toBe(
      "left out  demo/section@card+dark: captured with a probe's other snapshots\n" +
        "left out  demo/workflow: Block Kit Builder refuses it\n" +
        "1 unchanged, 0 drifted, 0 captured from another payload, 0 new, 2 left out, 0 skipped, 0 not captured\n",
    );
  });

  it("lists them with their reasons in the Markdown report", () => {
    expect(formatMarkdown(report)).toContain(
      "## Left out: name one in full to capture it (2)\n\n- `demo/section@card+dark`: captured with a probe's other snapshots\n- `demo/workflow`: Block Kit Builder refuses it\n",
    );
  });
});

describe("pixelResults", () => {
  it("keeps a drifted reference that either comparison left out, and only drifted ones", () => {
    const stored = [result("demo/a", 0.5), result("demo/b", 0.5), result("demo/open", 0.5)];
    const fresh = [result("demo/a", 0.5), result("demo/open", 9)];
    expect(pixelResults(["demo/a", "demo/b", "demo/c"], stored, fresh)).toEqual([
      { name: "demo/b", gained: [], error: "not compared" },
      { name: "demo/c", gained: [], error: "not compared" },
    ]);
  });
});

describe("pixelSides", () => {
  it("gives each side the drifted references and the @open list a @pick reads", () => {
    const stored = new Map([
      ["demo/select@pick", "committed pick"],
      ["demo/select@open", "committed open"],
      ["demo/select@open+dark", "committed open dark"],
      ["demo/section", "committed section"],
    ]);
    const fresh = new Map([["demo/select@pick", "captured pick"]]);
    expect(pixelSides(["demo/select@pick"], stored, fresh)).toEqual({
      committed: new Map([
        ["demo/select@pick", "committed pick"],
        ["demo/select@open", "committed open"],
      ]),
      // The capture left the list out: the committed one stands in for it on both sides.
      captured: new Map([
        ["demo/select@pick", "captured pick"],
        ["demo/select@open", "committed open"],
      ]),
    });
  });
});

describe("formatMarkdown", () => {
  it("lists what drifted as a checklist for an issue", () => {
    const report = run({ "demo/section": snapshot(payload, "padding:6px") });
    expect(formatMarkdown(report)).toContain(
      "- [ ] `demo/section` (captured 2026-10-01): 1 of 6 nodes differ; <div.p-block> style padding: 4px -> 6px",
    );
  });
});

describe("drift.ts", () => {
  // Starts the CLI, which reads every reference and fixture: a quarter of a second alone, but past
  // the 5s default while Turbo runs every workspace's tests at once (CI on #328).
  it("compares a capture file with the committed references without writing to fixtures/", async () => {
    const [name, html] = [...(await readReferences())][0]!;
    const dir = await mkdtemp(join(tmpdir(), "drift-"));
    try {
      const file = join(dir, "capture.json");
      await Bun.write(file, JSON.stringify({ references: { [name]: html } }));
      const report = join(dir, "report.md");
      const before = await listing();
      const lockBefore = await stat(lockPath(FIXTURES, name));
      const proc = Bun.spawn(
        ["bun", resolve(import.meta.dir, "drift.ts"), file, `--report=${report}`],
        { stdout: "pipe", stderr: "pipe" },
      );
      const out = await new Response(proc.stdout).text();
      expect(await proc.exited).toBe(0);
      expect(out).toContain("1 unchanged");
      expect(await Bun.file(report).text()).toContain("1 unchanged");
      expect(await listing()).toEqual(before);
      expect((await stat(lockPath(FIXTURES, name))).mtimeMs).toBe(lockBefore.mtimeMs);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 30_000);
});

async function listing() {
  return (await readdir(FIXTURES, { recursive: true })).toSorted();
}

describe("checkPixels", () => {
  /** A playground that is this checkout's, as checkPlayground asks. */
  const playground = () =>
    Bun.serve({
      port: 0,
      fetch: () => Response.json({ playground: join(ROOT, "apps/playground") }),
    });
  const sides = {
    drifted: ["demo/a"],
    committed: new Map([["demo/a", "<committed>"]]),
    captured: new Map([["demo/a", "<captured>"]]),
  };
  /** The value of compare.ts's `--<name>=` argument. */
  const arg = (args: string[], name: string) =>
    args.find((a) => a.startsWith(`--${name}=`))!.slice(name.length + 3);

  it("renders both sides and returns what moves between them", async () => {
    const server = playground();
    const work = await mkdtemp(join(tmpdir(), "pixels-"));
    try {
      const changes = await checkPixels({
        ...sides,
        work,
        base: `http://localhost:${server.port}`,
        compare: async (args) => {
          const side = arg(args, "references").includes("/captured/") ? 2 : 0.5;
          await Bun.write(
            join(arg(args, "out"), "report.json"),
            JSON.stringify([result("demo/a", side)]),
          );
          return 0;
        },
      });
      expect(changes).toEqual([{ name: "demo/a", before: 0.5, after: 2, gained: [] }]);
    } finally {
      server.stop(true);
      await rm(work, { recursive: true, force: true });
    }
  });

  // compare.ts exits 1 when its browser crashed or hung, with a report of everything else.
  it("keeps the report of a slice whose browser broke twice, and counts what it broke on as drifted", async () => {
    const server = playground();
    const work = await mkdtemp(join(tmpdir(), "pixels-"));
    try {
      const changes = await checkPixels({
        ...sides,
        work,
        base: `http://localhost:${server.port}`,
        compare: async (args) => {
          const broke = arg(args, "references").includes("/captured/");
          const row = { ...result("demo/a", 0.5), ...(broke && { error: "the browser crashed" }) };
          await Bun.write(join(arg(args, "out"), "report.json"), JSON.stringify([row]));
          return broke ? 1 : 0;
        },
      });
      expect(changes).toMatchObject([{ name: "demo/a", error: expect.any(String) }]);
    } finally {
      server.stop(true);
      await rm(work, { recursive: true, force: true });
    }
  });

  it("lets the other side finish before it throws one side's failure", async () => {
    const server = playground();
    const work = await mkdtemp(join(tmpdir(), "pixels-"));
    let capturedDone = false;
    try {
      const run = checkPixels({
        ...sides,
        work,
        base: `http://localhost:${server.port}`,
        compare: async (args) => {
          if (!arg(args, "references").includes("/captured/")) return 1;
          await Bun.sleep(50);
          await Bun.write(join(arg(args, "out"), "report.json"), JSON.stringify([]));
          capturedDone = true;
          return 0;
        },
      });
      await expect(run).rejects.toThrow(
        "compare.ts failed twice on slice 1 of the committed references",
      );
      await run.catch(() => {});
      expect(capturedDone).toBe(true);
    } finally {
      server.stop(true);
      await rm(work, { recursive: true, force: true });
    }
  });

  it("refuses a playground that isn't this checkout's", async () => {
    const server = Bun.serve({
      port: 0,
      fetch: () => Response.json({ playground: "/elsewhere/apps/playground" }),
    });
    try {
      await expect(
        checkPixels({ ...sides, work: tmpdir(), base: `http://localhost:${server.port}` }),
      ).rejects.toThrow("serves another checkout");
    } finally {
      server.stop(true);
    }
  });
});
