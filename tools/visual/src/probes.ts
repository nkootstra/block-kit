/**
 * Behaviour probes: what Slack does when a control is driven, step by step, recorded in Block Kit
 * Builder and replayed on our rendering.
 *
 * A probe is `fixtures/<fixture>@<probe>.probe.json`, next to its fixture, written by whoever adds
 * the fixture:
 *
 *   { "steps": [{ "click": "field-1" }, { "key": "ArrowDown" }, { "key": "Enter" }] }
 *
 * - `{ "click": <target> }`, `{ "hover": <target> }`: a control address (`field-1`, targets.ts) or
 *   `{ "role": "option", "name": "Bravo" }`, the element with that role (written down, or by its
 *   tag, IMPLICIT_ROLES: a link, a button) whose text (or aria-label, or an image's alt) is the
 *   name, in the message or an open layer: an option in an open list, a menu item, a link. A link
 *   named "" is Slack's image block, and ours is the image in it.
 * - `{ "press": <target> }`: the mouse button held down on a control through the `snapshot` step that
 *   must come right after it, so the reference shows the control's `:active` look. The pointer then
 *   leaves the control before the button is released, so nothing is clicked.
 * - `{ "key": "ArrowDown" }`: a key press to whatever has focus, with Playwright's names
 *   (`Shift+Tab`, `Space`).
 * - `{ "type": "hello" }`: typed into whatever has focus.
 * - `{ "wait": 300 }`: milliseconds.
 * - `{ "scroll": "scroller-1", "left": "end" }`: scrolls a block that scrolls itself (a carousel, a
 *   data table, a wide table) to `left` and/or `top`, in pixels or `"end"`. Scripted on both sides:
 *   a scroll needs no trusted input. Observations record each scroller's offsets.
 * - `{ "wheel": 280 }`: turns the wheel that many pixels down (up when negative) wherever the pointer
 *   rests, without moving it: over an option after a hover, the list scrolls under the pointer.
 *   Hover again after a `snapshot`: one that holds no hover moves the pointer off the preview.
 * - `{ "leave": true }`: moves the pointer off the preview and off an open list, which stays open.
 * - `{ "snapshot": "open-hover-option-2" }`: captures a reference at that point, named
 *   `<fixture>@<label>` (with the item's theme and width). compare.ts replays the steps before it;
 *   a hover right before it is held through it. This is how a state that takes more than one
 *   interaction (a list opened, then an option hovered) becomes a reference.
 * - `"snapshot": true` also captures a reference named after the probe (`<fixture>@<probe>`) once
 *   the steps are done; compare.ts replays the steps for it. (Block Kit Builder doesn't validate a
 *   modal, so a probe that fills a field wrongly and submits shows no errors.)
 *
 * capture.js runs the steps in the Builder, each with real input, and observes the preview before
 * the first step and after each (observe.js). import.ts writes the recording to
 * `fixtures/<fixture>@<probe>.behaviour.json`, maintainer-owned like the `.actions.json` payload
 * recordings, and the last Actions Preview payload the probe produced, if any, to
 * `<fixture>@<probe>.actions.json`. This file replays a recording's steps on our rendering with
 * Playwright's real pointer and keyboard and lists where our observations differ:
 *
 *   bun tools/visual/src/probes.ts [fixture-prefix...] [--base=http://localhost:5180] [--workers=4]
 *     [--check]
 *
 * With `--check`, which CI runs, it lists only the differences knownBehavior.ts doesn't explain, and
 * fails on them and on an explanation that nothing needs any more.
 *
 * Probes sit next to their fixture, like the payload recordings, because they're as specific to a
 * payload as a recording is: bundle.ts ships them to the Builder with the payload, and the
 * package's payload test reads them from fixtures/ to replay a probe's payload.
 */
import { join } from "node:path";
import { Glob } from "bun";
import type { Browser, ElementHandle, Page } from "playwright";
import { parseInputState } from "./names";
import { findTarget, OURS, ourRoot, parseTarget } from "./targets";
import { numberOption, option, PLAYGROUND, positional } from "./args";
import { type KnownDifference, staleDifferences, unknownDifferences } from "./knownBehavior";
import { launchOptions } from "./launch";
import { FIXTURES } from "./paths";

export type TargetSpec = string | { role: string; name: string };
export type Step =
  | { click: TargetSpec }
  | { hover: TargetSpec }
  | { press: TargetSpec }
  | { key: string }
  | { type: string }
  | { wait: number }
  | { scroll: TargetSpec; left?: number | "end"; top?: number | "end" }
  | { wheel: number }
  | { leave: true }
  | { snapshot: string };

