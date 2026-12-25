import type { BrowserContext } from "playwright";

/**
 * Gives a canvas in `context` the text widths without hinting, in a browser with font hinting on.
 *
 * A line or area chart measures its last label to know where its points end, and a reference's
 * drawing was recorded with macOS's width: measured with hinting, ours stood up to half a pixel from
 * it. The label itself is still drawn with hinting, as Slack's is.
 *
 * The package keeps measuring with the browser's own hinting, which fits the label that browser draws.
 * So in a browser with full hinting its points stand to the side of where this comparison has them. How
 * far depends on the label: with "2026-12-25" it is 2.3px.
 */
export async function measureWithoutHinting(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const canvas = OffscreenCanvasRenderingContext2D.prototype;
    const measureText = canvas.measureText;
    canvas.measureText = function (text) {
      const own = this.textRendering;
      this.textRendering = "geometricPrecision";
      const size = measureText.call(this, text);
      this.textRendering = own;
      return size;
    };
  });
}
