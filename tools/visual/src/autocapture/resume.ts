/**
 * Resuming a capture. capture.js writes every reference and recording to the Builder page's
 * IndexedDB as it's recorded, so what a stopped run captured survives a reload, a crash or Ctrl-C.
 * Those records only count for the run that made them: the runner keeps the item list it started,
 * with a hash of each item's payload, in a session file next to the profile. A later run of the
 * same items resumes it, recapturing any item whose payload changed in between. Any other start
 * clears the records first: other items, `--fresh`, or a session that ended by importing. A run
 * that doesn't import (the default; `--import` imports) keeps its session, so the next run of the
 * same items exports it again.
 */
import { hashPayload } from "../lock";
import type { Item } from "./items";

export interface Session {
  names: string[];
  /** `hashPayload` of each item's payload when it was captured, by name. */
  hashes: Record<string, string>;
  started: string;
}

/** The names of what capture.js has recorded (`window.sbkCaptureOutput`). */
export interface Recorded {
  references: string[];
  behaviour: string[];
}

export function isCaptured(item: Item, recorded: Recorded): boolean {
  const references = item.references ?? (item.probe?.snapshot || !item.probe ? [item.name] : []);
  const all = references.every((name) => recorded.references.includes(name));
  // A probe run in another theme or width only takes snapshots; it records no behaviour. One at
  // +full does, kept under the name without it, as capture.js keys every recording.
  const snapshotOnly = /\+(dark|mobile)/.test(item.name);
  const recording = item.name.replace(/\+(mobile|full|dark)/g, "");
  return all && (!item.probe || snapshotOnly || recorded.behaviour.includes(recording));
}

export interface Plan {
  /** Clear the page's records (`sbkCaptureReset`) before capturing. */
  reset: boolean;
  /**
   * Items whose payload changed since the session captured them: drop their records
   * (browser.ts `forget`) before capturing, so the old capture can't be exported under the new
   * payload. Their names are already in `todo`.
   */
  forget: string[];
  session: Session;
  /** The items still to capture, in order. */
  todo: Item[];
}

const hashes = (items: Item[]) =>
  Object.fromEntries(items.map((i) => [i.name, hashPayload(i.payload)]));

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
  const now = hashes(items);
  const same =
    session !== undefined && !!session.hashes && session.names.join("\n") === names.join("\n");
  if (fresh || !same)
    return {
      reset: true,
      forget: [],
      session: { names, hashes: now, started: options.now.toISOString() },
      todo: items,
    };
  const forget = names.filter((name) => session.hashes[name] !== now[name]);
  const todo = items.filter(
    (i) => (forget.includes(i.name) || !isCaptured(i, recorded)) && !failed.has(i.name),
  );
  return { reset: false, forget, session: { ...session, hashes: now }, todo };
}

/**
 * Whether capture.js stopped because the Builder didn't draw the item's payload. Checked before any
 * other error: the Builder's own message follows, and can have any words in it.
 */
export const payloadNotDrawn = (error: string) =>
  /^(Error: )?[^:]+: the Builder (rejected the payload|drew none of the payload's blocks)/.test(
    error,
  );

/** Whether capture.js stopped because Slack's server failed to check the payload: not its fault. */
export const serverFailed = (error: string) =>
  /^(Error: )?[^:]+: Slack's server didn't check the payload/.test(error);

/**
 * What to do when capture.js stops: `reload` the Builder and resume (it loaded a stylesheet that
 * reorders the cascade, kept an earlier payload or its state, or navigated away, or Slack's server
 * failed), `retry` without a
 * reload (a held state or the focus slipped), `skip` the item (the Builder doesn't draw its payload,
 * and won't next time), or give up (`fatal`): a fault a rerun won't fix.
 */
export function recoveryFor(error: string): "reload" | "retry" | "skip" | "fatal" {
  if (payloadNotDrawn(error)) return "skip";
  if (serverFailed(error)) return "reload";
  if (
    /make the window wider|preview is \d+px wide|timed out waiting for the interaction/.test(error)
  )
    return "fatal";
  if (
    /reload|stalled: no progress|(kept showing|still showed) the previous payload|Execution context was destroyed|navigat/i.test(
      error,
    )
  )
    return "reload";
  if (
    /lost focus|didn't hold|was lost during the snapshot|waiting for the Builder window/.test(error)
  )
    return "retry";
  return "fatal";
}
