import { emailAt, hostFinder } from "./addresses";
import type { InlineNode, MrkdwnNode, Root } from "./ast";

export interface ParseOptions {
  /**
   * Mirrors the `verbatim` flag on Slack text objects. When `false` (Slack's default),
   * bare URLs are turned into links. When `true`, only explicit `<...>` markup is linked.
   */
  verbatim?: boolean;
  /**
   * Whether `*bold*`, `_italic_`, `~strike~`, code and quotes are formatted. A confirm dialog leaves
   * them as typed, and still reads links, mentions, dates and emoji.
   */
  formatting?: boolean;
  /**
   * Whether a `:name:` is an emoji. One that isn't stays in the text around it, as typed. Without
   * this every shortcode becomes an emoji node.
   */
  isEmoji?: (name: string) => boolean;
}

type Marker = "*" | "_" | "~";

const MARKER_TYPES = { "*": "bold", _: "italic", "~": "strike" } as const;

/**
 * What `<...>` links to: any scheme with `//`, `mailto:` and `tel:`, not `<std::vector>`, `<a:b>` or
 * `<javascript:...>` (extra/section/brackets-in-code, link-schemes).
 */
const LINK_TARGET_RE = /^(?:[a-z][a-z0-9+.-]*:\/\/|mailto:|tel:)/i;

