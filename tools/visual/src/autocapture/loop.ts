/** The capture loop of `bun run capture`: run, recover from a stop, resume, give up. */
import type { Item } from "./items";
import { recoveryFor } from "./resume";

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
  /** The items given up on (`unattended`), with their last error. */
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
  let todo = options.todo;
  while (todo.length > 0) {
    const error = await options.capture(todo);
    if (!error) break;
    log(`stopped: ${error}`);
    const recovery = recoveryFor(error);
    // A fresh Builder is the place to go on from, also after a fault: the page may be anywhere.
    if (recovery === "reload" || unattended) {
      log("reloading the Builder and resuming");
      await options.reload();
    }
    todo = await options.remaining(new Set(failed.keys()));
    const stuck = stoppedOn(error, todo);
    if (!stuck) break;
    const tries = (attempts.get(stuck) ?? 0) + 1;
    attempts.set(stuck, tries);
    if (recovery !== "fatal" && tries <= retries) continue;
    if (!unattended) return { failure: error, failed };
    log(`giving up on ${stuck}`);
    failed.set(stuck, error);
    todo = await options.remaining(new Set(failed.keys()));
  }
  return { failed };
}
