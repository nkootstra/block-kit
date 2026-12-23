import { join } from "node:path";
import type { BunPlugin } from "bun";
import { type Browser, type CDPSession, chromium, type Page } from "playwright";
import { inlineFonts } from "./fonts";
import { leavePage, loadPage, PageLoadError, servePage } from "./pageServer";
import { type Payload, readPayload } from "./payload";
import { loadImage } from "../samples";
import { imageSize, placeholderSvg } from "./placeholder";

export type Theme = "light" | "dark";
export type ThemeVia = "provider" | "html";

export interface Renderer {
  /**
   * Renders a fixture payload to a PNG. Rejects when the payload isn't valid Block Kit. When the
   * page crashes or hangs after that, the PNG is still good, and `onBroken` hears what happened.
   */
  render(json: string, theme: Theme, onBroken?: (error: Error) => void): Promise<Buffer>;
  close(): Promise<void>;
  /** The script and stylesheet of its page: renderers with the same page draw the same. */
  page: string;
}

/**
 * Renders payloads with the library in `libRoot` (a `packages/block-kit` directory, of this
 * checkout or another one), bundled from its source. The page is built once per renderer: the
 * library, React and the fonts in one script and one stylesheet, served to its browser alone.
 *
 * A browser page draws one payload after another, each in a new document: nothing the library left
 * in the last one (a style, a timer, focus, a cache of its own) can reach the next. What it left in
 * the browser's storage is cleared. Each render leaves the page itself before another gets it, so a
 * page that crashes or hangs is the doing of the payload it drew, and is replaced. Loading the
 * document again by its URL is what makes that cheap. Chromium keeps the 10 MB script, downloaded
 * and compiled, for as long as the page is open; in a new page, that took most of a render.
 */
export async function createRenderer(
  libRoot: string,
  {
    systemColorScheme = "light",
    themeVia = "provider",
    timeout = 60_000,
  }: {
    /** The operating system's color scheme the page sees; renders don't depend on it. */
    systemColorScheme?: Theme;
    /** How the page applies the theme: the provider's `theme` prop, or `data-theme` on <html>. */
    themeVia?: ThemeVia;
    /** How many milliseconds loading, drawing or leaving a page may take. */
    timeout?: number;
  } = {},
): Promise<Renderer> {
  const [script, style] = await Promise.all([
    bundle(join(import.meta.dir, "page.tsx"), libRoot, { paths: false }),
    bundle(join(import.meta.dir, "page.css"), libRoot, { paths: false }).then(inlineFonts),
  ]);
  const server = servePage(script, style);
  const browser = await chromium.launch();
  const idle: Tab[] = [];

  /** A tab with the page loaded: a used one, or a new one when there's none that still works. */
  async function loadedTab(): Promise<Tab> {
    const used = idle.pop();
    const tab = used ?? (await openTab(browser, server.url, systemColorScheme));
    try {
      await within(timeout, loadPage(tab.page, server.url));
      return tab;
    } catch (err) {
      await tab.page.context().close();
      // The last payload was gone from a used tab, and this one isn't in it yet: neither broke it.
      if (!used || err instanceof PageLoadError) throw err;
      console.warn(`A page broke between two renders, so another takes over: ${err}`);
      return loadedTab();
    }
  }

  return {
    page: `${style}\n${script}`,
    async render(json, theme, onBroken) {
      const payload = readPayload(json);
      if (!payload.ok) throw new Error(payload.error);
      const tab = await loadedTab();
      let png: Buffer;
      try {
        png = await within(timeout, draw(tab.page, payload, theme, themeVia));
      } catch (err) {
        // The page may be what failed, so the next render opens another.
        await tab.page.context().close();
        throw err;
      }
      try {
        await within(timeout, leavePage(tab.page, tab.chrome, server.url));
        idle.push(tab);
      } catch (err) {
        await tab.page.context().close();
        onBroken?.(err as Error);
      }
      return png;
    },
    async close() {
      await browser.close();
      await server.stop();
    },
  };
}

/** Rejects when `work` takes longer than that: Playwright's `evaluate` waits forever by itself. */
async function within<T>(milliseconds: number, work: Promise<T>): Promise<T> {
  const { promise: late, reject } = Promise.withResolvers<never>();
  const timer = setTimeout(
    () => reject(new Error(`Not finished after ${milliseconds / 1000} seconds`)),
    milliseconds,
  );
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** A browser page and the session that speaks Chromium's own protocol to it. */
interface Tab {
  page: Page;
  chrome: CDPSession;
}

async function openTab(browser: Browser, origin: URL, colorScheme: Theme): Promise<Tab> {
  const context = await browser.newContext({
    viewport: { width: 1200, height: 900 },
    deviceScaleFactor: 1,
    // The theme comes from the provider's `theme` prop, whatever the system prefers.
    colorScheme,
    locale: "en-US",
    timezoneId: "UTC",
  });
  const page = await context.newPage();
  const chrome = await context.newCDPSession(page);
  // `within` sets the limit, so that every step has the same one.
  page.setDefaultTimeout(0);
  await answerRequests(chrome, origin);
  return { page, chrome };
}

/**
 * Answers every request the page makes outside `origin` (outsideAnswer, below). Through Chromium's
 * own protocol, because Playwright's `route` turns the browser's cache off: the script would then
 * be downloaded again for every render, which takes longer than drawing one.
 */
async function answerRequests(chrome: CDPSession, { origin }: URL): Promise<void> {
  chrome.on("Fetch.requestPaused", async ({ requestId, request, resourceType }) => {
    try {
      if (new URL(request.url).origin === origin) {
        await chrome.send("Fetch.continueRequest", { requestId });
        return;
      }
      const { status, body, contentType } = await outsideAnswer(request.url, resourceType);
      await chrome.send("Fetch.fulfillRequest", {
        requestId,
        responseCode: status,
        responseHeaders: [{ name: "content-type", value: contentType }],
        body: Buffer.from(body).toString("base64"),
      });
    } catch {
      // The page moved on or closed before its request was answered.
    }
  });
  await chrome.send("Fetch.enable", { patterns: [{ urlPattern: "http*" }] });
}

async function draw(
  page: Page,
  payload: Extract<Payload, { ok: true }>,
  theme: Theme,
  themeVia: ThemeVia,
): Promise<Buffer> {
  await page.evaluate(([p, t, via]) => window.renderBlockKit(p, t, via), [
    payload,
    theme,
    themeVia,
  ] as const);
  const failedFonts = await page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((f) => f.status === "error").map((f) => f.family);
  });
  if (failedFonts.length) throw new Error(`Fonts failed to load: ${failedFonts.join(", ")}`);
  await page.evaluate(async () => {
    await Promise.all(
      [...document.images].map((img) =>
        img.complete ? null : new Promise((r) => img.addEventListener("load", r, { once: true })),
      ),
    );
  });
  return page.locator("#sbk-render > *").first().screenshot({ animations: "disabled" });
}

