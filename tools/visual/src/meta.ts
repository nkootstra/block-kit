/**
 * Reads the meta a reference snapshot carries: the JSON snapshot.js writes into the document's
 * `<script type="application/json" id="sbk-reference-meta">` (the payload shown, the width, the
 * targets, scrollers, motion and whatever else the capture recorded).
 */

/** The meta's script element; the first group is its JSON text. */
export const META_SCRIPT = /<script[^>]*\bid="sbk-reference-meta"[^>]*>([\s\S]*?)<\/script>/;

/** The meta's JSON text, or undefined for a document without one. */
export const metaJson = (html: string): string | undefined => META_SCRIPT.exec(html)?.[1];

/** The meta, or undefined for a document without one. Throws when the meta isn't JSON. */
export function readMeta<T = Record<string, unknown>>(html: string): T | undefined {
  const json = metaJson(html);
  return json === undefined ? undefined : (JSON.parse(json) as T);
}