export interface Probe {
  steps: Step[];
  snapshot?: boolean;
  /**
   * Holds Block Kit Builder's blocks.actionsPreview requests until the probe ends, so the spinner
   * an action shows while the app answers stays up to be observed and snapshotted. Ours replays it
   * with a render page whose actions never finish (`?hold`).
   */
  holdActions?: boolean;
}

export interface Observation {
  focus: { target: string | null; role: string | null; name: string; where: string } | null;
  layers: { kind: "popover" | "dialog"; role: string | null; scrollTop: number }[];
  activeOption: string | null;
  /** A tooltip showing, and whether anything is loading; absent in older recordings. */
  tooltip?: string | null;
  busy?: boolean;
  /** Controls that report a state (aria-expanded, -pressed, -current, -selected, -sort, …). */
  controls: Record<string, Record<string, string | boolean | undefined>>;
  /** Slack only: the payload Actions Preview showed after the step, or null. */
  action?: unknown;
}

/** What import.ts writes to `<fixture>@<probe>.behaviour.json`. */
export interface Behaviour {
  steps: Step[];
  /** Before the first step, then after each. @submit-errors records only the result of the click. */
  observations: Observation[];
  /** `@submit-errors` only: whether pressing submit changed the preview. */
  changed?: boolean;
  /** Recorded by a `holdActions` probe: replay it on a render page that holds actions too. */
  holdActions?: boolean;
}

const LABEL = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** Interactions every fixture can have; a snapshot step's label can't reuse one. */
const RESERVED = new Set(["open", "confirm", "dialog", "submit-errors", "scrolled-end"]);

function parseTargetSpec(value: unknown, where: string): TargetSpec {
  if (typeof value === "string") {
    if (!parseTarget(value)) throw new Error(`${where}: "${value}" isn't a control address`);
    return value;
  }
  const spec = value as { role?: unknown; name?: unknown } | null;
  if (
    spec &&
    typeof spec === "object" &&
    typeof spec.role === "string" &&
    typeof spec.name === "string" &&
    Object.keys(spec).length === 2
  )
    return { role: spec.role, name: spec.name };
  throw new Error(`${where}: a target is a control address or { role, name }`);
}

/** Validates a probe file's contents. */
export function parseProbe(value: unknown): Probe {
  const raw = value as { steps?: unknown; snapshot?: unknown; holdActions?: unknown } | null;
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.steps) || raw.steps.length === 0)
    throw new Error("a probe is { steps: [...] } with at least one step");
  for (const key of Object.keys(raw))
    if (!["steps", "snapshot", "holdActions"].includes(key))
      throw new Error(`a probe has no "${key}"`);
  if (raw.snapshot !== undefined && typeof raw.snapshot !== "boolean")
    throw new Error("snapshot is true or false");
  if (raw.holdActions !== undefined && typeof raw.holdActions !== "boolean")
    throw new Error("holdActions is true or false");
  const steps = raw.steps.map((s, i): Step => {
    const step = s as Record<string, unknown>;
    const where = `step ${i + 1}`;
    const keys = step && typeof step === "object" ? Object.keys(step) : [];
    if (keys.includes("scroll")) {
      const offset = (v: unknown) => v === undefined || v === "end" || typeof v === "number";
      const extra = keys.filter((k) => !["scroll", "left", "top"].includes(k));
      if (extra.length > 0 || !offset(step.left) || !offset(step.top) || keys.length < 2)
        throw new Error(`${where}: a scroll takes a target and left or top (pixels or "end")`);
      return {
        scroll: parseTargetSpec(step.scroll, where),
        ...(step.left !== undefined && { left: step.left as number | "end" }),
        ...(step.top !== undefined && { top: step.top as number | "end" }),
      };
    }
    if (keys.length !== 1)
      throw new Error(
        `${where}: one of click, hover, press, key, type, wait, scroll, wheel, leave or snapshot`,
      );
    const [kind] = keys as [string];
    const v = step[kind];
    if (kind === "click") return { click: parseTargetSpec(v, where) };
    if (kind === "hover") return { hover: parseTargetSpec(v, where) };
    if (kind === "press") return { press: parseTargetSpec(v, where) };
    if (kind === "key" && typeof v === "string" && v !== "") return { key: v };
    if (kind === "type" && typeof v === "string") return { type: v };
    if (kind === "wait" && typeof v === "number" && v >= 0 && v <= 10_000) return { wait: v };
    if (kind === "wheel" && typeof v === "number" && Number.isFinite(v) && v !== 0)
      return { wheel: v };
    if (kind === "leave" && v === true) return { leave: true };
    if (kind === "snapshot" && typeof v === "string" && LABEL.test(v)) {
      if (parseInputState(v) || RESERVED.has(v))
        throw new Error(
          `${where}: "${v}" is a generic state's name; name the snapshot after what it shows`,
        );
      return { snapshot: v };
    }
    throw new Error(`${where}: ${kind} ${JSON.stringify(v)} isn't a step`);
  });
  steps.forEach((step, i) => {
    if ("press" in step && !("snapshot" in (steps[i + 1] ?? {})))
      throw new Error(`step ${i + 1}: a press is held for the snapshot step right after it`);
  });
  return {
    steps,
    ...(raw.snapshot === true && { snapshot: true }),
    ...(raw.holdActions === true && { holdActions: true }),
  };
}

