/**
 * Lists the committed references that no longer match what today's Block Kit Builder renders.
 * Reads a capture file like import.ts (the file capture.js downloaded, or JSON from stdin),
 * normalizes and redacts each reference the same way (captured.ts), and compares it with the one
 * in fixtures/, writing nothing there:
 *
 *   bun tools/visual/src/drift.ts ~/Downloads/block-kit-refs-<session>.json [--prefix=catalog/]
 *     [--report=drift.md] [--exit-zero] [--pixels [--base=http://localhost:5180] [--work=<dir>]]
 *
 * Each captured reference is `unchanged`, `drifted` (the Builder renders it differently now: recapture
 * it with import.ts), `new` (nothing committed yet), or captured from another payload than the one
 * the lock records, which is a fixture change rather than Builder drift. Committed references under
 * `--prefix` (all of them without one) that the capture left out are listed too. Exits 1 when
 * anything drifted or was captured from another payload, unless `--exit-zero`. `--report` writes the
 * list as Markdown for an issue. The summaries come from the normalized, redacted HTML, so they
 * show nothing import.ts wouldn't commit.
 *
 * References are compared as rendering.ts reads them: generated ids, hashed marker attributes,
 * attribute and class order, font file names and data-ref numbering, which change from capture to
 * capture without moving a pixel, are left out.
 *
 * `--pixels` then renders ours against the committed and the captured reference of each drifted
 * one with compare.ts (the playground must be running) and keeps as drifted only those whose
 * mismatch moves more than 0.1 point, that gain a text-run finding, that fail to render on
 * either side or whose Lato generation changes (ours is drawn with the package's Lato only against
 * a Lato 3 reference); the rest are listed as drifted in markup only, counted on stdout and named in
 * `--report`. A reference it couldn't compare, even on a second try, makes it exit 2, also with
 * `--exit-zero`. It writes the references and comparisons under `--work` (test-results/drift), in
 * `committed/` and `captured/`, never in fixtures/.
 */
import { percent, type Result, scoresPixels, TOLERANCE } from "./baseline";
import { type Skipped, prepareReferences, readCaptureFile } from "./captured";
import { hashPayload, type Lock, readLock, readPayloads, readReferences } from "./lock";
import { FontPools } from "./fontFaces";
import { readMeta } from "./meta";
import { checkPlayground } from "./playground";
import type { Subprocess } from "bun";
import type { CaptureFile } from "./recordings";
import { readRedactions } from "./redact";
import { option, PLAYGROUND, positional } from "./args";
import { dirname, join, resolve } from "node:path";
import { mkdir, rm } from "node:fs/promises";
import { brotliCompressSync, constants } from "node:zlib";
import { parseReferenceName } from "./names";
import { ROOT } from "./paths";
import { referencePath } from "./referenceFile";
import { rendering, sameRendering } from "./rendering";

export interface Drifted {
  name: string;
  /** Day the committed reference was captured. */
  captured: string;
  /** What differs, most telling first. */
  changes: string[];
  /** How our comparison with it moves, when `--pixels` checked. */
  pixels?: PixelChange;
  /**
   * The Lato generations it moved between (`Lato 2 -> Lato 3`). compare.ts draws ours with the
   * package's own Lato only against a Lato 3 reference (fontFaces.ts), so such a change moves
   * what our rendering is checked with even when no comparison moves: `--pixels` keeps it drifted.
   */
  font?: string;
}

export interface PayloadChanged {
  name: string;
  captured: string;
}

export interface DriftReport {
  unchanged: string[];
  drifted: Drifted[];
  payloadChanged: PayloadChanged[];
  new: string[];
  skipped: Skipped[];
  notCaptured: string[];
  /**
   * With `--pixels`: what drifted in markup but moves no comparison with our rendering past the
   * tolerance; `drifted` then holds only what does.
   */
  markupOnly?: string[];
}

function meta(html: string): Record<string, unknown> | undefined {
  try {
    return readMeta(html);
  } catch {
    return undefined;
  }
}

/** Whether the snapshot shows the payload `hash` records; capture.js wraps a bare block array. */
function capturedFrom(html: string, hash: string): boolean | undefined {
  const payload = meta(html)?.payload;
  if (payload === undefined) return undefined;
  const candidates: unknown[] = [payload];
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const keys = Object.keys(payload);
    if (keys.length === 1 && keys[0] === "blocks")
      candidates.push((payload as { blocks: unknown }).blocks);
  }
  return candidates.some((c) => hashPayload(c) === hash);
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

