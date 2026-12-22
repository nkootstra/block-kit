import type { Page } from "playwright";

export interface PageServer {
  url: URL;
  stop(): Promise<void>;
}

/** Serves the render page: a document with the page's script and stylesheet, and nothing else. */
export function servePage(script: string, style: string): PageServer {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    routes: {
      "/": asset(
        "text/html",
        `<!doctype html><script>window.damaged = []</script>
<link rel="stylesheet" href="/page.css" integrity="${hash(style)}" onerror="damaged.push('stylesheet')">
<div id="root"></div>
<script src="/page.js" integrity="${hash(script)}" onerror="damaged.push('script')"></script>`,
      ),
      "/page.css": asset("text/css", style),
      "/page.js": asset("text/javascript", script),
    },
    fetch: () => new Response(null, { status: 404 }),
  });
  return { url: server.url, stop: () => server.stop(true) };
}

const asset = (type: string, body: string) =>
  new Response(body, {
    headers: { "content-type": `${type}; charset=utf-8`, "cache-control": "max-age=86400" },
  });

const hash = (body: string) =>
  `sha256-${new Bun.CryptoHasher("sha256").update(body).digest("base64")}`;

/**
 * The page didn't get its script or stylesheet whole, so what it draws says nothing about the
 * payload: the renderer failed, not the fixture. It happened a few times on a busy Mac, for a cause
 * we haven't found, and a damaged stylesheet looks like a changed render.
 */
export class PageLoadError extends Error {
  constructor(files: string[]) {
    super(`The render page didn't get its ${files.join(" and ")} whole`);
  }
}

/** Loads the page in a new document. Chromium drops a file whose bytes don't match its hash. */
export async function loadPage(page: Page, url: URL): Promise<void> {
  await page.goto(url.href);
  const damaged = await page.evaluate(() => (window as unknown as { damaged: string[] }).damaged);
  if (damaged.length) throw new PageLoadError(damaged);
}
