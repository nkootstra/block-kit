/**
 * Fetches what a comparison needs from another site, such as Slack's fonts and emoji. The network
 * drops one now and then, so a file is asked for up to three times; one that still didn't arrive
 * fails the reference that shows it, because a comparison without it says nothing.
 */
const TRIES = 3;

export interface FetchOptions {
  /** How many milliseconds one try may take. */
  timeout: number;
  /** How many milliseconds to wait before the second try, and twice that before the third. */
  pause?: number;
  log?: (line: string) => void;
  /** What's wrong with the bytes that arrived, if anything: a file cut short is asked for again. */
  problemWith?: (body: Uint8Array) => string | undefined;
}

export interface RemoteFile {
  body: Uint8Array;
  type: string;
}

/** Why a file can't be had. */
export interface Unavailable {
  problem: string;
}

/**
 * The file at `url`, byte for byte as it's served, or why it can't be had. A dropped connection, a
 * server error, no answer in time and a bad file are tried again; "not found" is an answer.
 */
export async function fetchFile(
  kind: "image" | "font",
  url: string,
  { timeout, pause = 500, log = console.warn, problemWith }: FetchOptions,
): Promise<RemoteFile | Unavailable> {
  for (let attempt = 1; ; attempt++) {
    let problem: string;
    let final = attempt === TRIES;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeout) });
      if (res.ok) {
        const body = new Uint8Array(await res.arrayBuffer());
        const bad = problemWith?.(body);
        if (!bad)
          return { body, type: res.headers.get("content-type") ?? "application/octet-stream" };
        problem = bad;
      } else {
        problem = `HTTP ${res.status}`;
        final ||= res.status < 500 && res.status !== 408 && res.status !== 429;
      }
    } catch (err) {
      const { name, message } = err as Error;
      problem = name === "TimeoutError" ? `no answer in ${timeout / 1000} seconds` : message;
    }
    if (final) {
      log(`${kind} ${url}: ${problem}, giving up`);
      return { problem };
    }
    log(`${kind} ${url}: ${problem}, trying again (${attempt + 1} of ${TRIES})`);
    await Bun.sleep(pause * attempt);
  }
}

/** A side of a comparison can't be drawn as it should be: an image or a font is missing. */
export class MissingFiles extends Error {}
