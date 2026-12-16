/** Writing what the Builder page kept in IndexedDB, whatever way the run ended. */

export type ExportKind = "finished" | "partial" | "export";

/** `test-results/capture/<this>`: a stopped run is `-partial`, `--export` of the session `-export`. */
export const exportFileName = (stamp: string, kind: ExportKind) =>
  `block-kit-refs-${stamp}${kind === "finished" ? "" : `-${kind}`}.json`;

/**
 * Reads a string of `length` characters from the page in slices of `size`: the whole capture of a
 * full run is over 100 MB of JSON, more than one `page.evaluate` should carry back.
 */
export async function readInChunks(
  length: number,
  size: number,
  read: (from: number, to: number) => Promise<string>,
): Promise<string> {
  const parts: string[] = [];
  for (let from = 0; from < length; from += size)
    parts.push(await read(from, Math.min(from + size, length)));
  return parts.join("");
}
