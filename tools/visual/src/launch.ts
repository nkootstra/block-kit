import type { LaunchOptions } from "playwright";

/**
 * How compare.ts starts Chromium, so a Linux run draws what a macOS run draws.
 *
 * The references were laid out on macOS, which places glyphs at fractional advances, and inline
 * those widths (a sender name is `width: 61.8594px`). Linux Chromium hints fonts by default, which
 * rounds the advances so the same text no longer fits its box and wraps. Turning hinting off gives
 * Linux macOS's metrics; without it every fixture in the Linux baseline was off by about 1%.
 *
 * Linux Chromium also draws text with subpixel (LCD) antialiasing, except in a compositing layer,
 * where it falls back to greyscale. Slack's markup and ours put different elements in layers, so
 * every glyph edge in our dialogs and popovers differed: `confirm/long-content@confirm` measured
 * 3.37% on Linux and 0.03% on macOS, whose headless Chromium never draws LCD text. Turning it off
 * draws all text in greyscale, as on macOS.
 *
 * When part of a page changes, Chromium redraws only that part of a tile, and a curve or a
 * slanted line cut off there gets slightly different edges than one drawn whole. compare.ts adjusts
 * each reference after loading it, so whether the first paint came before or after that decided how
 * a chart was drawn: `catalog/data-visualization/line-multi-series@mobile` measured 34 or 35 pixels
 * on the same commit. `--disable-partial-raster` redraws every tile whole.
 *
 * `hinting: true` leaves the hinting on that headless Chromium does by itself, full hinting: every
 * advance is a whole pixel. CI's hinting-on comparison (compare.ts --hinting) measures with it, so a
 * font file that loses its hinting shows. It isn't what most people on Linux see: with the slight
 * hinting desktops usually ask for, text has macOS's widths.
 */
export function launchOptions({ hinting = false }: { hinting?: boolean } = {}): LaunchOptions {
  return {
    args: [
      ...(hinting ? [] : ["--font-render-hinting=none"]),
      "--disable-lcd-text",
      "--disable-partial-raster",
    ],
    ignoreDefaultArgs: ["--hide-scrollbars"],
  };
}

export const LAUNCH_OPTIONS: LaunchOptions = launchOptions();