/**
 * The references a probe captures: its own name when it ends in a snapshot, and each snapshot
 * step's label, with the steps that lead there.
 */
export function probeSnapshots(probes: Map<string, Probe>): Map<string, Step[]> {
  const out = new Map<string, Step[]>();
  for (const [name, probe] of probes) {
    const fixture = name.split("@")[0]!;
    probe.steps.forEach((step, i) => {
      if ("snapshot" in step) out.set(`${fixture}@${step.snapshot}`, probe.steps.slice(0, i));
    });
    if (probe.snapshot) out.set(name, probe.steps);
  }
  return out;
}

/** The references taken by a `holdActions` probe, which ours renders with its actions held. */
export function heldSnapshots(probes: Map<string, Probe>): Set<string> {
  const out = new Set<string>();
  for (const [name, probe] of probes) {
    if (!probe.holdActions) continue;
    const fixture = name.split("@")[0]!;
    for (const step of probe.steps) if ("snapshot" in step) out.add(`${fixture}@${step.snapshot}`);
    if (probe.snapshot) out.add(name);
  }
  return out;
}

/** Every probe under fixtures/, keyed `<fixture>@<probe>`. */
export async function readProbes(root = FIXTURES): Promise<Map<string, Probe>> {
  const probes = new Map<string, Probe>();
  for await (const path of new Glob("**/*.probe.json").scan(root)) {
    const name = path.replace(/\.probe\.json$/, "");
    try {
      probes.set(name, parseProbe(await Bun.file(join(root, path)).json()));
    } catch (err) {
      throw new Error(`${path}: ${(err as Error).message}`, { cause: err });
    }
  }
  return probes;
}

/**
 * The elements a `{ role }` target can be: the role written down, or the one an element has by its
 * tag. capture.js and the package's payload test carry the same list.
 */
const IMPLICIT_ROLES: Record<string, string> = {
  link: "a[href]",
  button: "button",
  checkbox: 'input[type="checkbox"]',
  radio: 'input[type="radio"]',
  textbox: 'textarea, input:not([type]), input[type="text"]',
  img: "img[alt]",
};

const roleSelector = (role: string) =>
  [`[role="${role}"]`, IMPLICIT_ROLES[role]].filter(Boolean).join(", ");

/**
 * Slack's image block is a link without a text around the image; ours is the image itself
 * (extra/fidelity/image/alt-tooltip).
 */
const isImageBlock = ({ role, name }: { role: string; name: string }) =>
  role === "link" && name === "";

/** In the page: the first visible element with the name, or with any when it is null. */
function findNamed([selector, name]: readonly [string, string | null]): Element | null {
  const nameOf = (el: Element) =>
    (el.getAttribute("aria-label") || el.getAttribute("alt") || el.textContent || "")
      .replace(/\s+/g, " ")
      .trim();
  return (
    [...document.querySelectorAll(selector)].find(
      (el) => el.getClientRects().length > 0 && (name === null || nameOf(el) === name),
    ) ?? null
  );
}

