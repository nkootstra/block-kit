/**
 * The images a comparison needs from another site, such as the emoji and app icons on Slack's CDN.
 * Each is fetched by the harness, once per run (fetchFile.ts), and one that didn't load fails the
 * reference that shows it.
 */
import type { Page } from "playwright";
import { PNG } from "pngjs";
import {
  fetchFile,
  type FetchOptions,
  MissingFiles,
  type RemoteFile,
  type Unavailable,
} from "./fetchFile";
import { loadImage, localFile } from "./samples";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * What's wrong with an image's bytes, if anything. A browser shows half an image as if it had
 * loaded, and with the same half on both sides no pixel differs. A PNG has a checksum per part and
 * an end mark, so reading it tells whether it's whole, whatever it shows: an image Slack replaces
 * needs nothing from us. Every remote image in the references is a PNG.
 */
export function imageProblem(body: Uint8Array): string | undefined {
  const png = Buffer.from(body);
  if (!png.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE))
    return "not a PNG, the only kind that can be checked: add this kind to imageProblem in tools/visual/src/remoteImages.ts";
  try {
    PNG.sync.read(png);
    return undefined;
  } catch {
    return "a PNG that is cut short or damaged";
  }
}

/** The image at `url`, or why it can't be had. Samples and our emoji come from this checkout. */
export async function fetchImage(
  url: string,
  options: FetchOptions,
): Promise<RemoteFile | Unavailable> {
  if (localFile(url)) return (await loadImage(url)) ?? { problem: "no copy in this checkout" };
  return fetchFile("image", url, { ...options, problemWith: imageProblem });
}

/**
 * Waits for the page's images, `limit` milliseconds at most, and rejects with MissingFiles when
 * one failed or didn't answer. A background image counts too. `problems` says why the harness
 * couldn't serve one, by URL.
 */
export async function waitForImages(
  page: Page,
  side: string,
  limit: number,
  problems: ReadonlyMap<string, string>,
): Promise<void> {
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
  const list = missing.map(({ url, answered }) => {
    if (!answered) return `${url} didn't answer in ${Math.round(limit / 1000)} seconds`;
    const problem = problems.get(url);
    return `${url} didn't load${problem ? ` (${problem})` : ""}`;
  });
  throw new MissingFiles(
    `waiting for the images on ${side} side: ${[...new Set(list)].join(", ")}`,
  );
}
