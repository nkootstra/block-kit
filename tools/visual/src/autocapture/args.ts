/** The command line of `bun run capture` (main.ts). */
import { join } from "node:path";
import { numberOption, option, PLAYGROUND, positional } from "../args";
import { ROOT } from "../paths";

export interface CaptureArgs {
  /** Reference name prefixes; every reference with `--all`. */
  prefixes: string[];
  /** Start over instead of resuming what an unfinished run of the same items recorded. */
  fresh: boolean;
  /**
   * Also run import.ts on what drift.ts found changed, which writes the references and lock in
   * fixtures/. Off by default: a capture never overwrites the committed references on its own.
   */
  import: boolean;
  /** Write the result from the session's stored records without capturing (`--export`). */
  export: boolean;
  /** Where Chromium keeps the signed-in Slack profile (git-ignored). */
  profile: string;
  /** How long the first run waits for the owner to sign in to Slack, in ms. */
  signInTimeout: number;
  /**
   * Run with nobody at the Builder: leave out what needs a person (items.ts `needsPerson`), and go
   * on past an item that keeps failing instead of stopping the run.
   */
  unattended: boolean;
  /** How long a run may go without a record, an instruction or a change of wait, in ms (0: never). */
  stallTimeout: number;
  /** How many times one item may stop and be resumed (after a reload) before the run gives up. */
  retries: number;
  /**
   * Check the drift in markup only (`--markup-only`), the report before the pixel check. By
   * default drift.ts --pixels renders ours against both sides of every drifted reference, and
   * only what moves pixels is listed as drifted and imported.
   */
  markupOnly: boolean;
  /** The playground the pixel check renders ours with. */
  base: string;
}

export const PROFILE = join(ROOT, "tools/visual/.auth/chromium");
const FLAGS = [
  "--all",
  "--fresh",
  "--import",
  "--no-import",
  "--export",
  "--unattended",
  "--markup-only",
];
const OPTIONS = ["profile", "sign-in-timeout", "retries", "stall-timeout", "base"];

export function parseCaptureArgs(args: string[]): CaptureArgs {
  for (const arg of args.filter((a) => a.startsWith("--"))) {
    if (FLAGS.includes(arg) || OPTIONS.some((o) => arg.startsWith(`--${o}=`))) continue;
    throw new Error(
      `${arg}: unknown option (${[...FLAGS, ...OPTIONS.map((o) => `--${o}=`)].join(", ")})`,
    );
  }
  const prefixes = positional(args);
  if (args.includes("--import") && args.includes("--no-import"))
    throw new Error("--import and --no-import: not both (no import is the default)");
  if (args.includes("--export")) {
    const others = [
      ...["--all", "--fresh", "--import", "--unattended", "--markup-only"].filter((f) =>
        args.includes(f),
      ),
      ...args.filter((a) => a.startsWith("--base=")),
    ];
    if (prefixes.length > 0 || others.length > 0)
      throw new Error(
        `--export only writes the stored session: drop ${[...prefixes, ...others].join(", ")}`,
      );
    return {
      prefixes: [],
      fresh: false,
      import: false,
      export: true,
      unattended: false,
      profile: option(args, "profile") ?? PROFILE,
      signInTimeout: numberOption(args, "sign-in-timeout", 15) * 60_000,
      stallTimeout: 0,
      retries: 0,
      markupOnly: false,
      base: PLAYGROUND,
    };
  }
  const all = args.includes("--all");
  if (all && prefixes.length > 0)
    throw new Error("--all captures every reference: drop the prefixes");
  if (!all && prefixes.length === 0)
    throw new Error("name what to capture: bun run capture <prefix...> (or --all for everything)");
  const retries = numberOption(args, "retries", 3);
  if (!Number.isInteger(retries) || retries < 0)
    throw new Error(`--retries=${retries}: expected 0 or more`);
  const markupOnly = args.includes("--markup-only");
  const base = option(args, "base");
  if (markupOnly && base !== undefined)
    throw new Error("--base renders ours for the pixel check: drop --markup-only or --base");
  return {
    prefixes,
    fresh: args.includes("--fresh"),
    import: args.includes("--import"),
    export: false,
    unattended: args.includes("--unattended"),
    profile: option(args, "profile") ?? PROFILE,
    signInTimeout: numberOption(args, "sign-in-timeout", 15) * 60_000,
    stallTimeout: numberOption(args, "stall-timeout", 5) * 60_000,
    retries,
    markupOnly,
    base: base ?? PLAYGROUND,
  };
}
