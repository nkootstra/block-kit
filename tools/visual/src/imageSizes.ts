/**
 * Keeps how an image is drawn from depending on what else the page draws.
 *
 * Chromium scales a decoded image down once per size and keeps each result. A size it doesn't have
 * yet is made from a larger one it has kept, and otherwise from the file itself, which gives other
 * colors. In a page that shows one file at two sizes, whichever thread was first decided:
 * `extra/context/slack-file` shows a photo at 36px and at 20px, and the 20px one was drawn in two
 * ways, up to 17 levels a channel apart, on the same commit. Chromium only shares those results
 * between elements that show the same URL, so each size gets a URL of its own.
 */
import type { Page } from "playwright";

const PARAMETER = "sbk-size";
const ADDED = new RegExp(`[?&]${PARAMETER}=[^&#]*`);

/** The URL the page asked for before giveSizesOwnImages() changed it. */
export const withoutSize = (url: string): string => url.replace(ADDED, "");

/**
 * Gives every size an image is shown at a URL of its own, in `<img>`s and background images, and
 * waits `limit` milliseconds at most for the backgrounds it changed. waitForImages() waits for the
 * `<img>`s; a background it asks for itself, which says nothing about the element's own request.
 * An image shown at one size keeps its URL. Call it again when the page shows more images; whatever
 * serves the page's images has to answer a changed URL with the file at `withoutSize(url)`.
 */
export async function giveSizesOwnImages(page: Page, limit: number): Promise<void> {
  await page.evaluate(
    async ([parameter, added, ms]) => {
      const original = (url: string) => url.replace(new RegExp(added), "");
      const backgroundUrl = /url\("(https?:(?:[^"\\]|\\.)*)"\)/g;
      const images: { url: string; size: string; show: (from: string, to: string) => void }[] = [];
      const backgrounds = new Set<string>();
      for (const el of document.querySelectorAll<HTMLElement>("*")) {
        // An element that isn't displayed draws nothing and doesn't load its background.
        if (el.getClientRects().length === 0) continue;
        const { width, height } = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        if (el instanceof HTMLImageElement && /^https?:/.test(el.src))
          images.push({
            url: el.src,
            size: `${width}x${height} ${style.objectFit}`,
            show: (_, to) => {
              el.src = to;
            },
          });
        for (const [, url] of style.backgroundImage.matchAll(backgroundUrl))
          images.push({
            url: url!,
            size: `${width}x${height} ${style.backgroundSize}`,
            show: (from, to) => {
              const { backgroundImage } = getComputedStyle(el);
              const changed = backgroundImage.replaceAll(`"${from}"`, `"${to}"`);
              el.style.setProperty("background-image", changed, "important");
              backgrounds.add(to.split("#")[0]!);
            },
          });
      }
      const sizes = new Map<string, Set<string>>();
      for (const { url, size } of images) {
        const file = original(url).split("#")[0]!;
        sizes.set(file, (sizes.get(file) ?? new Set()).add(size));
      }
      let allLoaded = () => {};
      const loaded = new Promise<void>((resolve) => {
        allLoaded = resolve;
      });
      const observer = new PerformanceObserver((list) => {
        for (const { name } of list.getEntries()) backgrounds.delete(name);
        if (backgrounds.size === 0) allLoaded();
      });
      observer.observe({ type: "resource" });
      for (const { url, size, show } of images) {
        const [file, ...fragment] = original(url).split("#");
        if (sizes.get(file!)!.size < 2) continue;
        const own = `${file}${file!.includes("?") ? "&" : "?"}${parameter}=${encodeURIComponent(size)}`;
        const to = [own, ...fragment].join("#");
        if (to !== url) show(url, to);
      }
      if (backgrounds.size > 0)
        await Promise.race([loaded, new Promise((resolve) => setTimeout(resolve, ms))]);
      observer.disconnect();
    },
    [PARAMETER, ADDED.source, limit] as const,
  );
}