type Answer = { status: number; body: string | Buffer; contentType: string };

const NOT_FOUND: Answer = { status: 404, body: "", contentType: "text/plain" };

/**
 * Emoji images: the library builds these URLs itself from a fixed, version-pinned set
 * (packages/block-kit/src/emoji/lookup.ts), so a payload can only choose which emoji, not what an
 * image shows. They are the one image a render shows as it is.
 */
const EMOJI =
  /^https:\/\/cdn\.jsdelivr\.net\/npm\/emoji-datasource-apple@[\d.]+\/img\/apple\/64\/[0-9a-f-]+\.png$/;

/**
 * A render loads nothing from the network as is, emoji aside. An image is replaced by a placeholder
 * of the same size (placeholder.ts); the real image is only loaded to read that size, a sample's
 * from its committed copy (samples.ts) and anything else from the network. Every response is
 * loaded once per process, so every renderer gets the same answer. Anything else, and
 * an image whose size is unknown, is a 404.
 */
const answers = new Map<string, Promise<Answer>>();

async function outsideAnswer(url: string, resourceType: string): Promise<Answer> {
  if (resourceType !== "Image") return NOT_FOUND;
  let answer = answers.get(url);
  if (!answer) {
    answer = loadImage(url)
      .then((image): Answer => {
        if (!image) return NOT_FOUND;
        const bytes = image.body;
        if (EMOJI.test(url))
          return { status: 200, body: Buffer.from(bytes), contentType: "image/png" };
        const size = imageSize(bytes);
        return size
          ? { status: 200, body: placeholderSvg(size), contentType: "image/svg+xml" }
          : NOT_FOUND;
      })
      .catch(() => NOT_FOUND);
    answers.set(url, answer);
  }
  return answer;
}

/**
 * Bundles a page entry for the browser with `@nkootstra/block-kit` pointing at `libRoot`'s source.
 * React always comes from this tool, so another checkout's source shares one copy with the page.
 * The bundle is one file, so a code block's lazily loaded Shiki grammars all land in it (9.8 MB
 * against 1.34 MB without). `grammars: false` leaves them out: Shiki then knows no language, and a
 * code block that names one stays plain, which a page that only tests interaction can afford.
 * `paths: false` leaves out the comments naming the file each module came from (and the rest of the
 * whitespace), so the same source in two checkouts gives the same bundle.
 */
export async function bundle(
  entry: string,
  libRoot: string,
  { grammars = true, paths = true }: { grammars?: boolean; paths?: boolean } = {},
): Promise<string> {
  const here = import.meta.dir;
  const plugin: BunPlugin = {
    name: "block-kit-source",
    setup(build) {
      build.onResolve({ filter: /^@nkootstra\/block-kit\/styles\.css$/ }, () => ({
        path: join(libRoot, "src/styles.css"),
      }));
      build.onResolve({ filter: /^@nkootstra\/block-kit$/ }, () => ({
        path: join(libRoot, "src/index.ts"),
      }));
      build.onResolve({ filter: /^react(-dom)?(\/.*)?$/ }, (args) => ({
        path: Bun.resolveSync(args.path, here),
      }));
      if (!grammars) {
        build.onResolve({ filter: /^shiki\/langs$/ }, () => ({
          path: "shiki/langs",
          namespace: "no-grammars",
        }));
        build.onLoad({ filter: /.*/, namespace: "no-grammars" }, () => ({
          contents: "export const bundledLanguagesInfo = []; export const bundledLanguages = {};",
          loader: "js",
        }));
      }
    },
  };
  const result = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    plugins: [plugin],
    minify: { whitespace: !paths },
    define: { "process.env.NODE_ENV": '"production"' },
  });
  if (!result.success) throw new AggregateError(result.logs, `Couldn't bundle ${entry}`);
  const output = result.outputs.find((o) =>
    o.path.endsWith(entry.endsWith(".css") ? ".css" : ".js"),
  );
  if (!output) throw new Error(`Bundling ${entry} produced no output`);
  return output.text();
}