/** Our element for a step's target, on the playground's render page or the interaction harness. */
export async function locate(page: Page, spec: TargetSpec) {
  if (typeof spec === "string") {
    const target = parseTarget(spec)!;
    const find = async (index: number, root: string | null) =>
      (
        await page.evaluateHandle(findTarget, [OURS[target.kind], index, root] as [
          string,
          number,
          string | null,
        ])
      ).asElement();
    const root = ourRoot(target.kind);
    let el = await find(target.index, root);
    // A section accessory's multi-select shows its chips only in its selection dialog.
    if (!el && target.kind === "chip" && !(await find(1, root)))
      el = await find(target.index, null);
    if (!el) throw new Error(`our rendering has no ${spec}`);
    return el;
  }
  // The role and the text, as capture.js matches them in the Builder.
  const handle = await page.evaluateHandle(
    findNamed,
    isImageBlock(spec)
      ? ([".sbk-image__img", null] as const)
      : ([roleSelector(spec.role), spec.name] as const),
  );
  const el = handle.asElement();
  if (!el) throw new Error(`our rendering has no ${spec.role} "${spec.name}"`);
  return el;
}

/**
 * Moves the pointer over the block whose hover toolbar holds `el` when `el` only shows on hover
 * (a chart's or an image's More actions), as the pointer passes over the block on its way in
 * Slack. Leaves anything already shown alone.
 */
export async function reveal(el: ElementHandle<Element>): Promise<void> {
  // The toolbar stays in place but transparent and deaf to the pointer until its host is hovered.
  const host = await el.evaluateHandle((node) => {
    const bar = node.closest(".sbk-hover-actions");
    return bar && getComputedStyle(bar).pointerEvents === "none"
      ? node.closest(".sbk-hover-actions-host")
      : null;
  });
  await host.asElement()?.hover();
}

/** Performs the steps on our rendering with Playwright's real pointer and keyboard. */
export async function runSteps(page: Page, steps: Step[]): Promise<void> {
  for (const [i, step] of steps.entries()) await runStep(page, step, steps[i - 1]);
}

/** Releases a held press off the control, so the browser clicks nothing. */
export async function releasePress(page: Page): Promise<void> {
  await page.mouse.move(0, 0);
  await page.mouse.up();
}

/** Performs one step; `before` is the step it follows, whose press a snapshot ends. */
export async function runStep(page: Page, step: Step, before?: Step): Promise<void> {
  if ("snapshot" in step) {
    if (before && "press" in before) await releasePress(page);
    return;
  }
  if ("wait" in step) await page.waitForTimeout(step.wait);
  else if ("wheel" in step) await page.mouse.wheel(0, step.wheel);
  else if ("leave" in step) await page.mouse.move(0, 0);
  else if ("scroll" in step) {
    const { left, top } = step;
    await (
      await locate(page, step.scroll)
    ).evaluate(
      (el, [l, t]) => {
        const to = (v: number | "end" | undefined, max: number, now: number) =>
          v === undefined ? now : v === "end" ? max : v;
        el.scrollTo({
          left: to(l, el.scrollWidth, el.scrollLeft),
          top: to(t, el.scrollHeight, el.scrollTop),
          behavior: "instant",
        });
      },
      [left, top] as const,
    );
  } else if ("key" in step) await page.keyboard.press(step.key);
  else if ("type" in step) await page.keyboard.type(step.type);
  else {
    const el = await locate(
      page,
      "hover" in step ? step.hover : "press" in step ? step.press : step.click,
    );
    // capture.js brings the control into view as little as it can before pointing at it; Playwright's
    // own scroll goes further (catalog/data-visualization/area-multi-series@menu+mobile).
    await el.evaluate((node) => node.scrollIntoView({ block: "nearest", inline: "nearest" }));
    await reveal(el);
    if ("hover" in step) return el.hover();
    if ("press" in step) {
      await el.hover();
      return page.mouse.down();
    }
    // Playwright waits until an aria-disabled control is enabled again; the Builder got a real press.
    const force = await el.evaluate((node) => node.closest('[aria-disabled="true"]') !== null);
    await el.click({ force });
  }
}

// A bare function expression; the file ends its statement with a semicolon.
const OBSERVE = Bun.file(join(import.meta.dir, "observe.js"))
  .text()
  .then((text) => text.trim().replace(/;$/, ""));

/** observe.js on our side of the page. */
export async function observeOurs(page: Page): Promise<Observation> {
  return page.evaluate(`(${await OBSERVE})(window, { side: "ours" })`) as Promise<Observation>;
}

/**
 * Replays a recording on our rendering: observes before the first step and after each, letting
 * transitions finish as capture.js does.
 */
export async function replay(page: Page, steps: Step[]): Promise<Observation[]> {
  const settle = () => page.waitForTimeout(400);
  const observations = [await observeOurs(page)];
  for (const [i, step] of steps.entries()) {
    await runStep(page, step, steps[i - 1]);
    await settle();
    observations.push(await observeOurs(page));
  }
  return observations;
}

