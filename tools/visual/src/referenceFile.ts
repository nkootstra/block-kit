/**
 * Reference snapshots are stored brotli-compressed, as `<name>.reference.html.br`: a snapshot is
 * 60 KB of inlined styles that compresses about 13 times, and nobody reads one as a diff. Every
 * reader and writer goes through this file, so a snapshot is plain text everywhere else, and
 * the lock files (lock.ts) hash that text, not the stored bytes.
 *
 * Writing is deterministic (fixed quality, window and mode), so recompressing an unchanged
 * snapshot gives the same file. Reading doesn't depend on it: any valid brotli stream loads.
 */
import { brotliCompressSync, brotliDecompressSync, constants } from "node:zlib";
import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Glob } from "bun";

export const REFERENCE_SUFFIX = ".reference.html.br";

export function compressReference(html: string): Uint8Array {
  const input = Buffer.from(html, "utf8");
  return brotliCompressSync(input, {
    params: {
      [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
      [constants.BROTLI_PARAM_LGWIN]: constants.BROTLI_MAX_WINDOW_BITS,
      [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_TEXT,
      [constants.BROTLI_PARAM_SIZE_HINT]: input.length,
    },
  });
}

export function decompressReference(bytes: Uint8Array): string {
  return brotliDecompressSync(bytes).toString("utf8");
}

/** The stored file of a reference (`<fixture>[@state]…`) under `fixtures`. */
export function referencePath(fixtures: string, name: string): string {
  return join(fixtures, `${name}${REFERENCE_SUFFIX}`);
}

export async function readReference(fixtures: string, name: string): Promise<string> {
  return decompressReference(await Bun.file(referencePath(fixtures, name)).bytes());
}

export async function writeReference(fixtures: string, name: string, html: string): Promise<void> {
  const file = referencePath(fixtures, name);
  await mkdir(dirname(file), { recursive: true });
  await Bun.write(file, compressReference(html));
}

export async function referenceExists(fixtures: string, name: string): Promise<boolean> {
  return Bun.file(referencePath(fixtures, name)).exists();
}

/** Every reference's name under `fixtures`, sorted. */
export async function listReferenceNames(fixtures: string): Promise<string[]> {
  const names: string[] = [];
  for await (const path of new Glob(`**/*${REFERENCE_SUFFIX}`).scan(fixtures)) {
    names.push(path.slice(0, -REFERENCE_SUFFIX.length));
  }
  return names.sort();
}

if (import.meta.main) {
  // bun tools/visual/src/referenceFile.ts <name>: print a reference's HTML, since git can't diff it.
  const name = process.argv[2];
  if (!name) {
    console.error("usage: bun tools/visual/src/referenceFile.ts <fixture>[@state][+variant]");
    process.exit(1);
  }
  const { FIXTURES } = await import("./paths");
  process.stdout.write(await readReference(FIXTURES, name));
}
