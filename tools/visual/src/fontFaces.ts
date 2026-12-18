/**
 * The @font-face rules compare.ts gives a page. A snapshot only records the fonts Slack had loaded
 * by then, and a few were taken before Lato Black arrived, so their bold sender names would fall
 * back to a faux bold. Every snapshot's faces are therefore pooled (one per family, weight and
 * style) and each page gets the full set.
 *
 * Slack serves Lato in generations (`lato-regular-<hash>.woff2`, then `lato-3-lato-regular-<hash>`
 * after it moved to Lato 3), so a pool per generation keeps a reference on the files its own
 * snapshot used. A single pool kept whichever file it met first and gave it to every reference,
 * which put references of one generation on another's glyphs while a recapture was half done.
 */
const FACE = /@font-face \{[^}]*\}/g;

/** Lato 3 files are named `lato-3-lato-<weight>-<hash>.woff2`; the generation before them has no number. */
export function generationOf(face: string): number | undefined {
  if (!face.includes("Slack-Lato")) return undefined;
  return /\/lato-3-/.test(face) ? 3 : 2;
}

/**
 * Snapshots taken before snapshot.js told Lato's bold italic (lato-italic-bold-) from its italic
 * recorded it as weight 400, where it shadowed or replaced the italic; it's weight 700.
 */
function fixed(face: string): string {
  return face.includes("/lato-italic-bold-") || face.includes("/lato-3-lato-italic-bold-")
    ? face.replace(/font-weight: 400;/, "font-weight: 700;")
    : face;
}

/** When a snapshot was taken (`capturedAt` in its meta), as a sortable ISO string. */
const capturedAt = (html: string): string | undefined => html.match(/"capturedAt":"([^"]+)"/)?.[1];

/** A face's identity without its file: family, weight, style and range. */
const keyOf = (face: string) => face.replace(/src:[^;]*;?/, "");

/** Collects every snapshot's faces, one at a time so the snapshots needn't all be held at once. */
export class FontPools {
  private shared = new Map<string, string>();
  private lato = new Map<number, Map<string, string>>();
  private newest = 0;
  /** When each snapshot that recorded Lato was taken, and in which generation. */
  private seen: { at: string; generation: number }[] = [];

  add(html: string): void {
    const at = capturedAt(html);
    const own = this.generationOf(html);
    if (at !== undefined && own !== undefined) this.seen.push({ at, generation: own });
    for (const recorded of html.match(FACE) ?? []) {
      const face = fixed(recorded);
      const generation = generationOf(face);
      if (generation === undefined) {
        if (!this.shared.has(keyOf(face))) this.shared.set(keyOf(face), face);
        continue;
      }
      this.newest = Math.max(this.newest, generation);
      const pool = this.lato.get(generation) ?? new Map<string, string>();
      this.lato.set(generation, pool);
      if (!pool.has(keyOf(face))) pool.set(keyOf(face), face);
    }
  }

  /**
   * The faces our rendering gets: the reference's, except for Slack-Lato when the reference was
   * captured with Lato 3, which the package ships itself (fonts/fonts.css), so the comparison
   * measures the font a user of the package gets. A reference of the generation before it can't
   * be matched by Lato 3 and keeps being given the files it was drawn with, until it's recaptured.
   */
  ourFacesFor(html: string): string {
    if ((this.generationOf(html) ?? this.generationAt(capturedAt(html))) !== 3) {
      return this.facesFor(html);
    }
    return this.facesFor(html)
      .split("\n")
      .filter((face) => !face.includes("Slack-Lato"))
      .join("\n");
  }

  /**
   * The generation Slack served when a snapshot that recorded no Lato was taken: that of the latest
   * snapshot taken before it that did. Without this, the first recaptured reference would hand
   * every such reference the newest generation, which draws them wider than they were captured
   * (a sender name wraps) until each one is recaptured. Undefined when nothing earlier recorded Lato.
   */
  private generationAt(at: string | undefined): number | undefined {
    if (at === undefined) return undefined;
    let found: { at: string; generation: number } | undefined;
    for (const seen of this.seen) if (seen.at <= at && (!found || seen.at > found.at)) found = seen;
    return found?.generation;
  }

  /**
   * The Lato generation compare.ts draws a reference with: that of its own faces, or, when it
   * recorded none, that of the latest snapshot taken before it that did.
   */
  generationFor(html: string): number | undefined {
    return this.generationOf(html) ?? this.generationAt(capturedAt(html));
  }

  private generationOf(html: string): number | undefined {
    return (html.match(FACE) ?? []).map(generationOf).find((g) => g !== undefined);
  }

  /** The pooled faces for a reference: its own Lato generation's, with the other families'. */
  facesFor(html: string): string {
    const own = this.generationOf(html) ?? this.generationAt(capturedAt(html));
    // A reference that recorded no Lato at all gets the newest, which is what Slack serves today.
    const pool = this.lato.get(own ?? this.newest);
    return [...this.shared.values(), ...(pool?.values() ?? [])].join("\n");
  }
}