/** A name that stands for a workspace member or channel matches any name. */
const sameName = (slack: string, ours: string) =>
  slack === ours || slack === "<member>" || slack === "<channel>";

/**
 * Where our observations differ from Slack's, one line per difference:
 * `after step 2 (key ArrowDown): focus.role: Slack option, ours combobox`.
 */
export function diffObservations(
  steps: Step[],
  slack: Observation[],
  ours: Observation[],
): string[] {
  const lines: string[] = [];
  // capture.js records @submit-errors only after the submit click.
  const [step] = steps;
  const postSubmitOnly =
    steps.length === 1 &&
    slack.length === 1 &&
    step &&
    "click" in step &&
    step.click === "submit-1";
  slack.forEach((s, index) => {
    const i = postSubmitOnly ? 1 : index;
    const o = ours[i];
    const when =
      i === 0 ? "before the first step" : `after step ${i} (${describeStep(steps[i - 1])})`;
    if (!o) {
      lines.push(`${when}: not observed on ours`);
      return;
    }
    const differ = (what: string, a: unknown, b: unknown) => {
      if (JSON.stringify(a) !== JSON.stringify(b))
        lines.push(`${when}: ${what}: Slack ${show(a)}, ours ${show(b)}`);
    };
    differ("focus.where", s.focus?.where, o.focus?.where);
    differ("focus.target", s.focus?.target, o.focus?.target);
    differ("focus.role", s.focus?.role, asSlack(s.focus?.role, o.focus?.role));
    if (s.focus && o.focus && !sameName(s.focus.name, o.focus.name))
      differ("focus.name", s.focus.name, o.focus.name);
    // Slack draws a tooltip in a popover container that observe.js counts as a layer; ours draws
    // it outside the layers. The tooltip field compares the two, so that layer is left out.
    const slackLayers =
      s.tooltip && !o.layers.some((l) => l.kind === "popover" && !l.role)
        ? s.layers.filter(
            (l, j, all) =>
              !(
                l.kind === "popover" &&
                !l.role &&
                j === all.findLastIndex((m) => m.kind === "popover" && !m.role)
              ),
          )
        : s.layers;
    differ(
      "layers",
      slackLayers.map((l) => `${l.kind}${l.role ? ` ${l.role}` : ""}`),
      o.layers.map((l, j) => {
        const role = asSlack(slackLayers[j]?.role, l.role);
        return `${l.kind}${role ? ` ${role}` : ""}`;
      }),
    );
    slackLayers.forEach((l, j) => {
      const ol = o.layers[j];
      if (ol) differ(`layers.${j}.scrollTop`, l.scrollTop, ol.scrollTop);
    });
    if (!(s.activeOption && o.activeOption && sameName(s.activeOption, o.activeOption)))
      differ("activeOption", s.activeOption, o.activeOption);
    if (s.tooltip !== undefined) differ("tooltip", s.tooltip, o.tooltip);
    if (s.busy !== undefined) differ("busy", s.busy, o.busy);
    for (const address of new Set([...Object.keys(s.controls), ...Object.keys(o.controls)])) {
      const a = s.controls[address] ?? {};
      const b = o.controls[address] ?? {};
      for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
        const [x, y] = [a[key], b[key]];
        if (key === "value" && typeof x === "string" && typeof y === "string" && sameName(x, y))
          continue;
        differ(`${address}.${key}`, a[key], b[key]);
      }
    }
  });
  return lines;
}

/**
 * Slack marks its confirm dialog role "dialog"; ours keeps "alertdialog" on purpose, the role
 * WAI-ARIA gives a dialog that interrupts to ask for confirmation, so it counts as Slack's.
 */
const asSlack = (slack: string | null | undefined, ours: string | null | undefined) =>
  slack === "dialog" && ours === "alertdialog" ? slack : ours;

const show = (v: unknown) => (v === undefined ? "missing" : JSON.stringify(v));

