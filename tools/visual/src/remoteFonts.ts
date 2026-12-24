/**
 * The fonts a comparison draws with, served to every page by the harness, because Slack's CDN sends
 * no CORS headers for a page without an origin. A browser draws text in the next font of its list
 * when one doesn't load, which looks like a mismatch of ours, so a font that couldn't be had fails
 * the reference instead (fetchFile.ts).
 */
import type { BrowserContext, Page } from "playwright";
import { fetchFile, MissingFiles, type RemoteFile, type Unavailable } from "./fetchFile";

/**
 * What's wrong with a font's bytes, if anything. A WOFF file starts with its kind and its length,
 * which tell whether it's whole; every font Slack and the package serve is one.
 */
export function fontProblem(body: Uint8Array): string | undefined {
  const kind = Buffer.from(body.slice(0, 4)).toString("latin1");
  if ((kind !== "wOF2" && kind !== "wOFF") || body.length < 12) return "not a WOFF font";
  const length = new DataView(body.buffer, body.byteOffset).getUint32(8);
  if (body.length === length) return undefined;
  return `only ${body.length} of the font's ${length} bytes arrived`;
}

export class RemoteFonts {
  /** Each font, asked for once per run. */
  private files = new Map<string, Promise<RemoteFile | Unavailable>>();
  /** The fonts each page asked for and didn't get. */
  private missing = new WeakMap<Page, Set<string>>();

  /** `timeout` is how many milliseconds one try may take. */
  constructor(private timeout: number) {}

  async route(context: BrowserContext): Promise<void> {
    await context.route(/\.(woff2?|ttf|otf)(\?.*)?$/, async (route) => {
      const request = route.request();
      const url = request.url();
      let file = this.files.get(url);
      if (!file) {
        file = fetchFile("font", url, { timeout: this.timeout, problemWith: fontProblem });
        this.files.set(url, file);
      }
      const font = await file;
      if ("problem" in font) {
        const page = request.frame().page();
        const missing = this.missing.get(page) ?? new Set();
        this.missing.set(page, missing.add(`${url} didn't load (${font.problem})`));
        return route.fulfill({ status: 404, body: "" });
      }
      await route.fulfill({
        body: Buffer.from(font.body),
        headers: { "content-type": "font/woff2", "access-control-allow-origin": "*" },
      });
    });
  }

  /** Waits for the fonts the page uses, and rejects with MissingFiles when it didn't get one. */
  async wait(page: Page, side: string): Promise<void> {
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    const missing = this.missing.get(page);
    if (missing)
      throw new MissingFiles(`waiting for the fonts on ${side} side: ${[...missing].join(", ")}`);
  }
}
