/**
 * Whether `text` matches what's typed, as Slack's lists filter: case-insensitively, at the start of
 * the text or of any word in it (after a space, hyphen, bracket or other punctuation), never in the
 * middle of a word.
 */
export function matchesQuery(text: string, query: string): boolean {
  const q = query.toLowerCase();
  if (!q) return true;
  const t = text.toLowerCase();
  for (let i = t.indexOf(q); i !== -1; i = t.indexOf(q, i + 1)) {
    if (i === 0 || !/[\p{L}\p{N}]/u.test(t[i - 1]!)) return true;
  }
  return false;
}
