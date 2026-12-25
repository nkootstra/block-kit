import type { Link, PhrasingContent, Text } from "mdast";

/**
 * What Slack makes no link after: a letter, an emoji or one of these marks
 * (extra/fidelity/markdown/bare-addresses, bare-addresses-edges). After anything else the parser decides.
 * A letter can end in a mark (`\p{M}`), as in Hindi and Thai, and so can an emoji (a keycap). A flag ends in a
 * regional indicator or, as Scotland's, in U+E007F.
 */
const NO_LINK_AFTER =
  /[\p{L}\p{M}\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\u{E007F}"'[{,:=/]$/u;
/** Web addresses in text that the parser took for one link. */
const ANY_ADDRESS = /(?<=[\s*_~(])(?:(?:https?|ftp):\/\/|www\.)[\p{L}\p{N}][^\s<]*/giu;
const FTP_ADDRESS = /(?<=[\s*_~(])ftp:\/\/[\p{L}\p{N}][^\s<]*/giu;
/** Slack leaves an address with a user name in it as text (extra/fidelity/markdown/short-links). */
const WITH_USER = /^https?:\/\/[^/?#]*@/i;
const ENTITY_AT_END = /&[a-z\d]+;$/i;

/**
 * `address` without the punctuation at its end. A `;` belongs to it, with all that stands before that, and
 * so does a `)` that closes a `(` in it.
 */
function trimAddress(address: string): string {
  let unopened = address.split(")").length - address.split("(").length;
  let end = address.length;
  while (end > 0) {
    const ch = address[end - 1] as string;
    const entity = ch === ";" && ENTITY_AT_END.exec(address.slice(Math.max(0, end - 40), end));
    if (entity) end -= entity[0].length;
    else if (ch === ")" && unopened > 0) {
      unopened--;
      end--;
    } else if (/[!"'*,.:?_~]/.test(ch)) end--;
    else break;
  }
  return address.slice(0, end);
}

const decodeAmpersands = (text: string) => text.replaceAll("&amp;", "&");

/** The characters Slack's three escapes stand for, which are read in any text but not in an address. */
const decodeEscapes = (text: string) =>
  decodeAmpersands(text.replaceAll("&lt;", "<").replaceAll("&gt;", ">"));

/** A link to `typed`. Slack writes a `|` in it as `%7C`, in the address and in its text. */
function linkTo(typed: string): Link {
  const value = typed.replaceAll("|", "%7C");
  const url = decodeAmpersands(/^www\./i.test(value) ? `http://${value}` : value);
  return { type: "link", url, children: [{ type: "text", value }] };
}

/**
 * `value` with links for the web addresses in it that `pattern` finds. `before` is what comes before it.
 * With `goesOn`, a link comes right after it, so an address at its end isn't whole: `ftp://a:b@example.com`.
 */
function linkText(
  value: string,
  before: string,
  pattern: RegExp,
  goesOn = false,
): PhrasingContent[] {
  const nodes: PhrasingContent[] = [];
  const text = (before.at(-1) ?? " ") + value;
  let from = 1;
  for (const match of text.matchAll(pattern)) {
    if (goesOn && match.index + match[0].length === text.length) break;
    const typed = trimAddress(match[0]);
    if (WITH_USER.test(typed)) continue;
    if (match.index > from) nodes.push({ type: "text", value: text.slice(from, match.index) });
    nodes.push(linkTo(typed));
    from = match.index + typed.length;
  }
  if (from < text.length || nodes.length === 0)
    nodes.push({ type: "text", value: text.slice(from) });
  return nodes;
}

/** The text of a link the parser made of a bare web address, not of `<...>` or `[...](...)`. */
function bareAddress(node: PhrasingContent, source: string): Text | undefined {
  if (node.type !== "link" || !/^https?:/i.test(node.url) || WITH_USER.test(node.url))
    return undefined;
  const [text] = node.children;
  if (node.children.length !== 1 || text?.type !== "text") return undefined;
  if (text.value !== node.url && `http://${text.value}` !== node.url) return undefined;
  const start = node.position?.start.offset;
  return start !== undefined && /[<[]/.test(source[start] ?? "") ? undefined : text;
}

/** What the parser left out of the end of `address`, as typed, but Slack takes in: all up to a `;`. */
function restOf(
  address: string,
  node: PhrasingContent,
  next: PhrasingContent | undefined,
  source: string,
): string {
  const end = node.position?.end.offset;
  if (end === undefined || next?.type !== "text") return "";
  const after = /^[^\s<]*/.exec(source.slice(end))?.[0] ?? "";
  if (!after.includes(";")) return "";
  const rest = trimAddress(address + after).slice(address.length);
  return rest.endsWith(";") && next.value.startsWith(decodeAmpersands(rest)) ? rest : "";
}

/**
 * Makes the bare web addresses in `nodes` links where Slack does (extra/fidelity/markdown/bare-addresses,
 * bare-addresses-edges), which isn't everywhere the parser does. It also links `ftp://`.
 */
export function linkAddresses(nodes: PhrasingContent[], source: string): PhrasingContent[] {
  const linked: PhrasingContent[] = [];
  let before = "";
  for (const [i, node] of nodes.entries()) {
    const next = nodes[i + 1];
    const address = bareAddress(node, source);
    if (address) {
      const rest = restOf(address.value, node, next, source);
      const typed = address.value + rest;
      if (rest && next?.type === "text")
        next.value = next.value.slice(decodeAmpersands(rest).length);
      if (/^http/i.test(typed) && NO_LINK_AFTER.test(before))
        linked.push(
          ...linkText(typed, before, ANY_ADDRESS).map((piece) =>
            piece.type === "text" ? { ...piece, value: decodeEscapes(piece.value) } : piece,
          ),
        );
      else linked.push({ ...node, ...linkTo(typed) });
    } else if (node.type === "text") {
      linked.push(...linkText(node.value, before, FTP_ADDRESS, next?.type === "link"));
    } else {
      linked.push(node);
    }
    before = node.type === "text" ? node.value : "";
  }
  return linked;
}
