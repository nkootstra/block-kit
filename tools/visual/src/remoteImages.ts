/**
 * The images a comparison needs from another site, such as the emoji and app icons on Slack's CDN.
 * Each is fetched by the harness, once per run, and again when the network drops it; an image that
 * still didn't load fails the reference that shows it, because a comparison without it says nothing.
 */
import type { Page } from "playwright";
import { type Image, loadImage, sampleFile } from "./samples";

const TRIES = 3;

export interface FetchOptions {
  /** How many milliseconds one try may take. */
  timeout: number;
  /** How many milliseconds to wait before the second try, and twice that before the third. */
  pause?: number;
  log?: (line: string) => void;
}

/**
 * The image at `url`, byte for byte as it's served, or undefined when it can't be had. A dropped
 * connection, a server error and no answer in time are tried again; "not found" is an answer.
 */
export async function fetchImage(
  url: string,
  { timeout, pause = 500, log = console.warn }: FetchOptions,
): Promise<Image | undefined> {
  if (sampleFile(url)) return loadImage(url);
  for (let attempt = 1; ; attempt++) {
    let problem: string;
    let final = attempt === TRIES;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeout) });
      if (res.ok) {
        return {
          body: new Uint8Array(await res.arrayBuffer()),
          type: res.headers.get("content-type") ?? "application/octet-stream",
        };
      }
      problem = `HTTP ${res.status}`;
      final ||= res.status < 500 && res.status !== 408 && res.status !== 429;
    } catch (err) {
      const { name, message } = err as Error;
      problem = name === "TimeoutError" ? `no answer in ${timeout / 1000} seconds` : message;
    }
    if (final) {
      log(`image ${url}: ${problem}, giving up`);
      return undefined;
    }
    log(`image ${url}: ${problem}, trying again (${attempt + 1} of ${TRIES})`);
    await Bun.sleep(pause * attempt);
  }
}

/** A side of a comparison can't be drawn as it should be: an image is missing. */
export class MissingImages extends Error {}

/**
 * Waits for the page's images, `limit` milliseconds at most, and rejects with MissingImages when
 * one failed or didn't answer. A background image counts too.
 */
export async function waitForImages(page: Page, side: string, limit: number): Promise<void> {
  const missing = await page.evaluate(async (ms) => {
    const backgrounds = new Set<string>();
    for (const el of document.querySelectorAll("*")) {
      const { backgroundImage } = getComputedStyle(el);
      if (!backgroundImage.includes("url(")) continue;
      for (const [, url] of backgroundImage.matchAll(/url\("((?:[^"\\]|\\.)*)"\)/g))
        if (!url!.startsWith("data:")) backgrounds.add(url!);
    }
    const images = [
      ...document.images,
      ...[...backgrounds].map((src) => Object.assign(new Image(), { src })),
    ];
    const late = new Promise((r) => setTimeout(r, ms));
    await Promise.all(
      images.map((img) => {
        if (img.complete) return undefined;
        const done = new Promise((r) => {
          img.addEventListener("load", r, { once: true });
          img.addEventListener("error", r, { once: true });
        });
        return Promise.race([done, late]);
      }),
    );
    return images
      .filter((img) => img.src && !(img.complete && img.naturalWidth > 0))
      .map((img) => ({ url: img.currentSrc || img.src, answered: img.complete }));
  }, limit);
  if (missing.length === 0) return;
  const list = missing.map(
    ({ url, answered }) =>
      `${url} ${answered ? "didn't load" : `didn't answer in ${Math.round(limit / 1000)} seconds`}`,
  );
  throw new MissingImages(
    `waiting for the images on ${side} side: ${[...new Set(list)].join(", ")}`,
  );
}
