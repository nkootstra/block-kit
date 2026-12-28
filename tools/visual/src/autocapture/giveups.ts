/**
 * What `--unattended` gave up on, grouped by why. The run logs each give-up as it happens; this is
 * the list at the end (printed, and kept in `test-results/capture/gave-up-<session>.txt`), so a
 * run of 2000 items doesn't leave its failures in a log nobody scrolls.
 */
import { join } from "node:path";
import { payloadNotDrawn, serverFailed } from "./resume";

export type Cause =
  | "needs-person"
  | "needs-file"
  | "missing-control"
  | "timeout"
  | "previous-payload"
  | "rejected"
  | "server"
  | "never-settled"
  | "stalled"
  | "other";

/** The causes in the order they are listed when counts tie, with what each means. */
export const CAUSES: Record<Cause, { label: string; meaning: string }> = {
  "needs-person": {
    label: "needs a person at the Builder",
    meaning: "an interaction capture.js can't script",
  },
  "needs-file": {
    label: "needs a workspace file",
    meaning:
      "the payload uses the placeholder Slack file, and capture.local.json maps no file to it",
  },
  "missing-control": {
    label: "missing arrow or scroller",
    meaning: "the preview has no control the item's steps need",
  },
  timeout: {
    label: "timeout",
    meaning: "an interaction or the Builder window took too long",
  },
  "previous-payload": {
    label: "previous payload",
    meaning: "the Builder kept showing the payload of an earlier item",
  },
  rejected: {
    label: "payload not drawn",
    meaning: "the Builder rejected the payload or drew nothing for it",
  },
  server: {
    label: "server failure",
    meaning: "Slack's server didn't check the payload; run the command again later",
  },
  "never-settled": {
    label: "preview never settled",
    meaning: "the preview kept changing",
  },
  stalled: {
    label: "stalled",
    meaning: "nothing was recorded or asked for, for too long",
  },
  other: { label: "other", meaning: "an error none of the above covers" },
};

export function causeOf(error: string): Cause {
  if (payloadNotDrawn(error)) return "rejected";
  if (serverFailed(error)) return "server";
  if (/needs a person at the Builder/.test(error)) return "needs-person";
  if (/needs a workspace file/.test(error)) return "needs-file";
  if (/stalled: no progress/.test(error)) return "stalled";
  if (/previous payload/.test(error)) return "previous-payload";
  if (/never settled/.test(error)) return "never-settled";
  if (/timed out/.test(error)) return "timeout";
  if (/\bfinds no \S+|\bhas no (arrow|scroller)\S*|scrolls sideways/.test(error))
    return "missing-control";
  return "other";
}

export interface GiveUps {
  total: number;
  /** The names given up on, by cause; a cause with none is left out. */
  byCause: Partial<Record<Cause, string[]>>;
}

export function summarizeGiveUps(failed: Map<string, string>): GiveUps {
  const byCause: GiveUps["byCause"] = {};
  for (const [name, error] of failed) (byCause[causeOf(error)] ??= []).push(name);
  return { total: failed.size, byCause };
}

/** The error without `Error: <name>: `, which the line already says. */
const reason = (name: string, error: string) =>
  error
    .replace(/^Error: /, "")
    .replace(`${name}: `, "")
    .split("\n")[0]!;

export function formatGiveUps(summary: GiveUps, failed: Map<string, string>): string {
  if (summary.total === 0) return "";
  const order = Object.keys(CAUSES) as Cause[];
  const causes = order
    .filter((cause) => summary.byCause[cause])
    .sort((a, b) => summary.byCause[b]!.length - summary.byCause[a]!.length);
  const lines = [`gave up on ${summary.total} items:`];
  for (const cause of causes) {
    const names = summary.byCause[cause]!;
    lines.push(`  ${names.length} ${CAUSES[cause].label}: ${CAUSES[cause].meaning}`);
    for (const name of names) lines.push(`    ${name}: ${reason(name, failed.get(name)!)}`);
  }
  return `${lines.join("\n")}\n`;
}

/**
 * The run's give-ups: the session's earlier ones and this run's, less the items captured since,
 * plus the items held for their file (items.ts, `holdForFile`). A held item stays even when the
 * profile kept an earlier capture of it: that capture may be the stale preview holding it prevents.
 */
export function collectGiveUps(options: {
  prior: Record<string, string>;
  failed: Map<string, string>;
  held: Map<string, string>;
  captured: (name: string) => boolean;
}): Map<string, string> {
  const { prior, failed, held, captured } = options;
  const given = Object.entries({ ...prior, ...Object.fromEntries(failed) });
  return new Map([...given.filter(([name]) => !captured(name)), ...held]);
}

/** What the run left out because the Builder can't show it (items.ts, `notCapturable`). */
export function formatLeftOut(leftOut: Map<string, string>): string {
  if (leftOut.size === 0) return "";
  const lines = [...leftOut].map(([name, why]) => `  ${name}: ${why}`);
  return `left out ${leftOut.size} items Block Kit Builder can't show:\n${lines.join("\n")}\n`;
}

/**
 * Writes the give-ups: the session's record (`record`, kept for `--export`) when given, and the
 * list grouped by cause as `gave-up-<stamp>.txt` in `dir` when there are any, followed by what the
 * run left out (`leftOut`). Returns that list's path.
 */
export async function writeGiveUps(
  failed: Map<string, string>,
  options: { dir: string; stamp: string; record?: string; leftOut?: Map<string, string> },
): Promise<string | undefined> {
  if (options.record) await Bun.write(options.record, JSON.stringify(Object.fromEntries(failed)));
  const list =
    formatGiveUps(summarizeGiveUps(failed), failed) + formatLeftOut(options.leftOut ?? new Map());
  if (list === "") return undefined;
  const file = join(options.dir, `gave-up-${options.stamp}.txt`);
  await Bun.write(file, list);
  return file;
}
