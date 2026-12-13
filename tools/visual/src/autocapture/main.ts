/**
 * Captures references in Block Kit Builder without a person at the keyboard, then checks them
 * against fixtures/ and imports what changed (tools/visual/README.md, "Capture automatically"):
 *
 *   bun run capture message/approval [more prefixes] [--fresh] [--no-import]
 *
 * It opens Chromium on a git-ignored profile (the first run waits for the owner to sign in to
 * Slack), injects snapshot.js, capture.js and observe.js, runs capture.js over every reference,
 * fixture and probe under the prefixes, and performs each `window.sbkCaptureWaiting` instruction
 * with trusted input. A reload-worthy stop (stylesheet drift, kept state) reloads the Builder and
 * resumes from what the page kept in IndexedDB; so does running the command again after a crash
 * or Ctrl-C. The result goes through drift.ts, and the references that drifted, are new or were
 * captured from a changed payload through import.ts.
 */
import { mkdir, rm } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { dirname, join } from "node:path";
import { compareCapture, formatMarkdown, formatText } from "../drift";
import { readLock, readPayloads, readReferences } from "../lock";
import { ROOT } from "../paths";
import { readProbes } from "../probes";
import { readRedactions } from "../redact";
import { parseCaptureArgs } from "./args";
import {
  capturedOutput,
  launch,
  type Manual,
  openBuilder,
  recorded,
  resetRecorded,
  runCapture,
  waitForBuilder,
} from "./browser";
import { captureItems, needsPerson } from "./items";
import { isEmpty, selectCaptured, toImport } from "./output";
import { planRun, recoveryFor, type Session } from "./resume";

const args = parseCaptureArgs(process.argv.slice(2));
const OUT = join(ROOT, "test-results/capture");
const SESSION = join(dirname(args.profile), "capture-session.json");
const LOCAL = join(ROOT, "tools/visual/capture.local.json");

const lock = await readLock();
const payloads = await readPayloads();
const listed = captureItems({
  references: Object.keys(lock),
  payloads,
  probes: await readProbes(),
  prefixes: args.prefixes,
});
const forPerson = args.unattended ? listed.filter(needsPerson).map((i) => i.name) : [];
const items = listed.filter((i) => !forPerson.includes(i.name));
if (forPerson.length > 0)
  console.log(`leaving out ${forPerson.length} items that need a person (--unattended)`);
if (items.length === 0) throw new Error(`nothing to capture under ${args.prefixes.join(", ")}`);
const substitute = (await Bun.file(LOCAL).exists()) ? await Bun.file(LOCAL).json() : {};

/** A wait only a person can do: asked at the terminal, refused without one. */
const manual: Manual = async (instruction) => {
  if (!process.stdin.isTTY)
    throw new Error(`${instruction}: needs a person at the Builder, and nobody is at the terminal`);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  await rl.question(`Do this in the Chromium window, then press Enter: ${instruction}\n`);
  rl.close();
};

await mkdir(dirname(args.profile), { recursive: true });
const { context, page } = await launch(args.profile);
const close = async () => {
  await context.close().catch(() => {});
};
process.on("SIGINT", () => {
  console.log("\nstopped; run the same command again to resume");
  void close().then(() => process.exit(130));
});

let failure: string | undefined;
let gaveUp = false;
try {
  await openBuilder(page, args.signInTimeout);
  const session = (await Bun.file(SESSION).exists())
    ? ((await Bun.file(SESSION).json()) as Session)
    : undefined;
  const plan = planRun({
    items,
    session,
    recorded: await recorded(page),
    fresh: args.fresh,
    now: new Date(),
  });
  if (plan.reset) await resetRecorded(page);
  await Bun.write(SESSION, JSON.stringify(plan.session));
  const done = items.length - plan.todo.length;
  console.log(
    `capturing ${plan.todo.length} of ${items.length} items` +
      (done ? ` (${done} kept from the last run)` : ""),
  );

  let todo = plan.todo;
  const attempts = new Map<string, number>();
  const failed = new Map<string, string>();
  const remaining = async () =>
    planRun({
      items,
      session: plan.session,
      recorded: await recorded(page),
      fresh: false,
      now: new Date(),
      failed: new Set(failed.keys()),
    }).todo;
  while (todo.length > 0) {
    const error = await runCapture(page, todo, manual, { substitute });
    if (!error) break;
    console.warn(`stopped: ${error}`);
    const recovery = recoveryFor(error);
    // A reload first: the page may have navigated, and a fresh Builder is the place to go on from.
    if (recovery === "reload" || args.unattended) {
      console.log("reloading the Builder and resuming");
      await page.reload().catch(() => {});
      await waitForBuilder(page, args.signInTimeout);
    }
    // The run stopped on the first item it hasn't recorded.
    todo = await remaining();
    const stuck = todo[0]?.name;
    if (!stuck) break;
    const tries = (attempts.get(stuck) ?? 0) + 1;
    attempts.set(stuck, tries);
    if (recovery !== "fatal" && tries <= args.retries) continue;
    if (!args.unattended) {
      failure = error;
      break;
    }
    console.warn(`giving up on ${stuck}`);
    failed.set(stuck, error);
    todo = await remaining();
  }
  if (failed.size > 0) {
    gaveUp = true;
    console.warn(`gave up on ${failed.size} items:`);
    for (const [name, error] of failed) console.warn(`  ${name}: ${error}`);
  }
  if (forPerson.length > 0) {
    const list = join(OUT, "needs-a-person.txt");
    await Bun.write(list, `${forPerson.join("\n")}\n`);
    console.log(`left out for a person: ${list}`);
  }

  const capture = selectCaptured(await capturedOutput(page), items);
  const stamp = plan.session.started.replace(/[:.]/g, "-");
  const file = join(OUT, `block-kit-refs-${stamp}${failure ? "-partial" : ""}.json`);
  await Bun.write(file, JSON.stringify(capture));
  // The capture file is unredacted (it shows the Builder's workspace): it stays in test-results/.
  console.log(`wrote ${file}`);
  if (failure) throw new Error(`${failure}\nfix it, then run the same command again to resume`);

  const report = compareCapture({
    capture,
    lock,
    references: await readReferences(),
    payloads,
    redactions: await readRedactions(),
    prefixes: args.prefixes,
  });
  process.stdout.write(formatText(report));
  const reportFile = join(OUT, `drift-${stamp}.md`);
  await Bun.write(reportFile, formatMarkdown(report));
  console.log(`drift report: ${reportFile}`);

  if (args.import) {
    const changed = toImport(capture, report);
    if (isEmpty(changed)) console.log("nothing to import: every reference is unchanged");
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
    // Done: the next run starts over.
    await resetRecorded(page);
    await rm(SESSION, { force: true });
  }
} catch (error) {
  failure ??= String(error);
  console.error(error instanceof Error ? error.message : error);
} finally {
  await close();
}
process.exit(failure || gaveUp ? 1 : 0);
