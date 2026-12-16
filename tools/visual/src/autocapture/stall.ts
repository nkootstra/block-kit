/**
 * Notices a capture that has stopped moving. capture.js waits on the page (an instruction only a
 * trusted click can answer, a preview that never renders) and some of its waits have no deadline of
 * their own, or one that doesn't run while the window is hidden. The runner then polls a page that
 * will never answer, at 0% CPU, and the run never ends. `stallWatch` turns that into an error.
 */
export interface StallWatch {
  /** The error once `signature` has stayed the same for the timeout; else undefined. */
  check(signature: string, now: number): string | undefined;
}

/**
 * `timeout` is in ms, 0 to never report. A `signature` summarises what the page shows of progress
 * (records written, instructions given, what it waits on); any change restarts the clock.
 */
export function stallWatch(timeout: number): StallWatch {
  let last: string | undefined;
  let since = 0;
  return {
    check(signature, now) {
      if (signature !== last) {
        last = signature;
        since = now;
        return undefined;
      }
      if (timeout > 0 && now - since >= timeout)
        return `stalled: no progress for ${Math.round(timeout / 60_000)} min (${signature})`;
      return undefined;
    },
  };
}
