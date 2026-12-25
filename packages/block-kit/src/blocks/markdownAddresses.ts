import type { Link, PhrasingContent, Text } from "mdast";

/** What Slack wants right before a web address, or the start of the text: `"https://…"` is no link. */
const MAY_COME_BEFORE = /[\s*_~(]$/;
/** Web addresses after one of those, in text the parser found no link in. */
const ANY_ADDRESS = /(?<=[\s*_~(])(?:(?:https?|ftp):\/\/|www\.)[\p{L}\p{N}][^\s<]*/giu;
const FTP_ADDRESS = /(?<=[\s*_~(])ftp:\/\/[\p{L}\p{N}][^\s<]*/giu;
/** What the parser leaves out at the end of an address. */
const LEFT_OUT = /^[!"')*,.:;?_~]+/;

/** `address` without what doesn't belong to it at its end. A `;` does, and a `)` that closes a `(` in it. */
function trimAddress(address: string): string {
  let unopened = address.split(")").length - address.split("(").length;
  let end = address.length;
  for (; end > 0; end--) {
    const ch = address[end - 1] as string;
    if (ch === ")" && unopened > 0) unopened--;
    else if (!/[!"'*,.:?_~]/.test(ch)) break;
  }
  return address.slice(0, end);
}

/** A link to `typed`. Slack writes a `|` in it as `%7C`, in the address and in its text. */
function linkTo(typed: string): Link {
  const value = typed.replaceAll("|", "%7C");
  const url = /^www\./i.test(value) ? `http://${value}` : value;
  return { type: "link", url, children: [{ type: "text", value }] };
}

/** `value` with links for the web addresses in it that `pattern` finds. `before` is what comes before it. */
function linkText(value: string, before: string, pattern: RegExp): PhrasingContent[] {
  const nodes: PhrasingContent[] = [];
  const text = (before.at(-1) ?? " ") + value;
  let from = 1;
  for (const match of text.matchAll(pattern)) {
    if (match.index > from) nodes.push({ type: "text", value: text.slice(from, match.index) });
    const typed = trimAddress(match[0]);
    nodes.push(linkTo(typed));
    from = match.index + typed.length;
  }
  if (from < text.length || nodes.length === 0)
    nodes.push({ type: "text", value: text.slice(from) });
  return nodes;
}

/** The text of a link the parser made of a bare web address, not of `<...>` or `[...](...)`. */
function bareAddress(node: PhrasingContent, source: string): Text | undefined {
  if (node.type !== "link" || !/^https?:/i.test(node.url)) return undefined;
  const [text] = node.children;
  if (node.children.length !== 1 || text?.type !== "text") return undefined;
  if (text.value !== node.url && `http://${text.value}` !== node.url) return undefined;
  const start = node.position?.start.offset;
  return start !== undefined && /[<[]/.test(source[start] ?? "") ? undefined : text;
}

/** What comes right before a node, by the node before it. */
function endOf(node: PhrasingContent | undefined, before: string): string {
  switch (node?.type) {
    case undefined:
      return "";
    case "text":
      return node.value || before;
    case "break":
      return "\n";
    case "strong":
    case "emphasis":
    case "delete":
      return "*";
    case "html":
      // A comment shows nothing.
      return node.value.startsWith("<!--") ? before : ">";
    default:
      return ")";
  }
}

/**
 * Makes the bare web addresses in `nodes` links where Slack does, which is stricter than the parser
 * (extra/fidelity/markdown/bare-addresses): only after a space, `*`, `_`, `~`, `(` or nothing. It also
 * links `ftp://`, and takes in a `;` at the end.
 */
export function linkAddresses(nodes: PhrasingContent[], source: string): PhrasingContent[] {
  const linked: PhrasingContent[] = [];
  let before = "";
  for (const [i, node] of nodes.entries()) {
    const address = bareAddress(node, source);
    if (address && before && !MAY_COME_BEFORE.test(before)) {
      linked.push(...linkText(address.value, before, ANY_ADDRESS));
    } else if (address) {
      const next = nodes[i + 1];
      const after = next?.type === "text" ? (LEFT_OUT.exec(next.value)?.[0] ?? "") : "";
      const typed = after.includes(";") ? trimAddress(address.value + after) : address.value;
      linked.push({ ...node, ...linkTo(typed) });
      const taken = typed.length - address.value.length;
      if (taken > 0 && next?.type === "text") next.value = next.value.slice(taken);
    } else if (node.type === "text") {
      linked.push(...linkText(node.value, before, FTP_ADDRESS));
    } else {
      linked.push(node);
    }
    before = endOf(address && linked.at(-1)?.type === "text" ? address : node, before);
  }
  return linked;
}
