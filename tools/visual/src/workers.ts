/**
 * Compares references several at a time (compare.ts --workers). Each worker has a browser of its
 * own, because pages that share one wait for each other's frames, and takes the next name when it's
 * done with one.
 */
import type { Result } from "./baseline";
import { within } from "./within";

export interface WorkerOptions<W> {
  names: readonly string[];
  workers: number;
  /** How many milliseconds one reference may take. */
  timeout: number;
  /** Starts a worker's browser. When that fails, so does the run. */
  open: () => Promise<W>;
  close: (worker: W) => Promise<unknown>;
  /**
   * Compares one reference, and rejects when the browser broke while doing so. A render that failed
   * in a browser that still works is a result, with its `error`.
   */
  compare: (name: string, worker: W) => Promise<Result>;
  /** The result of a reference whose comparison rejected, or took too long. */
  broken: (name: string, error: Error) => Result;
}

/**
 * One result per name, in the order of `names`. A browser that crashes or hangs costs the reference
 * it was drawing, and the worker goes on with a new one: it isn't tried again, so the run says so.
 */
export async function compareAll<W>(options: WorkerOptions<W>): Promise<Result[]> {
  const { names, timeout, open, close, compare, broken } = options;
  const results: Result[] = [];
  const queue = names.entries();
  const work = async () => {
    let worker: W | undefined;
    // Every worker takes its next name from the same iterator.
    for (const [i, name] of queue) {
      worker ??= await open();
      try {
        results[i] = await within(timeout, compare(name, worker));
      } catch (err) {
        results[i] = broken(name, err as Error);
        await quit(worker);
        worker = undefined;
      }
    }
    if (worker) await quit(worker);
  };
  // A browser that broke may not close either, which is no reason to wait or to fail.
  const quit = (worker: W) => within(10_000, close(worker)).catch(() => {});
  await Promise.all(Array.from({ length: Math.min(options.workers, names.length) }, work));
  return results;
}
