/**
 * What `--unattended` gave up on, grouped by why. The run logs each give-up as it happens; this is
 * the list at the end (printed, and kept in `test-results/capture/gave-up-<session>.txt`), so a
 * run of 2000 items doesn't leave its failures in a log nobody scrolls.
 */

export type Cause =
  | "needs-person"
  | "needs-file"
  | "missing-control"
  | "timeout"
  | "previous-payload"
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
