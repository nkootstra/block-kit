// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { type Browser, chromium, type Page } from "playwright";
import { loadPage, PageLoadError, servePage } from "./pageServer";

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch();
});
afterAll(() => browser.close());

const SCRIPT = `document.getElementById("root").textContent = "drawn";`;
const STYLE = "#root { color: rgb(1, 2, 3) }";

/** Passes the page on, with one byte of `path` changed, and says how the page loads through it. */
async function loadThrough(path: string | undefined): Promise<{ page: Page; error: unknown }> {
  const server = servePage(SCRIPT, STYLE);
  const proxy = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const { pathname } = new URL(req.url);
      const res = await fetch(new URL(pathname, server.url));
      const body = new Uint8Array(await res.arrayBuffer());
      if (pathname === path) body[5]! ^= 1;
      return new Response(body, { headers: { "content-type": res.headers.get("content-type")! } });
    },
  });
  const page = await browser.newPage();
  try {
    const error = await loadPage(page, proxy.url).then(
      () => undefined,
      (err: unknown) => err,
    );
    return { page, error };
  } finally {
    await proxy.stop(true);
    await server.stop();
  }
}

describe("loadPage", () => {
  it("runs the script and applies the stylesheet", async () => {
    const { page, error } = await loadThrough(undefined);
    expect(error).toBeUndefined();
    expect(await page.locator("#root").textContent()).toBe("drawn");
    expect(await page.locator("#root").evaluate((el) => getComputedStyle(el).color)).toBe(
      "rgb(1, 2, 3)",
    );
  });

  it.each([
    ["/page.js", "script"],
    ["/page.css", "stylesheet"],
  ])("refuses a page whose %s arrived damaged", async (path, file) => {
    const { error } = await loadThrough(path);
    expect(error).toBeInstanceOf(PageLoadError);
    expect((error as Error).message).toBe(`The render page didn't get its ${file} whole`);
  });
});
