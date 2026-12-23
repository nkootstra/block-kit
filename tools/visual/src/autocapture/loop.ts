/** The capture loop of `bun run capture`: run, recover from a stop, resume, give up. */
import type { Item } from "./items";
import { recoveryFor, serverFailed } from "./resume";

/** After this many fixtures in a row that Slack's server failed on, the server is the trouble. */
const SERVER_FAILURES = 3;

export interface LoopOptions {
  todo: Item[];
  /** How many times one item may stop before the run gives up on it. */
  retries: number;
  /** Give up on an item and go on, rather than stopping the run (`--unattended`). */
  unattended: boolean;
  /** Runs capture.js on the items; resolves with the error it stopped on, if any. */
  capture(todo: Item[]): Promise<string | undefined>;
  /** Reloads the Builder and waits for it. */
  reload(): Promise<void>;
  /** What is still to capture after a stop, from what the page recorded, without `failed`. */
  remaining(failed: Set<string>): Promise<Item[]>;
  log?(message: string): void;
}

export interface LoopResult {
  /** What stopped the run, when it stopped before the end. */
  failure?: string;
  /** The items given up on (`unattended`, or a payload that can't be drawn or checked), with their last error. */
  failed: Map<string, string>;
}

/**
 * Which item a stop belongs to: the one capture.js names at the start of its error (`<name>: …`)
 * when it is still to capture, else the first item still to capture (capture.js goes in order).
 */
export function stoppedOn(error: string, todo: Item[]): string | undefined {
  const named = todo.find((i) => error.replace(/^Error: /, "").startsWith(`${i.name}: `));
  return named?.name ?? todo[0]?.name;
}

export async function captureLoop(options: LoopOptions): Promise<LoopResult> {
  const { retries, unattended, log = console.log } = options;
  const attempts = new Map<string, number>();
  const failed = new Map<string, string>();
  /** The fixtures given up on for the server since the last capture or other stop. */
  const refused = new Set<string>();
  let todo = options.todo;
  // A fresh Builder is the place to go on from, also after a fault: the page may be anywhere. It is
  // reloaded just before the next capture, not at the stop: after the last give-up there is no next
  // capture, and the live full run hung reloading a Builder it had nothing left to do in.
  let reloadFirst = false;
  const reloadNow = async (): Promise<string | undefined> => {
    log("reloading the Builder and resuming");
    try {
      await options.reload();
    } catch (error) {
      return `reloading the Builder failed: ${error instanceof Error ? error.message : error}`;
    }
    reloadFirst = false;
    return undefined;
  };
  while (todo.length > 0) {
    if (reloadFirst) {
      const failure = await reloadNow();
      if (failure) return { failure, failed };
    }
    const error = await options.capture(todo);
    if (!error) break;
    log(`stopped: ${error}`);
    const recovery = recoveryFor(error);
    reloadFirst = recovery === "reload" || unattended;
    // What the page recorded is read from it, so a stop that needs a reload gets one first.
    if (recovery === "reload") {
      const failure = await reloadNow();
      if (failure) return { failure, failed };
    }
    const before = todo.length;
    todo = await options.remaining(new Set(failed.keys()));
    if (!serverFailed(error) || todo.length < before) refused.clear();
    const stuck = stoppedOn(error, todo);
    if (!stuck) break;
    const tries = (attempts.get(stuck) ?? 0) + 1;
    attempts.set(stuck, tries);
    const again = recovery === "reload" || recovery === "retry";
    if (again && tries <= retries && refused.size < SERVER_FAILURES) continue;
    if (serverFailed(error)) refused.add(stuck.replace(/@.*/, ""));
    if (!unattended && refused.size >= SERVER_FAILURES)
      return {
        failure: `${error}\nSlack's server failed on ${SERVER_FAILURES} fixtures in a row`,
        failed,
      };
    // A payload the Builder doesn't draw is the fixture's, not the run's: it never stops the run.
    if (!unattended && recovery !== "skip" && !serverFailed(error))
      return { failure: error, failed };
    log(`giving up on ${stuck}`);
    failed.set(stuck, error);
    todo = await options.remaining(new Set(failed.keys()));
  }
  return { failed };
}