export function compareCapture(options: {
  capture: CaptureFile;
  lock: Lock;
  references: Map<string, string>;
  payloads: Map<string, unknown>;
  redactions: Record<string, string>;
  prefixes?: string[];
}): DriftReport {
  const { capture, lock, references, payloads, redactions, prefixes = [] } = options;
  const { prepared, skipped } = prepareReferences(capture.references, payloads, redactions);
  // Which Lato compare.ts draws a reference with that recorded none depends on every snapshot.
  const pools = new FontPools();
  for (const html of references.values()) pools.add(html);
  for (const { normalized } of prepared) pools.add(normalized);
  const report: DriftReport = {
    unchanged: [],
    drifted: [],
    payloadChanged: [],
    new: [],
    skipped,
    notCaptured: [],
  };
  for (const { name, normalized, payload } of prepared) {
    const committed = references.get(name);
    if (committed === undefined) {
      report.new.push(name);
      continue;
    }
    const entry = lock[name];
    const captured = entry?.captured ?? "unknown";
    if (capturedFrom(normalized, entry?.payload ?? hashPayload(payload)) === false) {
      report.payloadChanged.push({ name, captured });
    } else if (sameRendering(committed, normalized)) {
      report.unchanged.push(name);
    } else {
      const font = latoChange(committed, normalized, pools);
      report.drifted.push({
        name,
        captured,
        changes: describeChanges(committed, normalized),
        ...(font !== undefined && { font }),
      });
    }
  }
  const seen = new Set(Object.keys(capture.references));
  const wanted = (name: string) =>
    prefixes.length === 0 || prefixes.some((prefix) => name.startsWith(prefix));
  return {
    ...report,
    unchanged: report.unchanged.toSorted(),
    drifted: report.drifted.toSorted(byName),
    payloadChanged: report.payloadChanged.toSorted(byName),
    new: report.new.toSorted(),
    notCaptured: [...references.keys()].filter((n) => wanted(n) && !seen.has(n)).toSorted(),
  };
}

/**
 * The Lato generations a reference's faces come from, as `2`, `3` or `2+3`. One that recorded no
 * Lato is drawn with the generation of its capture day (FontPools.generationFor).
 */
function latoGenerations(html: string, pools: FontPools): string | undefined {
  const found = new Set(
    rendering(html).fontFaces.flatMap((f) => /\(Lato (\d+)\)$/.exec(f)?.[1] ?? []),
  );
  if (found.size > 0) return [...found].toSorted().join("+");
  return pools.generationFor(html)?.toString();
}

/** `Lato 2 -> Lato 3` when the two references draw Lato from different generations. */
export function latoChange(before: string, after: string, pools: FontPools): string | undefined {
  const a = latoGenerations(before, pools);
  const b = latoGenerations(after, pools);
  if (a === undefined || b === undefined || a === b) return undefined;
  return `Lato ${a} -> Lato ${b}`;
}

/** Elements (by their opening tag) and non-blank text, as rendering.ts compares them. */
const opening = (nodes: string[]) =>
  nodes.filter((node) => !node.startsWith("</") && node.trim() !== "");

const clip = (text: string, max = 60) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

function attributes(tag: string): Map<string, string> {
  const attrs = new Map<string, string>();
  for (const [, key, value] of tag.matchAll(/\s([\w:-]+)(?:="([^"]*)")?/g)) {
    attrs.set(key!, value ?? "");
  }
  return attrs;
}

function tagName(tag: string): string {
  return /^<([\w-]+)/.exec(tag)?.[1]?.toLowerCase() ?? "?";
}

/** `<div.p-block>`: the tag and its first class, or its data-qa. */
function label(tag: string): string {
  const attrs = attributes(tag);
  const cls = attrs.get("class")?.split(/\s+/)[0];
  const qa = attrs.get("data-qa");
  return `<${tagName(tag)}${cls ? `.${cls}` : qa ? `[data-qa=${qa}]` : ""}>`;
}

function declarations(style: string): Map<string, string> {
  const decls = new Map<string, string>();
  for (const part of style.split(";")) {
    const colon = part.indexOf(":");
    if (colon > 0) decls.set(part.slice(0, colon).trim(), part.slice(colon + 1).trim());
  }
  return decls;
}

function changedKeys(a: Map<string, string>, b: Map<string, string>): string[] {
  return [...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k));
}

