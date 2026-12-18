/**
 * A stable sample of the references: `--sample=1/4` keeps a name when a hash of the name falls in
 * the first quarter, so whether a reference is in the sample never depends on the others. CI's
 * hinting-on comparison keeps its baseline for this sample; dealing names out by position, as
 * `shard` does, would reshuffle it whenever a pull request adds or removes a reference.
 */
export function sample<T extends string>(names: readonly T[], spec: string | undefined): T[] {
  if (spec === undefined) return [...names];
  const match = /^1\/(\d+)$/.exec(spec);
  const count = Number(match?.[1]);
  if (!match || count < 1)
    throw new Error(`--sample takes 1/<count> with count >= 1, not "${spec}"`);
  return names.filter((name) => fnv1a(name) % count === 0);
}

/** FNV-1a, 32 bits: a fast hash that spreads similar names well. */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}
