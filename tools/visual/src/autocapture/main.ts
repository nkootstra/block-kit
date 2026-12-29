/**
 * Captures references in Block Kit Builder without a person at the keyboard, then checks them
 * against fixtures/ and imports what changed (tools/visual/README.md, "Capture automatically"):
 *
 *   bun run capture message/approval [more prefixes] [--fresh] [--import] [--markup-only]
 *   bun run capture --export
 *
 * It opens Chromium on a git-ignored profile (the first run waits for the owner to sign in to
 * Slack), injects snapshot.js, capture.js and observe.js, runs capture.js over every reference,
 * fixture and probe under the prefixes, and performs each `window.sbkCaptureWaiting` instruction
 * with trusted input. A reload-worthy stop (stylesheet drift, kept state) reloads the Builder and
 * resumes from what the page kept in IndexedDB; so does running the command again after a crash
 * or Ctrl-C. The result (everything the page kept, however the run ended) is written to
 * test-results/capture and checked with drift.ts --pixels, which renders ours against the
 * committed and the captured side of every reference that drifted in markup (the playground must
 * be running; `--markup-only` skips it). Only with `--import` do the references that move pixels,
 * are new or were captured from a changed payload go through import.ts; one the pixel check
 * couldn't compare is listed and kept out. `--export` writes the stored session without capturing.
 */