const show = (node: string | undefined) =>
  node === undefined
    ? "(nothing)"
    : node.startsWith("<")
      ? label(node)
      : JSON.stringify(clip(node.trim()));

function describeNode(before: string | undefined, after: string | undefined): string {
  if (before?.startsWith("<") && after?.startsWith("<") && tagName(before) === tagName(after)) {
    const a = attributes(before);
    const b = attributes(after);
    const parts: string[] = [];
    for (const key of changedKeys(a, b)) {
      if (key === "style") {
        const sa = declarations(a.get(key) ?? "");
        const sb = declarations(b.get(key) ?? "");
        for (const prop of changedKeys(sa, sb).slice(0, 2)) {
          parts.push(
            `style ${prop}: ${clip(sa.get(prop) ?? "(none)")} -> ${clip(sb.get(prop) ?? "(none)")}`,
          );
        }
      } else {
        parts.push(
          `${key} ${JSON.stringify(clip(a.get(key) ?? ""))} -> ${JSON.stringify(clip(b.get(key) ?? ""))}`,
        );
      }
      if (parts.length >= 2) break;
    }
    return `${label(before)} ${parts.join(", ")}`;
  }
  if (
    before !== undefined &&
    after !== undefined &&
    !before.startsWith("<") &&
    !after.startsWith("<")
  ) {
    return `text ${show(before)} -> ${show(after)}`;
  }
  return `${show(before)} -> ${show(after)}`;
}

/**
 * A short account of how two normalized references differ, leaving out what rendering.ts ignores:
 * how many nodes between the first and the last difference, the first one, the font families and
 * weights gained or lost, and which measurements in the meta script changed.
 */
export function describeChanges(before: string, after: string): string[] {
  const ra = rendering(before);
  const rb = rendering(after);
  const a = opening(ra.nodes);
  const b = opening(rb.nodes);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++;
  const changes: string[] = [];
  const changed = Math.max(a.length, b.length) - start - end;
  if (changed > 0) {
    changes.push(`${changed} of ${b.length} nodes differ`);
    changes.push(describeNode(a[start], b[start]));
  }
  const faces = [
    ...rb.fontFaces.filter((f) => !ra.fontFaces.includes(f)).map((f) => `+ ${f}`),
    ...ra.fontFaces.filter((f) => !rb.fontFaces.includes(f)).map((f) => `- ${f}`),
  ];
  if (faces.length > 0) changes.push(`font faces: ${faces.join(", ")}`);
  const ma = ra.meta;
  const mb = rb.meta;
  const keys = [...new Set([...Object.keys(ma), ...Object.keys(mb)])]
    .filter((k) => JSON.stringify(ma[k]) !== JSON.stringify(mb[k]))
    .toSorted();
  if (keys.length > 0) changes.push(`meta: ${keys.join(", ")}`);
  if (changes.length === 0) changes.push("markup differs");
  return changes;
}

export interface PixelChange {
  name: string;
  /** Our mismatch against the committed reference, in percent. */
  before: number;
  /** Our mismatch against the captured one, in percent. */
  after: number;
  /** Text-run findings against the captured reference that the committed one doesn't have. */
  gained: string[];
  /** Why one side failed to render. */
  error?: string;
}

/**
 * The fixtures whose comparison with our rendering moves when the captured reference replaces the
 * committed one: by more than TOLERANCE points (a submitted modal's pixels aren't scored), with a
 * text-run finding the committed reference doesn't give, or failing to render on either side. `committed`
 * and `captured` are compare.ts results; a fixture missing from either side is left out.
 */
export function pixelChanges(
  committed: readonly Result[],
  captured: readonly Result[],
  tolerance = TOLERANCE,
): PixelChange[] {
  const before = new Map(committed.map((r) => [r.name, r]));
  const changes: PixelChange[] = [];
  for (const after of captured) {
    const was = before.get(after.name);
    if (!was) continue;
    const known = new Set(was.text?.findings ?? []);
    const gained = (after.text?.findings ?? []).filter((f) => !known.has(f));
    const moved =
      scoresPixels(after.name) &&
      Math.round(Math.abs(percent(after) - percent(was)) * 100) / 100 > tolerance;
    // A side that failed to render has no pixels to compare: its reference can't be markup only.
    const error = after.error ?? was.error;
    if (!moved && gained.length === 0 && error === undefined) continue;
    changes.push({
      name: after.name,
      before: percent(was),
      after: percent(after),
      gained,
      ...(error !== undefined && { error }),
    });
  }
  return changes.toSorted(byName);
}

