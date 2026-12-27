/** The schemes a payload URL may use. Anything else (`javascript:`, `data:`, `vbscript:`, ...) is dropped. */
const ALLOWED_SCHEMES = new Set(["http", "https", "mailto", "tel", "slack"]);

/** A space or C0 control character, which browsers trim from both ends of a URL. */
const isTrimmed = (code: number) => code <= 0x20;

/**
 * `url` without what browsers trim from both ends. Not `trim()`, which also takes a no-break space
 * or a byte order mark: a browser keeps those, so what follows them is another address.
 */
export function trimUrl(url: string): string {
  let start = 0;
  let end = url.length;
  while (start < end && isTrimmed(url.charCodeAt(start))) start++;
  while (end > start && isTrimmed(url.charCodeAt(end - 1))) end--;
  return url.slice(start, end);
}

export interface SafeUrlOptions {
  /**
   * The URL is an image's own, opened as the image (the image hover actions' "Open in new
   * window"), so `data:image/...` stays too: a browser that opens one at the top level gives it an
   * origin of its own. `blob:` doesn't stay: that document has the origin of the page that made
   * the URL, so an SVG in it could run script there. `imageUrl` keeps it for an `<img>`, where no
   * script runs.
   */
  image?: boolean;
}

/**
 * A payload URL, or `undefined` when it would be unsafe to follow. Links, buttons and overflow
 * options take their URL from the message, which comes from whoever wrote it, so a `javascript:`
 * URL would run in the page that renders it. Absolute URLs keep only the schemes above; relative
 * URLs (`/path`, `#anchor`, `?query`, `//host/path`) stay, since they can only point at a page.
 *
 * Browsers strip leading and trailing spaces and control characters from a URL, and tabs and
 * newlines from anywhere in it, before they read the scheme, so `\tjava\nscript:` is still
 * `javascript:`. The check does the same before it looks.
 */
export function safeUrl(url: string | undefined, options: SafeUrlOptions = {}): string | undefined {
  if (!options.image) return keptUrl(url, false);
  const kept = imageUrl(url);
  return kept?.startsWith("blob:") ? undefined : kept;
}

/**
 * An image's URL for its `src`, for any payload value: what `safeUrl` keeps with the `image` option,
 * and `blob:`. Not for a link.
 */
export function imageUrl(url: unknown): string | undefined {
  return keptUrl(url, true);
}

/**
 * `url` as `safeUrl` keeps it, or `undefined`. The start of a kept URL (its scheme, or the first
 * character of a relative URL) is written out from the constants below, not copied from the
 * input, so what decides where a URL leads and whether it can run script is always one of the
 * starts checked here; the rest of the URL follows as written.
 */
function keptUrl(url: unknown, image: boolean): string | undefined {
  if (typeof url !== "string") return undefined;
  const cleaned = trimUrl(url.replace(/[\t\n\r]/g, ""));
  if (cleaned === "") return undefined;
  const kept = keptStart(cleaned, image);
  return kept === undefined ? undefined : kept.start + cleaned.slice(kept.from);
}

/**
 * How `keptUrl` writes out the start of `url`: `start` from a constant, followed by `url` from
 * index `from`. `undefined` for a URL that isn't kept.
 */
function keptStart(url: string, image: boolean): { start: string; from: number } | undefined {
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url)?.[1]?.toLowerCase();
  if (scheme === undefined) {
    // No scheme before the first `/`, `?` or `#`: a relative URL. A `:` later on is part of the path.
    const relative = relativeStart(url.charAt(0));
    if (relative !== undefined) return { start: relative, from: 1 };
    // A bare name such as `a.png` reads the same as `./a.png`. Spelled that way, an image's URL
    // can't be `hasOwnProperty`, which React's server renderer uses as the key of a plain object
    // and then can't call, so the next image throws. A link's bare path stays as written.
    return { start: image ? "./" : "", from: 0 };
  }
  const imageScheme = image && (scheme === "blob" || /^data:image\//i.test(url));
  const kept = ALLOWED_SCHEMES.has(scheme) || imageScheme ? keptScheme(scheme) : undefined;
  return kept === undefined ? undefined : { start: kept, from: scheme.length + 1 };
}

/** The scheme `safeUrl` writes out for a scheme it keeps, followed by its colon. */
function keptScheme(scheme: string): string | undefined {
  switch (scheme) {
    case "http":
      return "http:";
    case "https":
      return "https:";
    case "mailto":
      return "mailto:";
    case "tel":
      return "tel:";
    case "slack":
      return "slack:";
    case "blob":
      return "blob:";
    case "data":
      return "data:";
    default:
      return undefined;
  }
}

/** The first character of a relative URL that starts with one `safeUrl` keeps as it is. */
function relativeStart(first: string): string | undefined {
  switch (first) {
    case "/":
      return "/";
    case ".":
      return ".";
    case "?":
      return "?";
    case "#":
      return "#";
    default:
      return undefined;
  }
}