import { mkdir, rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { prepareReferences } from "../captured";
import {
  checkPixels,
  compareCapture,
  type DriftReport,
  formatMarkdown,
  formatText,
} from "../drift";
import { readLock, readPayloads, readReferences } from "../lock";
import { INTERACTIONS } from "../interactions";
import { ROOT } from "../paths";
import { checkPlayground } from "../playground";
import type { CaptureFile } from "../recordings";
import { readProbes } from "../probes";
import { readRedactions } from "../redact";
import { parseCaptureArgs } from "./args";
import {
  capturedOutput,
  forget,
  launch,
  type Manual,
  openBuilder,
  recorded,
  resetRecorded,
  runCapture,
  waitForBuilder,
} from "./browser";
import { exportFileName, type ExportKind } from "./export";
import {
  collectGiveUps,
  formatGiveUps,
  formatLeftOut,
  summarizeGiveUps,
  writeGiveUps,
} from "./giveups";
import { captureItems, holdForFile, needsPerson, notCapturable } from "./items";
import { importPartners, isEmpty, leftOut, notCompared, selectCaptured, toImport } from "./output";
import { pixelKey, pixelReport, type SavedPixels } from "./pixels";
import { captureLoop } from "./loop";
import { askPerson } from "./person";
import { isCaptured, planRun, type Session } from "./resume";

const args = parseCaptureArgs(process.argv.slice(2));
const OUT = join(ROOT, "test-results/capture");
const SESSION = join(dirname(args.profile), "capture-session.json");
/** What `--unattended` gave up on in the session, by name, so `--export` can report it. */
const GAVE_UP = join(dirname(args.profile), "capture-gave-up.json");
const LOCAL = join(ROOT, "tools/visual/capture.local.json");
/** The session's last pixel check, so `--import` imports what the report listed without rendering it again. */
const PIXELS = join(dirname(args.profile), "capture-pixels.json");
/** How long a reload waits for the Builder: the owner isn't signing in, so it is short. */
const RELOAD_TIMEOUT = 2 * 60_000;
const readJson = async <T>(file: string): Promise<T | undefined> =>
  (await Bun.file(file).exists()) ? ((await Bun.file(file).json()) as T) : undefined;

// The pixel check runs after the capture, which can take hours: a playground that isn't running
// stops the run now rather than then.
if (!args.export && !args.markupOnly) {
  const refused = await checkPlayground(args.base);
  if (refused) {
    console.error(
      `the drift check renders ours with the playground: ${refused}; or pass --markup-only for the markup report alone`,
    );
    process.exit(1);
  }
}

const git = (...cmd: string[]) => Bun.spawnSync(["git", ...cmd], { cwd: ROOT }).stdout.toString();

/**
 * Splits the drifted references into what moves pixels and what drifted in markup only
 * (drift.ts --pixels, pixels.ts). A check of the same references, committed and captured, at the
 * same commit and working tree is taken from the session; only what it couldn't compare is
 * rendered again.
 */
async function pixelCheck(
  report: DriftReport,
  committed: Map<string, string>,
  captured: Map<string, string>,
): Promise<DriftReport> {
  const drifted = report.drifted.map((d) => d.name);
  const result = await pixelReport({
    report,
    committed,
    captured,
    key: pixelKey(git("rev-parse", "HEAD") + git("diff", "HEAD"), drifted, committed, captured),
    saved: await readJson<SavedPixels>(PIXELS),
    check: (names, before, after) => {
      console.log(
        `pixel check: rendering ${names.length} drifted references (--markup-only skips it)`,
      );
      return checkPixels({
        drifted: names,
        committed: before,
        captured: after,
        work: join(ROOT, "test-results/drift"),
        base: args.base,
      });
    },
  });
  if (result.reused)
    console.log(
      `pixel check: taken from the last run, ${drifted.length} drifted references` +
        (result.save ? " (rendered again what it couldn't compare)" : ""),
    );
  if (result.save) await Bun.write(PIXELS, JSON.stringify(result.save));
  return result.report;
}

await mkdir(dirname(args.profile), { recursive: true });
const { context, page } = await launch(args.profile);
/** Closes Chromium; a browser that won't close doesn't keep the run from ending. */
const close = () => Promise.race([context.close().catch(() => {}), Bun.sleep(15_000)]);

/** The session's stamp, once known: file names of this run's output. */
let stamp: string | undefined;
let written: string | undefined;
/**
 * Writes everything the page kept in IndexedDB (not only this process's items) to
 * test-results/capture. The file is unredacted (it shows the Builder's workspace): it stays there.
 */
async function writeResult(kind: ExportKind): Promise<CaptureFile> {
  const capture = await capturedOutput(page);
  const file = join(OUT, exportFileName(stamp!, kind));
  await Bun.write(file, JSON.stringify(capture));
  written = file;
  const n = (k: keyof CaptureFile) => Object.keys(capture[k]).length;
  console.log(
    `wrote ${file}: ${n("references")} references, ${n("actions")} actions, ${n("behaviour")} behaviour recordings`,
  );
  return capture;
}
/** The give-ups to report, with a hint where an export can't be written. */
const exportFailed = (error: unknown) =>
  console.error(
    `couldn't export what the Builder kept: ${error instanceof Error ? error.message : error}\n` +
      "it stays in the profile's IndexedDB; run `bun run capture --export` to write it",
  );

let interrupted = false;
const interrupt = () => {
  if (interrupted) process.exit(130);
  interrupted = true;
  console.log("\nstopped; writing what was captured, then run the same command again to resume");
  const save =
    stamp && !written
      ? Promise.race([writeResult("partial").catch(exportFailed), Bun.sleep(20_000)])
      : Promise.resolve();
  void save.then(close).then(() => process.exit(130));
};
/** A wait only a person can do: asked at the terminal, refused without one. */
const manual: Manual = (instruction) =>
  askPerson(instruction, {
    input: process.stdin,
    output: process.stdout,
    isTTY: !!process.stdin.isTTY,
    onInterrupt: interrupt,
  });
process.on("SIGINT", interrupt);

let failure: string | undefined;
let gaveUp = false;
/** The pixel check couldn't compare some drifted reference. */
let incomplete = false;
try {
  await openBuilder(page, args.signInTimeout);
  if (args.export) {
    const session = await readJson<Session>(SESSION);
    stamp = (session?.started ?? new Date().toISOString()).replace(/[:.]/g, "-");
    await writeResult("export");
    const prior = new Map(Object.entries((await readJson<Record<string, string>>(GAVE_UP)) ?? {}));
    process.stdout.write(formatGiveUps(summarizeGiveUps(prior), prior));
    await close();
    process.exit(0);
  }

  const lock = await readLock();
  const payloads = await readPayloads();
  const everyItem = captureItems({
    references: Object.keys(lock),
    payloads,
    probes: await readProbes(),
    prefixes: args.prefixes,
    interactions: INTERACTIONS,
  });
  const cannot = notCapturable(everyItem, args.prefixes);
  process.stdout.write(formatLeftOut(cannot));
  const listed = everyItem.filter((i) => !cannot.has(i.name));
  const forPerson = args.unattended ? listed.filter(needsPerson).map((i) => i.name) : [];
  const substitute = (await Bun.file(LOCAL).exists()) ? await Bun.file(LOCAL).json() : {};
  // The Builder can't load the placeholder Slack file, so a capture of it would record an empty
  // or stale preview as Slack's rendering: give up on those items unless a real file is mapped.
  const forFile = holdForFile(listed, substitute);
  const items = listed.filter((i) => !forPerson.includes(i.name) && !forFile.has(i.name));
  if (forPerson.length > 0)
    console.log(`leaving out ${forPerson.length} items that need a person (--unattended)`);
  if (forFile.size > 0)
    console.warn(
      `leaving out ${forFile.size} items that need a workspace file: map it in ${LOCAL} (tools/visual/README.md)`,
    );
  if (items.length === 0 && forFile.size === 0 && cannot.size === 0)
    throw new Error(`nothing to capture under ${args.prefixes.join(", ")}`);
  if (items.length === 0) {
    // Every item is held for its file or can't be shown: nothing starts a session, so the session's
    // record is left as it is and only the list is written. Only a held item is a give-up.
    stamp = new Date().toISOString().replace(/[:.]/g, "-");
    process.stderr.write(formatGiveUps(summarizeGiveUps(forFile), forFile));
    const list = await writeGiveUps(forFile, { dir: OUT, stamp, leftOut: cannot });
    console.warn(`given up on or left out: ${list}`);
    await close();
    process.exit(forFile.size > 0 ? 1 : 0);
  }

  const session = await readJson<Session>(SESSION);
  const plan = planRun({
    items,
    session,
    recorded: await recorded(page),
    fresh: args.fresh,
    now: new Date(),
  });
  stamp = plan.session.started.replace(/[:.]/g, "-");
  if (plan.reset) {
    await resetRecorded(page);
    await rm(GAVE_UP, { force: true });
    await rm(PIXELS, { force: true });
  }
  if (plan.forget.length > 0) {
    console.log(`recapturing ${plan.forget.length} items whose payload changed since the last run`);
    await forget(page, plan.forget);
  }
  await Bun.write(SESSION, JSON.stringify(plan.session));
  const done = items.length - plan.todo.length;
  console.log(
    `capturing ${plan.todo.length} of ${items.length} items` +
      (done ? ` (${done} kept from the last run)` : ""),
  );

  const result = await captureLoop({
    todo: plan.todo,
    retries: args.retries,
    unattended: args.unattended,
    capture: (todo) => runCapture(page, todo, manual, { substitute }, args.stallTimeout),
    reload: async () => {
      await page.reload().catch(() => {});
      await waitForBuilder(page, Math.min(args.signInTimeout, RELOAD_TIMEOUT));
    },
    remaining: async (failed) =>
      planRun({
        items,
        session: plan.session,
        recorded: await recorded(page),
        fresh: false,
        now: new Date(),
        failed,
      }).todo,
    log: console.warn,
  });
  failure = result.failure;

  // The give-ups of this run and of the ones it resumed, less what has been captured since.
  const prior = plan.reset ? {} : ((await readJson<Record<string, string>>(GAVE_UP)) ?? {});
  const now = await recorded(page).catch(() => undefined);
  const failed = collectGiveUps({
    prior,
    failed: result.failed,
    held: forFile,
    // `listed`, not `items`: a held item is still one of the run's.
    captured: (name) =>
      !!now &&
      isCaptured(
        listed.find((i) => i.name === name)!,
        now,
      ),
  });
  const giveUpList = await writeGiveUps(failed, {
    dir: OUT,
    stamp: stamp!,
    record: GAVE_UP,
    leftOut: cannot,
  });
  if (failed.size > 0) {
    gaveUp = true;
    process.stderr.write(formatGiveUps(summarizeGiveUps(failed), failed));
  }
  if (giveUpList) console.log(`given up on or left out: ${giveUpList}`);
  if (forPerson.length > 0) {
    const list = join(OUT, "needs-a-person.txt");
    await Bun.write(list, `${forPerson.join("\n")}\n`);
    console.log(`left out for a person: ${list}`);
  }

  const everything = await writeResult(failure ? "partial" : "finished");
  if (failure) throw new Error(`${failure}\nfix it, then run the same command again to resume`);

  const capture = selectCaptured(everything, items);
  const references = await readReferences();
  const redactions = await readRedactions();
  let report: DriftReport = {
    ...compareCapture({
      capture,
      lock,
      references,
      payloads,
      redactions,
      prefixes: args.prefixes,
    }),
    leftOut: leftOut(everything, items, cannot),
  };
  if (!args.markupOnly) {
    const { prepared } = prepareReferences(capture.references, payloads, redactions);
    report = await pixelCheck(
      report,
      references,
      new Map(prepared.map((p) => [p.name, p.normalized])),
    );
  }
  process.stdout.write(formatText(report));
  const reportFile = join(OUT, `drift-${stamp}.md`);
  await Bun.write(reportFile, formatMarkdown(report));
  console.log(`drift report: ${reportFile}`);
  const unknown = notCompared(report);
  if (unknown.length > 0) {
    incomplete = true;
    console.warn(
      `${unknown.length} drifted reference(s) the pixel check couldn't compare, never imported:\n` +
        unknown.map((name) => `  ${name}\n`).join("") +
        (args.import
          ? "the export keeps them: check them with drift.ts --pixels, or capture them again"
          : "--import renders them again before it imports"),
    );
  }

  if (!args.import) {
    console.log(
      "nothing imported, so fixtures/ is as it was. After reading the " +
        "drift report, run the same command with --import: it imports what is kept, without capturing.",
    );
  } else {
    const changed = toImport(capture, report);
    const partners = importPartners(capture, report);
    if (partners.length > 0)
      console.log(
        `importing ${partners.length} reference(s) that don't move pixels themselves, with the ` +
          "@pick or @open they go with: compare.ts reads a pick's list from an @open of the same " +
          "capture run\n" +
          partners.map((p) => `  ${p.name} (with ${p.with})\n`).join(""),
      );
    if (isEmpty(changed)) console.log("nothing to import: no reference moves pixels or is new");
    else {
      const importFile = join(OUT, `import-${stamp}.json`);
      await Bun.write(importFile, JSON.stringify(changed));
      const imported = Bun.spawnSync(
        ["bun", join(ROOT, "tools/visual/src/import.ts"), importFile],
        {
          stdout: "inherit",
          stderr: "inherit",
        },
      );
      if (imported.exitCode !== 0)
        throw new Error("import.ts failed; the capture is kept, rerun it");
    }
    // Done: the next run starts over, as after a run with give-ups. A reference the pixel check
    // couldn't compare was left out and listed, and the run exits 1.
    await resetRecorded(page);
    await rm(SESSION, { force: true });
    await rm(GAVE_UP, { force: true });
    await rm(PIXELS, { force: true });
  }
} catch (error) {
  failure ??= String(error);
  console.error(error instanceof Error ? error.message : error);
  // Whatever stopped the run, what the page kept is written, unless it already was.
  if (stamp && !written) await writeResult("partial").catch(exportFailed);
} finally {
  await close();
}
process.exit(failure || gaveUp || incomplete ? 1 : 0);