/**
 * What moves among the drifted references, from both sides' compare.ts results (pixelChanges). A
 * drifted reference either side left out counts as moved, `not compared`; the `@open` references
 * compared only for a `@pick` are left out.
 */
export function pixelResults(
  drifted: readonly string[],
  committed: readonly Result[],
  captured: readonly Result[],
): PixelChange[] {
  const wanted = new Set(drifted);
  const changes = pixelChanges(committed, captured).filter((c) => wanted.has(c.name));
  const before = new Set(committed.map((r) => r.name));
  const after = new Set(captured.map((r) => r.name));
  for (const name of drifted) {
    if (before.has(name) && after.has(name)) continue;
    changes.push({ name, before: 100, after: 100, gained: [], error: "not compared" });
  }
  return changes.toSorted(byName);
}

/**
 * The report with `drifted` split by `changes`: what moves pixels, and what only changed markup.
 * A reference whose Lato generation changed stays drifted either way: ours is drawn with other
 * files against it (Drifted.font).
 */
export function withPixels(report: DriftReport, changes: readonly PixelChange[]): DriftReport {
  const moved = new Map(changes.map((c) => [c.name, c]));
  const kept = (d: Drifted) => moved.has(d.name) || d.font !== undefined;
  return {
    ...report,
    drifted: report.drifted.filter(kept).map((d) => {
      const pixels = moved.get(d.name);
      return pixels ? { ...d, pixels } : d;
    }),
    markupOnly: report.drifted.filter((d) => !kept(d)).map((d) => d.name),
  };
}

/** `0.50% -> 0.75%, new text finding width|Hello|0`. */
function describePixels({ before, after, gained, error }: PixelChange): string {
  const parts = [`${before.toFixed(2)}% -> ${after.toFixed(2)}%`];
  if (error) parts.push(`one side failed to render: ${clip(error)}`);
  if (gained.length > 0) {
    const shown = gained.slice(0, 3).join(", ");
    const more = gained.length > 3 ? ` and ${gained.length - 3} more` : "";
    parts.push(`new text finding${gained.length > 1 ? "s" : ""} ${shown}${more}`);
  }
  return parts.join(", ");
}

/** What a font change means for our rendering, for the report. */
const describeFont = (font: string) =>
  `${font}, which ours is drawn with only against a Lato 3 reference`;

const headline = ({ name, captured, pixels, font }: Drifted) => {
  const parts = [
    ...(pixels ? [describePixels(pixels)] : []),
    ...(font ? [describeFont(font)] : []),
  ];
  return `${name} (captured ${captured})${parts.length > 0 ? `: ${parts.join(", ")}` : ""}`;
};

function summary(report: DriftReport): string {
  return [
    `${report.unchanged.length} unchanged`,
    `${report.drifted.length} drifted`,
    ...(report.markupOnly ? [`${report.markupOnly.length} drifted in markup only`] : []),
    `${report.payloadChanged.length} captured from another payload`,
    `${report.new.length} new`,
    `${report.skipped.length} skipped`,
    `${report.notCaptured.length} not captured`,
  ].join(", ");
}

export function formatText(report: DriftReport): string {
  const lines: string[] = [];
  for (const drifted of report.drifted) {
    lines.push(`drifted   ${headline(drifted)}`);
    for (const change of drifted.changes) lines.push(`          ${change}`);
  }
  const failed = report.drifted.filter((d) => d.pixels?.error !== undefined).length;
  if (failed > 0)
    lines.push(
      failed === 1
        ? "failed    1 drifted reference failed to render or wasn't compared: its pixels are unknown, so it counts as drifted"
        : `failed    ${failed} drifted references failed to render or weren't compared: their pixels are unknown, so they count as drifted`,
    );
  for (const { name, captured } of report.payloadChanged) {
    lines.push(
      `payload   ${name}: captured from another payload than the ${captured} reference (a fixture change or an old bundle, not Builder drift)`,
    );
  }
  for (const name of report.new) lines.push(`new       ${name}`);
  for (const { message } of report.skipped)
    lines.push(`skipped   ${message.replace(/^skipping /, "")}`);
  const shown = report.notCaptured.slice(0, 20);
  for (const name of shown) lines.push(`missing   ${name}`);
  if (report.notCaptured.length > shown.length)
    lines.push(`missing   … and ${report.notCaptured.length - shown.length} more`);
  lines.push(summary(report));
  return `${lines.join("\n")}\n`;
}

