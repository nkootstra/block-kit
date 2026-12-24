/** The parts of a web address: its host without `www.`, port, path, query and hash. */
const URL_PARTS =
  /^https?:\/\/(?:www\.(?=[^/?#:@]+\.))?([^/?#:@]+)(?::\d+)?(\/[^?#]*)?(\?[^#]*)?(#.*)?$/i;

/** A step of a path with a character past ASCII written in `%` codes, such as "caf%C3%A9". */
const ENCODED = /%[89a-f][\da-f]/i;

/** Invisible characters that change the direction text reads in, so a label could pass for another. */
const DIRECTION = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/**
 * An address as Slack writes it on a link's chip (extra/fidelity/markdown/links, short-links):
 * without its protocol, `www.`, port or last slash. "…" stands for a hash, for an encoded step of
 * the path, for the middle of a path and for the values of a query after the second. How long a path
 * is doesn't matter to Slack. That the number of its steps does is inferred: four stay, five don't.
 */
export function shortUrl(url: string): string {
  return shorten(url).replace(DIRECTION, encodeURIComponent);
}

function shorten(url: string): string {
  const parts = URL_PARTS.exec(url);
  if (!parts) return url;
  const [, host, path = "", query = "", hash] = parts;
  // The slash of "example.com/#part" is the only last one that stays.
  if (path === "/" && !query && hash) return `${host}/#…`;
  const steps = path
    .split("/")
    .filter(Boolean)
    .map((step) => (ENCODED.test(step) ? "…" : step));
  const shown = steps.length > 4 ? [steps[0], "…", steps[steps.length - 1]] : steps;
  const values = query.split("&");
  const shownValues = values.length > 2 ? [...values.slice(0, 2), "…"] : values;
  return [host, ...shown].join("/") + shownValues.join("&") + (hash ? "#…" : "");
}
