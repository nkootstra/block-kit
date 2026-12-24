/** The parts of a web address: its host, port, path, query and hash. */
const URL_PARTS = /^https?:\/\/(?:www\.)?([^/?#:]+)(:\d+)?([^?#]*)(\?[^#]*)?(#.*)?$/i;

/**
 * An address as Slack writes it on a link's chip (extra/fidelity/markdown/links): without its
 * protocol, `www.`, port or last slash, and with "…" for the middle of a long path and for a hash.
 */
export function shortUrl(url: string): string {
  const parts = URL_PARTS.exec(url);
  if (!parts) return url;
  const [, host, , path = "", query = "", hash] = parts;
  const steps = path.split("/").filter(Boolean);
  const short = steps.length > 2 ? [steps[0], "…", steps[steps.length - 1]] : steps;
  return [host, ...short].join("/") + query + (hash ? "#…" : "");
}
