/**
 * The Chromium `bun run capture` drives: a persistent profile that keeps the owner's Slack sign-in,
 * the capture scripts injected before Block Kit Builder's own, and a driver that follows
 * `window.sbkCaptureWaiting` with Playwright's trusted pointer and keyboard.
 */
import { join } from "node:path";
import { type BrowserContext, chromium, type Page } from "playwright";
import { describeManual, type Input, kindOf, perform, type Waiting } from "./instructions";
import type { Item } from "./items";
import type { Recorded } from "./resume";
import type { CaptureFile } from "../recordings";
import { readInChunks } from "./export";
import { stallWatch } from "./stall";

export const BUILDER_URL = "https://app.slack.com/block-kit-builder";

/** The Builder's path; Slack also serves it under `/gantry/block-kit-builder`. */
const BUILDER_PATH = /(^|\/)block-kit-builder(\/|$)/;

/**
 * Whether `url` is Block Kit Builder. Anywhere else (sign-in, the workspace picker, SSO, 2FA) the
 * runner neither injects nor navigates, so it never interrupts the owner signing in.
 */
export function isBuilderUrl(url: string): boolean {
  try {
    const { hostname, pathname } = new URL(url);
    return hostname === "app.slack.com" && BUILDER_PATH.test(pathname);
  } catch {
    return false;
  }
}

/**
 * Chromium flags that keep the Builder rendering at full rate while its window is covered or in
 * the background: capture.js waits for frames before every snapshot, and Slack's transitions only
 * advance with them. Playwright already turns some of these off; they're repeated so the run
 * doesn't depend on its defaults.
 */
export const CHROMIUM_ARGS = [
  "--window-size=1440,1000",
  "--disable-backgrounding-occluded-windows",
  "--disable-renderer-backgrounding",
  "--disable-background-timer-throttling",
  "--disable-features=CalculateNativeWinOcclusion,IntensiveWakeUpThrottling",
];

const read = (file: string) => Bun.file(join(import.meta.dir, "..", file)).text();

/**
 * The init script: snapshot.js, capture.js and observe.js on the Builder's window (its CSP blocks
 * eval; the context bypasses CSP and the script runs before the page's own), and the Builder's
 * pane split at half, which a 512px message preview needs (`bkb_layout`, tools/visual/README.md).
 * It also keeps the name of every file the page loads, in `sbkResources`.
 */
export async function initScript(): Promise<string> {
  const [snap, capture, observe] = await Promise.all([
    read("snapshot.js"),
    read("capture.js"),
    read("observe.js"),
  ]);
  return `if (window.top === window && location.hostname === "app.slack.com" && ${BUILDER_PATH}.test(location.pathname)) {
  try {
    const layout = JSON.parse(localStorage.getItem("bkb_layout") || "{}");
    if (layout.codePaneRatio !== 0.5)
      localStorage.setItem("bkb_layout", JSON.stringify({ ...layout, codePaneRatio: 0.5 }));
  } catch {}
  // Slack's telemetry clears the resource timings on some loads; snapshot.js needs the font files.
  window.sbkResources = [];
  new PerformanceObserver((list) => {
    for (const { name } of list.getEntries()) window.sbkResources.push(name);
  }).observe({ type: "resource", buffered: true });
  window.sbkSnap =
${snap}
  window.sbkCapture =
${capture}
  window.sbkObserve =
${observe}
}`;
}

export async function launch(profile: string): Promise<{ context: BrowserContext; page: Page }> {
  const context = await chromium.launchPersistentContext(profile, {
    headless: false,
    viewport: null,
    bypassCSP: true,
    args: CHROMIUM_ARGS,
    // Without the automation switch Slack's sign-in (and Google's) treats it as a normal browser.
    ignoreDefaultArgs: ["--enable-automation"],
  });
  await context.addInitScript({ content: await initScript() });
  const page = context.pages()[0] ?? (await context.newPage());
  return { context, page };
}

/**
 * Where the Builder's editor is when `url` is another Builder page: signed in, Slack opens its
 * templates gallery (`/block-kit-builder/<team>/templates`), which has no JSON editor. The editor
 * is `/block-kit-builder/<team>/builder`, with the payload in the hash (one divider, so the preview
 * renders). Undefined on the editor itself, outside the Builder, or before the team is known.
 */