/** `:name:`, but not the `:https:` of `{u:https://example.com}` (extra/section/url-ends). */
const EMOJI_RE = /^:([a-z0-9_+'-]+):(?!\/\/)(?::skin-tone-([2-6]):)?/i;
/**
 * The start and host of a URL typed without `<` and `>`. The host starts with a letter, a digit, `_` or
 * an IPv6 address: `http://$HOST` and `https://🍕.example` are no links
 * (extra/section/urls-in-code). A mark that can't be in a host ends the URL, as in
 * `https://example.com,b` (extra/section/url-ends, url-ends-more).
 */
const BARE_HOST_RE =
  /^(?:https?|ftp):\/\/(?=[\p{L}\p{N}_]|\[[\da-f:]+\])(?:\[[\da-f:]+\]|[\p{L}\p{M}\p{N}_.:;@+%-])+/iu;
/**
 * What can end the path after a host: a space, `>`, an escaped `<` or `>` (Slack wants those as `&lt;`
 * and `&gt;`), a typed `\n`, or a mention or date in `<...>` (extra/section/mention-after-address).
 * A quote or bracket ends it only when it closes one from before the URL.
 */
const PATH_MARK_RE = /[\s>]|&[lg]t;|\\n|<[@#!]|["'()[\]{}]/g;
/** Punctuation a bare URL's host doesn't end with: `see https://slack.com.` links without the period. */
const AFTER_HOST = new Set([".", ":", ";", "_"]);
/** The same for its path, which can end with a `;` or `_`. */
const AFTER_PATH = new Set([".", ",", ":", "!", "?", "…", "`", "“", "”", "‘", "’"]);
const CLOSERS: Record<string, string> = { "(": ")", "[": "]", "{": "}" };

/** `text` without the characters of `marks` at its end. */
function trimEnd(text: string, marks: ReadonlySet<string>): string {
  let end = text.length;
  while (end > 0 && marks.has(text[end - 1] as string)) end--;
  return text.slice(0, end);
}

/**
 * Where the path that starts at `from` ends, before `trimPath`. It reads no further than that end, so
 * compact text with many URLs takes linear time.
 */
function pathEnd(
  text: string,
  from: number,
  before: string | undefined,
  isOpen: (closer: string) => boolean,
): number {
  if (!/[/?#]/.test(text[from] ?? "")) return from;
  const depth: Record<string, number> = {};
  PATH_MARK_RE.lastIndex = from;
  for (let match = PATH_MARK_RE.exec(text); match; match = PATH_MARK_RE.exec(text)) {
    const mark = match[0];
    if (mark === '"' || mark === "'") {
      if (mark === before) return match.index;
    } else if (CLOSERS[mark]) {
      depth[CLOSERS[mark]] = (depth[CLOSERS[mark]] ?? 0) + 1;
    } else if (mark === ")" || mark === "]" || mark === "}") {
      if (depth[mark]) depth[mark]--;
      else if (isOpen(mark)) return match.index;
    } else {
      return match.index;
    }
  }
  return text.length;
}

/**
 * A bare URL's path without what doesn't belong to it at its end (extra/section/url-ends,
 * url-ends-more): punctuation, a quote without its other half, or a single `)`.
 */
function trimPath(enclosed: string): string {
  let kept = trimEnd(enclosed, AFTER_PATH);
  for (let quote = kept.at(-1); quote === '"' || quote === "'"; quote = kept.at(-1)) {
    if (kept.split(quote).length % 2 === 1) break;
    kept = trimEnd(kept.slice(0, -1), AFTER_PATH);
  }
  // `/a)` ends before the `)`, but `/a(b)`, `/a).` and `/a")` keep it.
  const isLone = kept === enclosed && !kept.includes("(") && /[^"']\)$/.test(kept);
  return isLone ? kept.slice(0, -1) : kept;
}

/**
 * Which brackets are open at an index of `text`, by the mark that closes them, counted per line. It
 * counts the whole text once, the first time it is asked.
 */
function openBrackets(text: string): (i: number, closer: string) => boolean {
  const bits: Record<string, number> = { ")": 1, "]": 2, "}": 4 };
  let open: Uint8Array | undefined;
  return (i, closer) => {
    if (!open) {
      open = new Uint8Array(text.length);
      let depth: Record<string, number> = {};
      for (let j = 0; j < text.length; j++) {
        const ch = text[j] as string;
        for (const mark in bits) if (depth[mark]) open[j]! |= bits[mark]!;
        if (ch === "\n") depth = {};
        else if (CLOSERS[ch]) depth[CLOSERS[ch]] = (depth[CLOSERS[ch]] ?? 0) + 1;
        else if (depth[ch]) depth[ch]--;
      }
    }
    return Boolean((open[i] ?? 0) & (bits[closer] ?? 0));
  };
}

/** Parses Slack mrkdwn into an AST. Never throws: malformed markup is kept as text. */
export function parse(input: string, options: ParseOptions = {}): Root {
  const children =
    options.formatting === false ? parseInline(input, options) : parseBlocks(input, options);
  return { type: "root", children };
}

export function decodeEntities(text: string): string {
  return text.replace(/&(amp|lt|gt);/g, (_, name: string) =>
    name === "amp" ? "&" : name === "lt" ? "<" : ">",
  );
}

function parseBlocks(input: string, options: ParseOptions): MrkdwnNode[] {
  const nodes: MrkdwnNode[] = [];
  let rest = input;

  while (rest.length > 0) {
    const open = rest.indexOf("```");
    const close = open === -1 ? -1 : rest.indexOf("```", open + 3);
    if (open === -1 || close === -1) {
      nodes.push(...parseQuotes(rest, options, { afterBlock: nodes.length > 0 }));
      break;
    }
    if (open > 0)
      nodes.push(
        ...parseQuotes(stripTrailingNewline(rest.slice(0, open)), options, {
          afterBlock: nodes.length > 0,
          beforeBlock: true,
        }),
      );
    const value = rest.slice(open + 3, close);
    // Slack drops a single newline directly after the opening and before the closing fence.
    const code = trimFenceNewlines(value);
    const children = parseCodeParts(code, options);
    nodes.push({
      type: "preformatted",
      value: decodeEntities(code),
      ...(children ? { children } : {}),
    });
    rest = stripLeadingNewline(rest.slice(close + 3));
  }

  return nodes;
}

/**
 * Splits text into runs of quoted and unquoted lines. The break between a line and a quote or a code
 * block isn't in the text, unless there is an empty line between the two: then all of them are.
 * `afterBlock` and `beforeBlock`: whether the text stands next to a code block.
 */
function parseQuotes(
  text: string,
  options: ParseOptions,
  { afterBlock = false, beforeBlock = false }: { afterBlock?: boolean; beforeBlock?: boolean } = {},
): MrkdwnNode[] {
  const nodes: MrkdwnNode[] = [];
  const lines = text.split("\n");
  let plain: string[] = [];
  let quoted: string[] = [];
  // Where a quoted line starts right after its `>`, without a space, in the lines joined.
  let quotedLength = 0;
  let afterMark = new Set<number>();
  const addQuoted = (line: string, rest: string) => {
    if (line[line.length - rest.length - 1] !== " ") afterMark.add(quotedLength);
    quoted.push(rest);
    quotedLength += rest.length + 1;
  };

  const flushPlain = (blockFollows: boolean) => {
    if (plain.length === 0) return;
    const blockBefore = afterBlock || nodes.length > 0;
    const text = plain.join("\n");
    // With a block on one side only, a single empty line is the break at the start or end of the text.
    if (text !== "" || (blockBefore && blockFollows)) {
      const above = plain[0] === "" && blockBefore ? "\n" : "";
      const below = plain.at(-1) === "" && blockFollows ? "\n" : "";
      nodes.push(...parseInline(above + text + below, options));
    }
    plain = [];
  };
  const flushQuoted = () => {
    if (quoted.length === 0) return;
    nodes.push({ type: "quote", children: parseInline(quoted.join("\n"), options, afterMark) });
    quoted = [];
    quotedLength = 0;
    afterMark = new Set();
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string;
    const multi = matchQuotePrefix(line, true);
    if (multi !== null) {
      flushPlain(true);
      addQuoted(line, multi);
      quoted.push(...lines.slice(i + 1));
      break;
    }
    const single = matchQuotePrefix(line, false);
    if (single !== null) {
      flushPlain(true);
      addQuoted(line, single);
    } else {
      flushQuoted();
      plain.push(line);
    }
  }
  flushPlain(beforeBlock);
  flushQuoted();
  return nodes;
}

/** Returns the line without its quote prefix, or null when it isn't a quote line. */
function matchQuotePrefix(line: string, multi: boolean): string | null {
  const gt = "(?:>|&gt;)";
  const re = multi ? new RegExp(`^${gt}{3} ?`) : new RegExp(`^${gt} ?`);
  const match = re.exec(line);
  return match ? line.slice(match[0].length) : null;
}

/**
 * `afterMark`: where in `text` a quote's `>` came right before. `mark`: the mark around `text`, when it is
 * the inside of a formatted span.
 */
function parseInline(
  text: string,
  options: ParseOptions,
  afterMark?: ReadonlySet<number>,
  mark?: Marker,
): InlineNode[] {
  const nodes: InlineNode[] = [];
  let buffer = "";
  let i = 0;
  const formatting = options.formatting !== false;
  const nextIndex = indexFinder(text);
  const addressAt = options.verbatim ? noAddress : addressFinder(text, mark);
  const closers = closerFinder(text, addressAt);

  const flush = () => {
    if (buffer) pushText(nodes, decodeEntities(buffer));
    buffer = "";
  };

  while (i < text.length) {
    const ch = text[i] as string;
    const prev = text[i - 1];

    if (formatting && ch === "`") {
      const end = codeEnd(nextIndex, i + 1);
      if (end > i + 1) {
        flush();
        nodes.push(parseCode(text.slice(i + 1, end), options));
        i = end + 1;
        continue;
      }
    }

    if (ch === "<") {
      const end = nextIndex(">", i + 1);
      if (end !== -1) {
        const node = parseAngle(text.slice(i + 1, end), options);
        if (node) {
          flush();
          nodes.push(node);
          i = end + 1;
          continue;
        }
      }
    }

    // Before the marks: the `_` of `_example.com now_` belongs to the host.
    const address = addressAt(i);
    if (address) {
      const { typed, kind } = address;
      if (followsEscapedBracket(text, i) || (kind !== "host" && afterMark?.has(i))) buffer += typed;
      else {
        flush();
        nodes.push(bareLink(address));
      }
      i += typed.length;
      continue;
    }

    if (formatting && (ch === "*" || ch === "_" || ch === "~")) {
      if (isBoundary(prev)) {
        const end = closers(i, ch);
        if (end !== -1) {
          flush();
          nodes.push({
            type: MARKER_TYPES[ch],
            children: parseInline(text.slice(i + 1, end), options, undefined, ch),
          });
          i = end + 1;
          continue;
        }
      }
    }

    if (ch === ":") {
      const match = EMOJI_RE.exec(text.slice(i));
      if (match) {
        const name = (match[1] as string).toLowerCase();
        const skinTone = match[2] ? Number(match[2]) : undefined;
        if (options.isEmoji?.(name) === false) {
          buffer += match[0];
        } else {
          flush();
          nodes.push({ type: "emoji", name, ...(skinTone ? { skinTone } : {}) });
        }
        i += match[0].length;
        continue;
      }
    }

    buffer += ch;
    i++;
  }

  flush();
  return nodes;
}

interface Address {
  /** As typed, with its entities. */
  typed: string;
  kind: "url" | "host" | "email";
}

/**
 * Finds the address that starts at an index of `text`: a URL, a host such as `example.com/a`, or an
 * email. `mark` is what stands around the text when it is the inside of a formatted span.
 */
function addressFinder(text: string, mark?: string): (i: number) => Address | undefined {
  const isOpen = openBrackets(text);
  const hostAt = hostFinder(text, mark);
  return (i) => {
    const before = text[i - 1] ?? mark;
    const email = emailAt(text, i, before);
    if (email) return { typed: email, kind: "email" };
    const scheme = isBoundary(before) && /[hf]/i.test(text[i] as string);
    const url = scheme ? BARE_HOST_RE.exec(text.slice(i))?.[0] : undefined;
    const host = url ?? hostAt(i, before);
    if (!host) return undefined;
    const from = i + host.length;
    const end = pathEnd(text, from, before, (closer) => isOpen(i, closer));
    const kept = trimPath(text.slice(from, end));
    return {
      typed: kept ? host + kept : trimEnd(host, AFTER_HOST),
      kind: url ? "url" : "host",
    };
  };
}

const noAddress = () => undefined;

/** Text as Slack stores it: a `<`, a `>` and a `&` that doesn't start one of Slack's entities are escaped. */
export function storeText(text: string): string {
  return storeAmpersands(text).replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function storeAmpersands(text: string): string {
  return text.replace(/&(?!(?:amp|lt|gt);)/g, "&amp;");
}

/**
 * Mrkdwn as Slack stores it, for where it shows the source instead of drawing it: a bare address goes
 * between `<` and `>`, a `<` or `>` that isn't markup is escaped, and so is a `&`, inside a link or an
 * address too (extra/actions/multi-confirm-marks@marks-ask,
 * extra/actions/multi-confirm-ampersands@marks-ask).
 */
export function storeMrkdwn(
  text: string,
  { verbatim }: Pick<ParseOptions, "verbatim"> = {},
): string {
  const nextIndex = indexFinder(text);
  const addressAt = verbatim ? noAddress : addressFinder(text);
  let stored = "";
  let i = 0;
  while (i < text.length) {
    const ch = text[i] as string;
    const end = ch === "<" ? nextIndex(">", i + 1) : -1;
    if (end !== -1 && parseAngle(text.slice(i + 1, end), {})) {
      stored += text.slice(i, end + 1);
      i = end + 1;
      continue;
    }
    const address = addressAt(i);
    if (address) {
      const { typed, kind } = address;
      if (followsEscapedBracket(text, i)) stored += typed;
      else if (kind === "url") stored += `<${typed}>`;
      else stored += `<${SCHEMES[kind]}${typed}|${typed}>`;
      i += typed.length;
      continue;
    }
    stored += ch === "<" || ch === ">" ? storeText(ch) : ch;
    i++;
  }
  // The `&lt;` and `&gt;` written above are entities already, so this leaves them.
  return storeAmpersands(stored);
}

/** Slack links no address right after an escaped `<` or `>` (extra/section/urls-in-code). */
function followsEscapedBracket(text: string, i: number): boolean {
  return i >= 4 && (text.startsWith("&lt;", i - 4) || text.startsWith("&gt;", i - 4));
}

const SCHEMES = { url: "", host: "http://", email: "mailto:" } as const;

/**
 * Slack writes a `|` in a bare URL as `%7C`, in the address and in its text, and a `"` as `%22` in the
 * address only (extra/section/url-ends).
 */
function bareLink({ typed, kind }: Address): InlineNode {
  const text = decodeEntities(typed).replaceAll("|", "%7C");
  const url = text.replaceAll('"', "%22");
  return {
    type: "link",
    url: /^mailto:/i.test(url) ? url : SCHEMES[kind] + url,
    children: [{ type: "text", value: shownUrl(text) }],
  };
}

/**
 * A bare URL as Slack shows it: the host in its `xn--` form when a part of it mixes Latin letters with
 * another script, so it can't pass for another address (extra/section/url-ends-more). The host comes
 * after a user name, if there is one.
 */
function shownUrl(url: string): string {
  const match = /^((?:(?:https?|ftp):\/\/)?(?:[^/?#]*@)?)([^/?#:]+)/i.exec(url);
  const [start = "", before = "", host = ""] = match ?? [];
  const mixed = host
    .split(".")
    .some((part) => /\p{Script=Latin}/u.test(part) && /(?!\p{Script=Latin})\p{L}/u.test(part));
  if (!mixed) return url;
  try {
    return before + new URL(`http://${host}`).hostname + url.slice(start.length);
  } catch {
    // Not a host a browser accepts: it stays as typed.
    return url;
  }
}

function parseCode(text: string, options: ParseOptions): InlineNode {
  const children = parseCodeParts(text, options);
  return { type: "code", value: decodeEntities(text), ...(children ? { children } : {}) };
}

/**
 * Code keeps what's in it as typed, but bare URLs are links, and `<...>` is what it is outside code: a
 * link, a mention or a date (extra/section/urls-in-code, brackets-in-code, code-block-links).
 * Undefined when nothing in it is more than text.
 */
function parseCodeParts(text: string, options: ParseOptions): InlineNode[] | undefined {
  const children: InlineNode[] = [];
  const nextIndex = indexFinder(text);
  const addressAt = options.verbatim ? noAddress : addressFinder(text);
  let from = 0;
  const add = (node: InlineNode, start: number, end: number) => {
    if (start > from) pushText(children, decodeEntities(text.slice(from, start)));
    children.push(node);
    from = end;
  };
  let i = 0;
  while (i < text.length) {
    if (text[i] === "<") {
      const end = nextIndex(">", i + 1);
      const node = end === -1 ? null : parseAngle(text.slice(i + 1, end), options);
      if (node) add(node, i, end + 1);
      i = end === -1 ? i + 1 : end + 1;
      continue;
    }
    const address = addressAt(i);
    const length = address?.typed.length ?? 1;
    if (address && !followsEscapedBracket(text, i)) add(bareLink(address), i, i + length);
    i += length;
  }
  if (children.length === 0) return undefined;
  if (from < text.length) pushText(children, decodeEntities(text.slice(from)));
  return children;
}

/** Parses the inside of `<...>`. Returns null when it isn't recognized markup. */
function parseAngle(inner: string, options: ParseOptions): InlineNode | null {
  if (inner.length === 0) return null;
  const pipe = inner.indexOf("|");
  const target = pipe === -1 ? inner : inner.slice(0, pipe);
  const label = pipe === -1 ? undefined : inner.slice(pipe + 1);
  const withLabel = label !== undefined && label !== "" ? { label: decodeEntities(label) } : {};

  if (target.startsWith("@")) {
    const id = target.slice(1);
    return id ? { type: "user", id, ...withLabel } : null;
  }
  if (target.startsWith("#")) {
    const id = target.slice(1);
    // `<#include>` shows as #include, but `<#random|label>` as typed (extra/section/brackets-in-code,
    // link-schemes). That capitals and digits make an id is inferred.
    if (label !== undefined && !/^[A-Z0-9]+$/.test(id)) return null;
    return id ? { type: "channel", id, ...withLabel } : null;
  }
  if (target.startsWith("!")) {
    return parseSpecial(target.slice(1), label);
  }
  if (LINK_TARGET_RE.test(target)) {
    const url = decodeEntities(target);
    return label
      ? { type: "link", url, children: parseInline(label, { ...options, verbatim: true }) }
      : { type: "link", url };
  }
  // `<example.com>`. Slack leaves out the `http://` here, which makes it an address on the page itself.
  // One with a `<` in it is none. Looking for that first keeps many unclosed `<` linear.
  const address = target.includes("<") ? undefined : addressFinder(target)(0);
  if (address?.kind === "host" && address.typed === target) {
    const link = bareLink(address);
    return label && link.type === "link"
      ? { ...link, children: parseInline(label, { ...options, verbatim: true }) }
      : link;
  }
  return null;
}

function parseSpecial(command: string, label: string | undefined): InlineNode | null {
  const withLabel = label ? { label: decodeEntities(label) } : {};

  if (command === "here" || command === "channel" || command === "everyone") {
    return { type: "broadcast", range: command, ...withLabel };
  }
  if (command.startsWith("subteam^")) {
    const id = command.slice("subteam^".length);
    return id ? { type: "usergroup", id, ...withLabel } : null;
  }
  if (!/^(?:date|subteam)\^/.test(command)) {
    // Slack draws a command it doesn't know as code (extra/section/brackets-in-code).
    const typed = label === undefined ? command : `${command}|${label}`;
    return command ? { type: "code", value: `<!${decodeEntities(typed)}>`, isCommand: true } : null;
  }
  if (command.startsWith("date^")) {
    const [, ts, format, url] = command.split("^");
    const timestamp = ts ? Number(ts) : Number.NaN;
    // Without a fallback there is nothing to show in the date's place but the raw text.
    if ((!Number.isFinite(timestamp) || format === undefined) && !label) return null;
    return {
      type: "date",
      timestamp,
      format: decodeEntities(format ?? ""),
      ...(url ? { url: decodeEntities(url) } : {}),
      fallback: decodeEntities(label ?? ""),
    };
  }
  return null;
}

/** Word boundary check for the character before an opening marker or after a closing one. */
function isBoundary(ch: string | undefined): boolean {
  return ch === undefined || !/[\p{L}\p{N}]/u.test(ch);
}

/**
 * `text.indexOf(char, from)`, remembering the last answer for each character. Every unclosed `<`
 * or backtick asks for the next `>` or backtick; without the memory each ask scanned to the end of
 * the text, so a long run of them took quadratic time.
 */
function indexFinder(text: string): (char: string, from: number) => number {
  const last = new Map<string, { from: number; at: number }>();
  return (char, from) => {
    const hit = last.get(char);
    // The first `char` at or after hit.from is hit.at, so it is also the first at or after any
    // `from` between the two (and there is none at all when hit.at is -1).
    if (hit && from >= hit.from && (hit.at === -1 || from <= hit.at)) return hit.at;
    const at = text.indexOf(char, from);
    last.set(char, { from, at });
    return at;
  };
}

/**
 * Where inline code that starts at `from` ends, or -1: its second backtick must be on the same line
 * (extra/fidelity/text-object/code-line-break).
 */
function codeEnd(nextIndex: (char: string, from: number) => number, from: number): number {
  const end = nextIndex("`", from);
  const lineBreak = nextIndex("\n", from);
  return lineBreak !== -1 && lineBreak < end ? -1 : end;
}

/**
 * Finds the closing marker for a `*`, `_` or `~` span opening at a given index. The span must stay
 * on one line, have non-empty content that doesn't start or end with whitespace, and be followed by
 * a word boundary. Code spans, `<...>` markup and bare addresses are skipped so markers inside
 * them don't count.
 *
 * A scan's path from any index it visits doesn't depend on where it started, so a scan that
 * reaches the end of its line without a closer marks every index it visited as a dead end for that
 * marker, and later scans stop there. Each index is then scanned at most once per marker, where
 * scanning every opener to the end of its line took quadratic time.
 */
function closerFinder(
  text: string,
  addressAt: (i: number) => Address | undefined,
): (start: number, marker: Marker) => number {
  const nextIndex = indexFinder(text);
  const dead: Partial<Record<Marker, Uint8Array>> = {};

  return (start, marker) => {
    const first = text[start + 1];
    // `first` is never the marker, so no index visited below can close the span at once.
    if (first === undefined || first === marker || /\s/.test(first)) return -1;

    const deadEnds = (dead[marker] ??= new Uint8Array(text.length));
    const visited: number[] = [];
    let found = -1;
    for (let j = start + 1; j < text.length; j++) {
      if (deadEnds[j]) break;
      visited.push(j);
      const ch = text[j];
      if (ch === "\n") break;
      if (ch === "`") {
        const end = codeEnd(nextIndex, j + 1);
        if (end !== -1) j = end;
        continue;
      }
      if (ch === "<") {
        const end = nextIndex(">", j + 1);
        if (end !== -1) j = end;
        continue;
      }
      const address = addressAt(j);
      if (address) {
        j += address.typed.length - 1;
        continue;
      }
      if (ch === marker && !/\s/.test(text[j - 1] as string) && isBoundary(text[j + 1])) {
        found = j;
        break;
      }
    }
    if (found === -1) for (const j of visited) deadEnds[j] = 1;
    return found;
  };
}

function pushText(nodes: InlineNode[], value: string): void {
  const last = nodes[nodes.length - 1];
  if (last?.type === "text") last.value += value;
  else nodes.push({ type: "text", value });
}

function trimFenceNewlines(value: string): string {
  return stripTrailingNewline(stripLeadingNewline(value));
}

function stripLeadingNewline(value: string): string {
  return value.startsWith("\n") ? value.slice(1) : value;
}

function stripTrailingNewline(value: string): string {
  return value.endsWith("\n") ? value.slice(0, -1) : value;
}
