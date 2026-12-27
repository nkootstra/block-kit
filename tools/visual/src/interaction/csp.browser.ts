// The Content Security Policy that apps/docs/docs/installation.mdx tells apps to send, tried in the
// engines SBK_ENGINES names: see helpers.ts.
import { afterAll, beforeAll, expect, it, setDefaultTimeout } from "bun:test";
import { join } from "node:path";
import type { Browser } from "playwright";
import { PACKAGE, ROOT } from "../paths";
import { bundle } from "../render/renderer";
import { routeSamples } from "../samples";
import { ENGINES, type Mount, settle } from "./harness";
import { becomes, inEachEngine } from "./helpers";

setDefaultTimeout(30_000);

declare global {
  interface Window {
    /** What the browser refused so far, each as `<directive> <scheme or host>`. */
    refusedSources: string[];
  }
}

const INSTALLATION = join(ROOT, "apps/docs/docs/installation.mdx");

/** The policy as the page shows it. */
async function documentedPolicy(): Promise<string> {
  const page = await Bun.file(INSTALLATION).text();
  const policy = /^```txt Content-Security-Policy\n(.+)\n```$/m.exec(page)?.[1];
  if (!policy) throw new Error(`${INSTALLATION} no longer shows the policy`);
  return policy;
}

/** A typed emoji, a bulleted list, a field whose icon is a font's character, and a chart's colors. */
const MOUNT: Mount = {
  blocks: [
    { type: "section", text: { type: "mrkdwn", text: "Shipped 🎉" } },
    {
      type: "rich_text",
      elements: [
        {
          type: "rich_text_list",
          style: "bullet",
          elements: [{ type: "rich_text_section", elements: [{ type: "text", text: "One" }] }],
        },
      ],
    },
    { type: "actions", elements: [{ type: "datepicker", action_id: "date" }] },
    {
      type: "data_visualization",
      title: "Sales",
      chart: { type: "pie", segments: [{ label: "Free", value: 1 }] },
    },
  ],
};

inEachEngine((engine) => {
  let browser: Browser;
  let site: ReturnType<typeof Bun.serve>;
  let policy: string;
  beforeAll(async () => {
    const [script, style] = await Promise.all([
      bundle(join(import.meta.dir, "page.tsx"), PACKAGE, { grammars: false }),
      bundle(join(PACKAGE, "src/styles.css"), PACKAGE),
    ]);
    policy = await documentedPolicy();
    const file = (body: string, type: string) =>
      new Response(body, { headers: { "content-type": type } });
    site = Bun.serve({
      port: 0,
      hostname: "127.0.0.1",
      fetch(request) {
        const url = new URL(request.url);
        if (url.pathname === "/block-kit.js") return file(script, "text/javascript");
        if (url.pathname === "/block-kit.css") return file(style, "text/css");
        if (url.pathname !== "/") return new Response(null, { status: 404 });
        const page = file(
          `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/block-kit.css"><div id="root"></div><script src="/block-kit.js"></script>`,
          "text/html",
        );
        page.headers.set(
          "content-security-policy",
          `default-src 'none'; ${url.searchParams.get("policy")}`,
        );
        return page;
      },
    });
    browser = await ENGINES[engine].launch();
  });
  afterAll(async () => {
    await browser?.close();
    await site?.stop(true);
  });

  /** Expects the browser to refuse exactly these of the message's sources under a policy. */
  async function refused(sent: string, expected: string[]): Promise<void> {
    const page = await browser.newPage();
    try {
      await page.route(
        (url) => url.origin !== site.url.origin,
        (route) => route.fulfill({ status: 404, body: "" }),
      );
      await routeSamples(page);
      await page.addInitScript(() => {
        window.refusedSources = [];
        document.addEventListener("securitypolicyviolation", (event) => {
          const { effectiveDirective, blockedURI } = event;
          const from = /^https?:/.test(blockedURI)
            ? new URL(blockedURI).host
            : blockedURI.split(":")[0];
          window.refusedSources.push(`${effectiveDirective} ${from}`);
        });
      });
      await page.goto(`${site.url.href}?policy=${encodeURIComponent(sent)}`);
      await page.evaluate((mount) => window.mountBlockKit(mount), MOUNT);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await page.waitForFunction(() => [...document.images].every((img) => img.complete));
      // Every image and font has loaded or been refused by now; the browser reports a refusal in a
      // task of its own.
      await settle(page);
      await becomes(
        () => page.evaluate(() => [...new Set(window.refusedSources)].toSorted()),
        expected,
      );
    } finally {
      await page.close();
    }
  }

  it("draws a message under the documented policy with nothing refused", async () => {
    await refused(policy, []);
  });

  it.each([
    ["font-src 'self' data:", "font-src 'self'", "font-src data"],
    ["img-src 'self' data:", "img-src 'self'", "img-src data"],
    [" https://cdn.jsdelivr.net", "", "img-src cdn.jsdelivr.net"],
  ])("needs all of it: without `%s` something is refused", async (source, without, violation) => {
    expect(policy).toContain(source);
    await refused(policy.replace(source, without), [violation]);
  });
});