/** A drifted reference's line in the Markdown report. */
const line = ({ name, captured, changes, pixels, font }: Drifted) =>
  `\`${name}\` (captured ${captured}): ${[...(pixels ? [describePixels(pixels)] : []), ...(font ? [describeFont(font)] : []), ...changes].join("; ")}`;
/** Whether the pixel check compared a drifted reference (always, without one). */
const compared = (d: Drifted) => d.pixels?.error === undefined;

/** The report as an issue body: what drifted as a checklist to recapture. */
export function formatMarkdown(report: DriftReport): string {
  const out = [`Block Kit Builder drift check: ${summary(report)}.`, ""];
  const section = (title: string, items: string[]) => {
    if (items.length === 0) return;
    out.push(`## ${title} (${items.length})`, "", ...items, "");
  };
  section(
    "Drifted: recapture with import.ts",
    report.drifted.filter(compared).map((d) => `- [ ] ${line(d)}`),
  );
  section(
    "Not compared: pixels unknown, never imported",
    report.drifted.filter((d) => !compared(d)).map((d) => `- ${line(d)}`),
  );
  section(
    "Captured from another payload than the lock records",
    report.payloadChanged.map(({ name, captured }) => `- \`${name}\` (captured ${captured})`),
  );
  section(
    "New: no committed reference",
    report.new.map((name) => `- \`${name}\``),
  );
  section(
    "Skipped",
    report.skipped.map(({ message }) => `- ${message}`),
  );
  if (report.markupOnly && report.markupOnly.length > 0) {
    out.push(
      `<details><summary>Drifted in markup only (${report.markupOnly.length}): no comparison moves past ${TOLERANCE} point</summary>`,
      "",
      ...report.markupOnly.map((name) => `- \`${name}\``),
      "",
      "</details>",
      "",
    );
  }
  if (report.notCaptured.length > 0) {
    out.push(
      `<details><summary>Not in this capture (${report.notCaptured.length})</summary>`,
      "",
      ...report.notCaptured.map((name) => `- \`${name}\``),
      "",
      "</details>",
      "",
    );
  }
  return out.join("\n");
}

/** How many references compare.ts renders in one go for `--pixels`, a few minutes' worth. */
const SLICE = 200;

/**
 * The references each side of `--pixels` compares: the drifted ones, and the `@open` reference
 * each `@pick` one reads its list from (compare.ts). A reference the capture left out is the
 * committed one on both sides.
 */
export function pixelSides(
  drifted: readonly string[],
  committed: ReadonlyMap<string, string>,
  captured: ReadonlyMap<string, string>,
): { committed: Map<string, string>; captured: Map<string, string> } {
  const wanted = new Set(drifted);
  for (const name of drifted) {
    const parsed = parseReferenceName(name);
    if (parsed.interaction === "pick") wanted.add(`${parsed.fixture}@open`);
  }
  const side = (own: ReadonlyMap<string, string>) =>
    new Map(
      [...wanted].flatMap((name) => {
        const html = own.get(name) ?? committed.get(name);
        return html === undefined ? [] : [[name, html] as const];
      }),
    );
  return { committed: side(committed), captured: side(captured) };
}

/** The compare.ts processes running now, stopped with this one (runCompare). */
const children = new Set<Subprocess>();
let stopsChildren = false;

/**
 * Runs compare.ts and resolves to its exit code. A TERM sent to this process alone (not to its
 * process group, as Ctrl-C is) stops the compare.ts it started too, rather than leaving them to
 * finish their slice.
 */
function runCompare(args: string[]): Promise<number> {
  if (!stopsChildren) {
    stopsChildren = true;
    process.once("SIGTERM", () => {
      for (const child of children) child.kill();
      process.exit(143);
    });
  }
  const child = Bun.spawn(["bun", resolve(import.meta.dir, "compare.ts"), ...args], {
    stdout: 2,
    stderr: "inherit",
  });
  children.add(child);
  return child.exited.finally(() => children.delete(child));
}

/** Writes a reference where compare.ts --references reads it; any brotli stream loads, so fast. */
async function writeQuickly(dir: string, name: string, html: string): Promise<void> {
  const file = referencePath(dir, name);
  await mkdir(dirname(file), { recursive: true });
  await Bun.write(
    file,
    brotliCompressSync(html, { params: { [constants.BROTLI_PARAM_QUALITY]: 1 } }),
  );
}

