/**
 * Resuming a capture. capture.js writes every reference and recording to the Builder page's
 * IndexedDB as it's recorded, so what a stopped run captured survives a reload, a crash or Ctrl-C.
 * Those records only count for the run that made them: the runner keeps the item list it started
 * in a session file next to the profile, and an unfinished session of the same items resumes; any
 * other start (other items, `--fresh`, a finished session) clears them first.
 */
import type { Item } from "./items";

export interface Session {
  names: string[];
  started: string;
}

/** The names of what capture.js has recorded (`window.sbkCaptureOutput`). */
export interface Recorded {
  references: string[];
  behaviour: string[];
}

export function isCaptured(item: Item, recorded: Recorded): boolean {
  if (!item.probe) return recorded.references.includes(item.name);
  return (
    recorded.behaviour.includes(item.name) &&
    (!item.probe.snapshot || recorded.references.includes(item.name))
  );
}

export interface Plan {
  /** Clear the page's records (`sbkCaptureReset`) before capturing. */
  reset: boolean;
  session: Session;
  /** The items still to capture, in order. */
  todo: Item[];
}

export function planRun(options: {
  items: Item[];
  session: Session | undefined;
  recorded: Recorded;
  fresh: boolean;
  now: Date;
  /** Items given up on in this run (`--unattended`), left out of what is still to capture. */
  failed?: Set<string>;
}): Plan {
  const { items, session, recorded, fresh, failed = new Set() } = options;
  const names = items.map((i) => i.name);
  const same = session !== undefined && session.names.join("\n") === names.join("\n");
  if (fresh || !same)
    return { reset: true, session: { names, started: options.now.toISOString() }, todo: items };
  const todo = items.filter((i) => !isCaptured(i, recorded) && !failed.has(i.name));
  return { reset: false, session, todo };
}

/**
 * What to do when capture.js stops: `reload` the Builder and resume (it loaded a stylesheet that
 * reorders the cascade, kept state from an earlier payload, or navigated away), `retry` without a
 * reload (a held state or the focus slipped), or give up (`fatal`): a fault a rerun won't fix.
 */
export function recoveryFor(error: string): "reload" | "retry" | "fatal" {
  if (
    /make the window wider|preview is \d+px wide|timed out waiting for the interaction/.test(error)
  )
    return "fatal";
  if (
    /reload|kept showing the previous payload|Execution context was destroyed|navigat/i.test(error)
  )
    return "reload";
  if (
    /lost focus|didn't hold|was lost during the snapshot|waiting for the Builder window/.test(error)
  )
    return "retry";
  return "fatal";
}
