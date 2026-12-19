/**
 * The @font-face rules compare.ts gives a page. A snapshot only records the fonts Slack had loaded
 * by then, and a few were taken before Lato Black arrived, so their bold sender names would fall
 * back to a faux bold. Every snapshot's faces are therefore pooled (one per family, weight and
 * style) and each page gets the full set.
 *
 * Every reference records Lato 3 (`lato-3-lato-<weight>-<hash>.woff2`), the Lato the package ships
 * (packages/block-kit/fonts), and ours is drawn with the package's own. A reference on any other
 * Lato, the one before (`lato-regular-<hash>.woff2`) or a later one, would measure our rendering
 * against glyphs we don't ship, so it's refused rather than given files of its own.
 */
const FACE = /@font-face \{[^}]*\}/g;

/** Lato 3 files are named `lato-3-lato-<weight>-<hash>.woff2`. */
const LATO_3 = /\/lato-3-lato-[^/"')]*$/;

/** Each Slack-Lato file a snapshot records that isn't Lato 3, once each. */
export function otherLato(html: string): string[] {
  const files = (html.match(FACE) ?? [])
    .filter((face) => face.includes("Slack-Lato"))
    .map((face) => /src:\s*url\(["']?([^"')]+)/.exec(face)?.[1] ?? face)
    .filter((url) => !LATO_3.test(url))
    .map((url) => url.split("/").pop()!);
  return [...new Set(files)];
}

/**
 * Throws when any of the references records a Lato other than Lato 3, listing each one with its
 * files. Only for Slack's snapshots: the package's own fonts.css registers Slack-Lato too, from
 * files of its own.
 */
export function assertLato3(references: Iterable<readonly [string, string]>): void {
  const found = [...references].flatMap(([name, html]) => {
    const files = otherLato(html);
    return files.length > 0 ? [`  ${name}: ${files.join(", ")}\n`] : [];
  });
  if (found.length === 0) return;
  throw new Error(
    "References record a Lato other than Lato 3, the one the package ships " +
      `(packages/block-kit/fonts):\n${found.join("")}` +
      "Ours is drawn with the package's Lato, so the comparison would measure it against glyphs " +
      "we don't ship. Recapture them; if Slack serves another Lato now, ship that in the package " +
      "and update fontFaces.ts first.",
  );
}

/**
 * Snapshots taken before snapshot.js told Lato's bold italic (lato-3-lato-italic-bold-) from its
 * italic recorded it as weight 400, where it shadowed or replaced the italic; it's weight 700.
 */
function fixed(face: string): string {
  return face.includes("/lato-3-lato-italic-bold-")
    ? face.replace(/font-weight: 400;/, "font-weight: 700;")
    : face;
}

/** A face's identity without its file: family, weight, style and range. */
const keyOf = (face: string) => face.replace(/src:[^;]*;?/, "");

/** Collects every snapshot's faces, one at a time so the snapshots needn't all be held at once. */
export class FontPools {
  private pool = new Map<string, string>();

  /** Adds a reference's faces; throws when it records a Lato other than Lato 3. */
  add(name: string, html: string): void {
    assertLato3([[name, html]]);
    for (const recorded of html.match(FACE) ?? []) {
      const face = fixed(recorded);
      if (!this.pool.has(keyOf(face))) this.pool.set(keyOf(face), face);
    }
  }

  /** The pooled faces a reference page gets. */
  faces(): string {
    return [...this.pool.values()].join("\n");
  }

  /**
   * The faces our rendering gets: the pooled ones without Slack-Lato, which the package ships
   * itself (fonts/fonts.css), so the comparison measures the font a user of the package gets.
   */
  ourFaces(): string {
    return [...this.pool.values()].filter((face) => !face.includes("Slack-Lato")).join("\n");
  }
}