export function describeStep(step: Step | undefined): string {
  if (!step) return "?";
  const target = (t: TargetSpec) => (typeof t === "string" ? t : `${t.role} "${t.name}"`);
  if ("click" in step) return `click ${target(step.click)}`;
  if ("hover" in step) return `hover ${target(step.hover)}`;
  if ("press" in step) return `press ${target(step.press)}`;
  if ("key" in step) return `key ${step.key}`;
  if ("type" in step) return `type ${JSON.stringify(step.type)}`;
  if ("scroll" in step)
    return `scroll ${target(step.scroll)}${step.left !== undefined ? ` left ${step.left}` : ""}${step.top !== undefined ? ` top ${step.top}` : ""}`;
  if ("wheel" in step) return `wheel ${step.wheel}`;
  if ("leave" in step) return "leave";
  if ("snapshot" in step) return `snapshot ${step.snapshot}`;
  return `wait ${step.wait}`;
}

/**
 * The width capture.js records a fixture's behavior at (its `checkWidth`), for ours to be drawn at
 * too: a modal 520px, an attachment and a fixture in `extra/wide` the preview's full 660px, any other
 * message and App Home 512px. A probe is recorded at desktop width only.
 */
export function replayWidth(fixture: string, payload: unknown): number {
  const { type, blocks, attachments } = payload as {
    type?: string;
    blocks?: unknown[];
    attachments?: unknown[];
  };
  if (type === "modal") return 520;
  const attachment = type !== "home" && !blocks && (attachments?.length ?? 0) > 0;
  return attachment || fixture.startsWith("extra/wide/") ? 660 : 512;
}

/** Replays one recording in a page of its own and lists where ours differs from it. */
async function compareRecording(browser: Browser, base: string, name: string): Promise<string[]> {
  const read = (path: string) => Bun.file(join(FIXTURES, path)).json();
  const recording = (await read(`${name}.behaviour.json`)) as Behaviour;
  const fixture = name.split("@")[0]!;
  const url = new URL(base);
  url.searchParams.set("render", fixture);
  url.searchParams.set("width", String(replayWidth(fixture, await read(`${fixture}.json`))));
  if (recording.holdActions) url.searchParams.set("hold", "");
  const page = await browser.newPage({
    viewport: { width: 1200, height: 900 },
    locale: "en-US",
    timezoneId: "UTC",
  });
  try {
    await page.goto(url.href, { waitUntil: "load" });
    await page.waitForSelector("#sbk-render > *");
    // Slack was observed with its images in: until ours are, a modal is lower and can scroll.
    await page.waitForFunction(() => [...document.images].every((img) => img.complete));
    await page.mouse.move(1190, 890);
    const ours = await replay(page, recording.steps);
    return diffObservations(recording.steps, recording.observations, ours);
  } catch (err) {
    return [`replay failed: ${(err as Error).message.split("\n")[0]}`];
  } finally {
    await page.close();
  }
}

if (import.meta.main) {
  const { chromium } = await import("playwright");
  const args = process.argv.slice(2);
  const base = option(args, "base") ?? PLAYGROUND;
  const prefixes = positional(args);
  const names = [...new Glob("**/*.behaviour.json").scanSync(FIXTURES)]
    .map((path) => path.replace(/\.behaviour\.json$/, ""))
    .filter((name) => prefixes.length === 0 || prefixes.some((p) => name.startsWith(p)))
    .sort();
  const browser = await chromium.launch(launchOptions());
  const found = new Map<string, string[]>();
  const queue = [...names];
  // Each recording has a page of its own, and most of a replay is waiting for it to settle.
  await Promise.all(
    Array.from({ length: numberOption(args, "workers", 4) }, async () => {
      for (let name = queue.shift(); name; name = queue.shift())
        found.set(name, await compareRecording(browser, base, name));
    }),
  );
  await browser.close();
  const check = args.includes("--check");
  const used = new Set<KnownDifference>();
  let differing = 0;
  for (const name of names) {
    const all = found.get(name)!;
    const unknown = unknownDifferences(name, all, used);
    const lines = check ? unknown : all;
    if (lines.length > 0) differing++;
    else if (check) continue;
    console.log(`${lines.length === 0 ? "  same " : "  DIFF "} ${name}`);
    for (const line of lines) console.log(`         ${line}`);
  }
  // Only a replay of every recording can tell that an entry has nothing left to explain.
  const stale = check && prefixes.length === 0 ? staleDifferences(used) : [];
  for (const { reason, until } of stale)
    console.log(`  ${until ? "done " : "STALE"}  knownBehavior.ts: ${reason}`);
  console.log(
    `\n${names.length} behaviour recordings, ${differing} behave differently${check ? " in a way knownBehavior.ts doesn't explain" : ""}`,
  );
  if (names.length === 0) throw new Error("No behaviour recording has such a name");
  if (check && (differing > 0 || stale.some((k) => !k.until))) process.exit(1);
}