export function editorUrl(url: string): string | undefined {
  if (!isBuilderUrl(url)) return undefined;
  const { pathname } = new URL(url);
  const team = /block-kit-builder\/(T[A-Z0-9]+)/.exec(pathname)?.[1];
  if (!team || /block-kit-builder\/T[A-Z0-9]+\/builder(\/|$)/.test(pathname)) return undefined;
  const hash = encodeURIComponent(JSON.stringify({ blocks: [{ type: "divider" }] }));
  return `https://app.slack.com/block-kit-builder/${team}/builder#${hash}`;
}

const PREVIEWS = ".p-bkb_preview__message, .p-bkb_preview_modal, .p-bkb_app_home";

/**
 * Opens the Builder and waits until it shows its preview with the scripts in place. The first run
 * has no Slack session and Slack sends the window to its sign-in pages: until the window is back on
 * the Builder (Slack returns there after signing in) the runner only reads the window's URL, so it
 * never reloads, navigates or runs anything in a page the owner is typing into. On the Builder it
 * opens the editor when Slack shows the templates gallery instead. It waits up to `timeout`.
 */
export async function openBuilder(page: Page, timeout: number, log = console.log): Promise<void> {
  await page.goto(BUILDER_URL);
  await waitForBuilder(page, timeout, log);
}

/** Waits for the Builder without touching any page that isn't it (openBuilder). */
export async function waitForBuilder(
  page: Page,
  timeout: number,
  log = console.log,
  poll = 1000,
): Promise<void> {
  const t0 = Date.now();
  let asked = false;
  for (;;) {
    const ready =
      isBuilderUrl(page.url()) &&
      (await page
        .evaluate(
          (selector) =>
            typeof (window as unknown as { sbkCapture?: unknown }).sbkCapture === "function" &&
            !!document.querySelector(".CodeMirror") &&
            !!document.querySelector(selector),
          PREVIEWS,
        )
        .catch(() => false));
    if (ready) return;
    // On the Builder but not its editor (the templates gallery): open the editor.
    const editor = editorUrl(page.url());
    if (editor) await page.goto(editor).catch(() => {});
    if (Date.now() - t0 > timeout)
      throw new Error(`Block Kit Builder didn't open within ${Math.round(timeout / 60_000)} min`);
    if (!asked && !isBuilderUrl(page.url())) {
      log("Sign in to Slack in the Chromium window; the capture starts once the Builder opens.");
      asked = true;
    }
    // A plain timer: page.waitForTimeout would go through the page.
    await Bun.sleep(poll);
  }
}

type Win = Record<string, any>;

/** Restores what earlier runs recorded in the page's IndexedDB and lists it. */
export async function recorded(page: Page): Promise<Recorded> {
  return page.evaluate(async () => {
    const w = window as unknown as Win;
    await w.sbkCapture({ items: [] });
    const out = w.sbkCaptureOutput ?? {};
    return {
      references: Object.keys(out.references ?? {}),
      behaviour: Object.keys(out.behaviour ?? {}),
    };
  });
}

/**
 * Drops what the page recorded for `names` (capture.js's IndexedDB records, `<section>/<name>`, an
 * Actions Preview recording under the name without theme or width) and restores the rest, so an
 * item whose payload changed is captured again rather than exported from the old payload.
 */
export async function forget(page: Page, names: string[]): Promise<void> {
  if (names.length === 0) return;
  const keys = names.flatMap((name) => [
    `references/${name}`,
    `behaviour/${name}`,
    `actions/${name.replace(/\+(mobile|full|dark)/g, "")}`,
  ]);
  await page.evaluate(async (list) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open("sbk-capture");
      request.addEventListener("success", () => resolve(request.result));
      request.addEventListener("error", () => reject(request.error));
    });
    if (db.objectStoreNames.contains("records")) {
      const tx = db.transaction("records", "readwrite");
      for (const key of list) tx.objectStore("records").delete(key);
      await new Promise((resolve, reject) => {
        tx.addEventListener("complete", resolve);
        tx.addEventListener("error", () => reject(tx.error));
      });
    }
    db.close();
    await (window as unknown as Win).sbkCaptureRestore();
  }, keys);
}

export const resetRecorded = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).sbkCaptureReset());

/**
 * Everything the page kept (`window.sbkCaptureOutput`, restored from IndexedDB first), not only
 * what this process captured. Read in slices: a full run is over 100 MB of JSON.
 */
