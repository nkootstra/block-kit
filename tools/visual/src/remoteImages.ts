/**
 * The images a comparison needs from another site, such as the emoji and app icons on Slack's CDN.
 * Each is fetched by the harness, once per run (fetchFile.ts), and one that didn't load fails the
 * reference that shows it.
 */
import type { Page } from "playwright";
import { fetchFile, type FetchOptions, MissingFiles } from "./fetchFile";
import { type Image, loadImage, sampleFile } from "./samples";

/** The image at `url`, or undefined when it can't be had. */
export async function fetchImage(url: string, options: FetchOptions): Promise<Image | undefined> {
  if (sampleFile(url)) return loadImage(url);
  const image = await fetchFile("image", url, options);
  return "problem" in image ? undefined : image;
}

/**
 * Waits for the page's images, `limit` milliseconds at most, and rejects with MissingFiles when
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
  throw new MissingFiles(
    `waiting for the images on ${side} side: ${[...new Set(list)].join(", ")}`,
  );
}