/**
 * Renders ours against the committed and the captured references of what drifted, with
 * compare.ts --references, and returns what moves (pixelChanges). Both sides go under `work`
 * (pixelSides), rendered at the same time; fixtures/ is only read. compare.ts runs in slices of SLICE references, each tried
 * twice, so one browser crash costs a slice rather than the run. A drifted reference that either
 * side left out counts as moved. Needs the playground at `base`.
 */
export async function checkPixels(options: {
  drifted: readonly string[];
  committed: Map<string, string>;
  captured: Map<string, string>;
  work: string;
  base: string;
  /** Runs compare.ts with these arguments and resolves to its exit code (tests stand in for it). */
  compare?: (args: string[]) => Promise<number>;
}): Promise<PixelChange[]> {
  const { drifted, committed, captured, work, base, compare: run = runCompare } = options;
  if (drifted.length === 0) return [];
  const refused = await checkPlayground(base);
  if (refused) throw new Error(`--pixels renders ours with the playground: ${refused}`);
  const sides = pixelSides(drifted, committed, captured);
  const results: Record<keyof typeof sides, Result[]> = { committed: [], captured: [] };
  // The two sides render at once, in a browser each: the check takes about half as long.
  const renderSide = async (side: keyof typeof sides) => {
    const dir = join(work, side);
    await rm(dir, { recursive: true, force: true });
    for (const [name, html] of sides[side]) await writeQuickly(join(dir, "references"), name, html);
    const slices = Math.ceil(sides[side].size / SLICE);
    for (let slice = 1; slice <= slices; slice++) {
      const out = join(dir, `visual-${slice}`);
      const compare = [
        `--references=${join(dir, "references")}`,
        `--out=${out}`,
        `--base=${base}`,
        `--shard=${slice}/${slices}`,
      ];
      // An hour of rendering shouldn't end with one crash: a slice whose compare.ts failed, or
      // that recorded a reference it couldn't render (as it does when the browser or the
      // playground goes away and compare.ts carries on), gets a second try. What still fails
      // then stays in the results with its error, and counts as drifted (pixelChanges).
      let sliceResults: Result[] = [];
      for (let attempt = 1; attempt <= 2; attempt++) {
        await rm(out, { recursive: true, force: true });
        const exited = await run(compare);
        if (exited !== 0) {
          if (attempt === 2)
            throw new Error(`compare.ts failed twice on slice ${slice} of the ${side} references`);
          continue;
        }
        sliceResults = await Bun.file(join(out, "report.json")).json();
        if (!sliceResults.some((r) => r.error)) break;
      }
      results[side].push(...sliceResults);
    }
  };
  // Both sides finish before a failure is thrown, so neither leaves compare.ts running.
  const settled = await Promise.allSettled([renderSide("committed"), renderSide("captured")]);
  for (const side of settled) if (side.status === "rejected") throw side.reason;
  return pixelResults(drifted, results.committed, results.captured);
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const flag = (name: string) =>
    args.filter((a) => a.startsWith(`--${name}=`)).map((a) => a.slice(name.length + 3));
  const source = positional(args)[0];
  const [capture, redactions, lock, references, payloads] = await Promise.all([
    readCaptureFile(source),
    readRedactions(),
    readLock(),
    readReferences(),
    readPayloads(),
  ]);
  let report = compareCapture({
    capture,
    lock,
    references,
    payloads,
    redactions,
    prefixes: flag("prefix"),
  });
  if (args.includes("--pixels")) {
    const { prepared } = prepareReferences(capture.references, payloads, redactions);
    const changes = await checkPixels({
      drifted: report.drifted.map((d) => d.name),
      committed: references,
      captured: new Map(prepared.map((p) => [p.name, p.normalized])),
      work: resolve(option(args, "work") ?? join(ROOT, "test-results/drift")),
      base: option(args, "base") ?? PLAYGROUND,
    });
    report = withPixels(report, changes);
  }
  process.stdout.write(formatText(report));
  const file = flag("report")[0];
  if (file) await Bun.write(file, formatMarkdown(report));
  // process.exit would cut off stdout piped into another program.
  const failed = report.drifted.length + report.payloadChanged.length > 0;
  if (failed && !args.includes("--exit-zero")) process.exitCode = 1;
  const unknown = report.drifted.filter((d) => d.pixels?.error !== undefined).length;
  if (unknown > 0) {
    process.stderr.write(
      `--pixels couldn't compare ${unknown} drifted reference(s), even on a second try: the check is incomplete\n`,
    );
    process.exitCode = 2;
  }
}