export async function capturedOutput(page: Page): Promise<CaptureFile> {
  const length = await page.evaluate(async () => {
    const w = window as unknown as Win;
    // A run still in progress (Ctrl-C) keeps its window copy; a fresh page restores IndexedDB.
    if (!w.sbkCaptureOutput) await w.sbkCapture({ items: [] });
    w.sbkExportJson = w.sbkCaptureJson() as string;
    return (w.sbkExportJson as string).length;
  });
  try {
    const json = await readInChunks(length, 8_000_000, (from, to) =>
      page.evaluate(([a, b]) => (window as unknown as Win).sbkExportJson.slice(a, b), [from, to]),
    );
    return JSON.parse(json);
  } finally {
    await page.evaluate(() => delete (window as unknown as Win).sbkExportJson).catch(() => {});
  }
}

export function pageInput(page: Page): Input {
  return {
    move: (x, y) => page.mouse.move(x, y, { steps: 4 }),
    // Held as long as a person's click. Pressed and released at once, Slack's select with option
    // groups opens with its first row highlighted one time and with none the next (Block Kit
    // Builder, 23 December 2026: 10 of 40 clicks; held 40ms or longer, 70 of 72).
    click: (x, y) => page.mouse.click(x, y, { delay: 100 }),
    down: () => page.mouse.down(),
    up: () => page.mouse.up(),
    press: (key) => page.keyboard.press(key),
    type: (text) => page.keyboard.type(text, { delay: 30 }),
    wheel: (by) => page.mouse.wheel(0, by),
    front: () => page.bringToFront(),
    wait: (ms) => page.waitForTimeout(ms),
    waiting: (seq) =>
      page.evaluate((s) => {
        const w = window as unknown as Win;
        return w.sbkCaptureWaiting !== undefined && w.sbkCaptureSeq === s;
      }, seq),
  };
}

/** Answers a wait only a person can do; the run fails when nobody is at the terminal. */
export type Manual = (instruction: string) => Promise<void>;

/**
 * Runs capture.js on `items` and follows its instructions until it finishes. Resolves with the
 * error it stopped on, if any. `options` go to capture.js as they are (`substitute`, `timeout`…).
 */
export async function runCapture(
  page: Page,
  items: Item[],
  manual: Manual,
  options: Record<string, unknown> = {},
  /** Give up on a run that has recorded and asked for nothing for this long, in ms (0: never). */
  stallTimeout = 0,
): Promise<string | undefined> {
  // Start the run without awaiting it: it waits on the input this driver gives.
  await page.evaluate(
    ([list, opts]) => {
      const w = window as unknown as Win;
      w.sbkCaptureDone = undefined;
      w.sbkCaptureRun = w
        .sbkCapture({
          items: list,
          snap: w.sbkSnap,
          observe: w.sbkObserve,
          ...opts,
        })
        .then(
          () => (w.sbkCaptureDone = { ok: true }),
          (e: unknown) => (w.sbkCaptureDone = { error: String(e) }),
        );
    },
    [items, options] as const,
  );
  const input = pageInput(page);
  const watch = stallWatch(stallTimeout);
  let seq: number | undefined;
  try {
    for (;;) {
      const next = await page.evaluate(
        (s) => (window as unknown as Win).sbkAwaitInstruction(s, 1000),
        seq,
      );
      if (next.done) break;
      if (next.timeout) {
        // Nothing recorded, asked for or changed for too long: a wait with no deadline.
        const progress = await page.evaluate(() => {
          const w = window as unknown as Win;
          const count = (k: string) => Object.keys(w.sbkCaptureOutput?.[k] ?? {}).length;
          return `recorded=${count("references")}+${count("behaviour")} seq=${w.sbkCaptureSeq ?? 0} waiting=${JSON.stringify(w.sbkCaptureWaiting ?? null)}`;
        });
        const stalled = watch.check(progress, Date.now());
        if (stalled) return stalled;
        // The waits on the window itself set a string without a new number.
        const waiting = await page.evaluate(() => (window as unknown as Win).sbkCaptureWaiting);
        if (typeof waiting === "string" && kindOf(waiting) === "focus")
          await perform(waiting, input);
        continue;
      }
      seq = next.seq;
      const instruction = next.instruction as Waiting & {
        do: string;
        name: string;
      };
      const waiting: Waiting = instruction.do === "manual" ? instruction.name : instruction;
      if (await perform(waiting, input)) continue;
      await manual(describeManual(waiting));
      await page.evaluate(() => ((window as unknown as Win).sbkCaptureReady = true));
    }
    const done = await page.evaluate(async () => {
      const w = window as unknown as Win;
      await w.sbkCaptureRun;
      return w.sbkCaptureDone as { ok?: true; error?: string };
    });
    return done.error;
  } catch (error) {
    // A reload or navigation ends the run with the page's context.
    return String(error);
  }
}
