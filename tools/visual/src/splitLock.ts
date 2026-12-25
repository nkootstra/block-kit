/**
 * Moves a branch from before the lock files (lock.ts), whose recordings are in one
 * fixtures/references.lock.json, to a lock file per fixture:
 *
 *   bun tools/visual/src/splitLock.ts
 *
 * Run it while merging main, which leaves the old file in place as a conflict. It copies an entry
 * only when that still fits its reference and payload and the fixture's own lock file has none that
 * does, so it neither takes main's newer entries back nor accepts a reference edited by hand. It
 * drops the entry of a reference that is gone when the old file doesn't have it either: the branch
 * removed both. Then it deletes the old file.
 */
import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  hashPayload,
  type Lock,
  type LockEntry,
  OLD_LOCK,
  payloadName,
  readLock,
  readPayloads,
  readReferences,
  sha256,
  writeLock,
} from "./lock";
import { FIXTURES } from "./paths";

/** The names of the references whose entries it copied and dropped; undefined without an old file. */
export async function splitLock(
  fixtures = FIXTURES,
): Promise<{ moved: string[]; dropped: string[] } | undefined> {
  const old = join(fixtures, OLD_LOCK);
  if (!(await Bun.file(old).exists())) return undefined;
  const [entries, lock, references, payloads] = await Promise.all([
    Bun.file(old).json() as Promise<Lock>,
    readLock(fixtures),
    readReferences(fixtures),
    readPayloads(fixtures),
  ]);
  const moved: string[] = [];
  for (const [name, html] of references) {
    if (!payloads.has(payloadName(name))) continue;
    const [reference, payload] = [sha256(html), hashPayload(payloads.get(payloadName(name)))];
    const fits = (entry?: LockEntry) => entry?.reference === reference && entry.payload === payload;
    const entry = entries[name];
    if (!entry || !fits(entry) || fits(lock[name])) continue;
    lock[name] = entry;
    moved.push(name);
  }
  const dropped = Object.keys(lock).filter((name) => !references.has(name) && !entries[name]);
  for (const name of dropped) delete lock[name];
  await writeLock(lock, fixtures);
  await rm(old);
  return { moved, dropped };
}

if (import.meta.main) {
  const done = await splitLock();
  if (!done) console.log(`nothing to move: there is no fixtures/${OLD_LOCK}`);
  else {
    console.log(`moved ${done.moved.length} entries to lock files next to their fixtures`);
    if (done.dropped.length > 0) {
      console.log(`dropped the entries of removed references:\n  ${done.dropped.join("\n  ")}`);
    }
  }
}
