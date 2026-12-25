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

const EMOJI_RE = /^:([a-z0-9_+'-]+):(?::skin-tone-([2-6]):)?/i;
/**
 * A URL typed without `<` and `>`. Its host starts with a letter, a digit, `_` or an IPv6 address:
 * `*www.*`, `http://$HOST` and `https://🍕.example` are no links (extra/section/urls-in-code). Slack wants a `<` or `>` in a text as `&lt;` or `&gt;`, and
 * those end it too.
 */
const BARE_URL_RE =
  /^(?:https?:\/\/|www\.)(?=[\p{L}\p{N}_]|\[[\da-f:]+\])(?:(?!&[lg]t;)[^\s<>])+/iu;
/** The same where code isn't formatted: a backtick still ends the URL, a `*` or `_` doesn't. */
const UNFORMATTED_URL_RE =
  /^(?:https?:\/\/|www\.)(?=[\p{L}\p{N}_]|\[[\da-f:]+\])(?:(?!&[lg]t;)[^\s<>`])+/iu;
/** Punctuation a bare URL doesn't end with: `see https://slack.com.` links without the period. */
const TRAILING_PUNCTUATION = new Set([".", ",", ";", ":", "!", "?", "'", '"', ")", "]"]);

/**
 * `url` without its trailing punctuation. A loop from the end rather than a regex, which would
 * retry from every punctuation character and take time quadratic in a run of them. The `;` of an
 * `&amp;` isn't punctuation.
 */
function trimTrailingPunctuation(url: string): string {
  let end = url.length;
  while (
    end > 0 &&
    TRAILING_PUNCTUATION.has(url[end - 1] as string) &&
    !url.startsWith("&amp;", end - 5)
  ) {
    end--;
  }
  return url.slice(0, end);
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
      nodes.push(...parseQuotes(rest, options));
      break;
    }
    if (open > 0) nodes.push(...parseQuotes(stripTrailingNewline(rest.slice(0, open)), options));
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

/** Splits text into runs of quoted and unquoted lines. */
function parseQuotes(text: string, options: ParseOptions): MrkdwnNode[] {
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

  const flushPlain = () => {
    if (plain.length === 0) return;
    nodes.push(...parseInline(plain.join("\n"), options));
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
      flushPlain();
      addQuoted(line, multi);
      quoted.push(...lines.slice(i + 1));
      break;
    }
    const single = matchQuotePrefix(line, false);
    if (single !== null) {
      flushPlain();
      addQuoted(line, single);
    } else {
      flushQuoted();
      plain.push(line);
    }
  }
  flushPlain();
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

/** `afterMark`: where in `text` a quote's `>` came right before. */
function parseInline(
  text: string,
  options: ParseOptions,
  afterMark?: ReadonlySet<number>,
): InlineNode[] {
  const nodes: InlineNode[] = [];
  let buffer = "";
  let i = 0;
  const formatting = options.formatting !== false;
  const nextIndex = indexFinder(text);
  const closers = closerFinder(text, !options.verbatim);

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

    if (formatting && (ch === "*" || ch === "_" || ch === "~")) {
      if (isBoundary(prev)) {
        const end = closers(i, ch);
        if (end !== -1) {
          flush();
          nodes.push({
            type: MARKER_TYPES[ch],
            children: parseInline(text.slice(i + 1, end), options),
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

    const url = options.verbatim ? "" : bareUrlAt(text, i, formatting);
    if (url) {
      if (followsEscapedBracket(text, i) || afterMark?.has(i)) buffer += url;
      else {
        flush();
        nodes.push(bareLink(url));
      }
      i += url.length;
      continue;
    }

    buffer += ch;
    i++;
  }

  flush();
  return nodes;
}

/** The bare URL that starts at `text[i]`, as typed, or an empty string. */
function bareUrlAt(text: string, i: number, formatting = true): string {
  const ch = text[i];
  if (ch !== "h" && ch !== "w" && ch !== "H" && ch !== "W") return "";
  if (!isBoundary(text[i - 1])) return "";
  const match = (formatting ? BARE_URL_RE : UNFORMATTED_URL_RE).exec(text.slice(i));
  return trimTrailingPunctuation(match?.[0] ?? "");
}

/** Slack links no URL right after an escaped `<` or `>` (extra/section/urls-in-code). */
function followsEscapedBracket(text: string, i: number): boolean {
  return i >= 4 && (text.startsWith("&lt;", i - 4) || text.startsWith("&gt;", i - 4));
}

function bareLink(typed: string): InlineNode {
  const url = decodeEntities(typed);
  return {
    type: "link",
    url: /^www\./i.test(url) ? `http://${url}` : url,
    children: [{ type: "text", value: url }],
  };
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
    const url = options.verbatim ? "" : bareUrlAt(text, i);
    if (url && !followsEscapedBracket(text, i)) add(bareLink(url), i, i + url.length);
    i += url.length || 1;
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
 * a word boundary. Code spans, `<...>` markup and bare URLs (with `links`) are skipped so markers inside
 * them don't count.
 *
 * A scan's path from any index it visits doesn't depend on where it started, so a scan that
 * reaches the end of its line without a closer marks every index it visited as a dead end for that
 * marker, and later scans stop there. Each index is then scanned at most once per marker, where
 * scanning every opener to the end of its line took quadratic time.
 */
function closerFinder(text: string, links: boolean): (start: number, marker: Marker) => number {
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
      const url = links ? bareUrlAt(text, j) : "";
      if (url) {
        j += url.length - 1;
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
