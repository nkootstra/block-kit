/** The command line of `bun run capture` (main.ts). */
import { join } from "node:path";
import { numberOption, option, positional } from "../args";
import { ROOT } from "../paths";

export interface CaptureArgs {
  /** Reference name prefixes; every reference with `--all`. */
  prefixes: string[];
  /** Start over instead of resuming what an unfinished run of the same items recorded. */
  fresh: boolean;
  /** Run drift.ts and import.ts on the result. */
  import: boolean;
  /** Where Chromium keeps the signed-in Slack profile (git-ignored). */
  profile: string;
  /** How long the first run waits for the owner to sign in to Slack, in ms. */
  signInTimeout: number;
  /**
   * Run with nobody at the Builder: leave out what needs a person (items.ts `needsPerson`), and go
   * on past an item that keeps failing instead of stopping the run.
   */
  unattended: boolean;
  /** How many times one item may stop and be resumed (after a reload) before the run gives up. */
  retries: number;
}

export const PROFILE = join(ROOT, "tools/visual/.auth/chromium");
const FLAGS = ["--all", "--fresh", "--no-import", "--unattended"];
const OPTIONS = ["profile", "sign-in-timeout", "retries"];

export function parseCaptureArgs(args: string[]): CaptureArgs {
  for (const arg of args.filter((a) => a.startsWith("--"))) {
    if (FLAGS.includes(arg) || OPTIONS.some((o) => arg.startsWith(`--${o}=`))) continue;
    throw new Error(
      `${arg}: unknown option (${[...FLAGS, ...OPTIONS.map((o) => `--${o}=`)].join(", ")})`,
    );
  }
  const prefixes = positional(args);
  const all = args.includes("--all");
  if (all && prefixes.length > 0)
    throw new Error("--all captures every reference: drop the prefixes");
  if (!all && prefixes.length === 0)
    throw new Error("name what to capture: bun run capture <prefix...> (or --all for everything)");
  const retries = numberOption(args, "retries", 3);
  if (!Number.isInteger(retries) || retries < 0)
    throw new Error(`--retries=${retries}: expected 0 or more`);
  return {
    prefixes,
    fresh: args.includes("--fresh"),
    import: !args.includes("--no-import"),
    unattended: args.includes("--unattended"),
    profile: option(args, "profile") ?? PROFILE,
    signInTimeout: numberOption(args, "sign-in-timeout", 15) * 60_000,
    retries,
  };
}
