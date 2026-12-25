/**
 * Moves a branch from before the lock files (lock.ts), whose recordings are in one
 * fixtures/references.lock.json, to a lock file per fixture:
 *
 *   bun tools/visual/src/splitLock.ts
 *
 * Run it while merging main, which leaves the old file in place as a conflict. It copies an entry
 * only when that still fits its reference and payload and the fixture's own lock file has none that
 * does, so it neither takes main's newer entries back nor accepts a reference edited by hand. Then
 * it deletes the old file.
 */
import { rm } from "node:fs/promises";
import { join } from "node:path";
import {
  hashPayload,
  type Lock,
  type LockEntry,
  payloadName,
  readLock,
  readPayloads,
  readReferences,
  sha256,
  writeLock,
} from "./lock";
import { FIXTURES } from "./paths";

/** The names of the references whose entries it copied. */
export async function splitLock(fixtures = FIXTURES): Promise<string[]> {
  const old = join(fixtures, "references.lock.json");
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
  await writeLock(lock, fixtures);
  await rm(old);
  return moved;
}

if (import.meta.main) {
  const moved = await splitLock();
  console.log(`moved ${moved.length} entries to lock files next to their fixtures`);
}
