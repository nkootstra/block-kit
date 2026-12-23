// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// The driver behind `bun run capture`: capture.js injected by the init script on a stand-in
// Builder, each `sbkCaptureWaiting` instruction followed with Playwright's trusted input, and a
// stop recovered from what the page kept in IndexedDB.
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { type Browser, chromium, type Page } from "playwright";
import {
  forget,
  initScript,
  pageInput,
  recorded,
  resetRecorded,
  runCapture,
  waitForBuilder,
} from "./browser";

setDefaultTimeout(30_000);

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch();
});
afterAll(() => browser.close());

/**
 * A stand-in Builder at app.slack.com (routed), so the init script injects the capture scripts as it
 * does in the real one. Its sbkCapture passes the page's adapter, which plays the Builder's editor.
 */
const BUILDER = `<!doctype html><html><head><style>
  .c-button { background: rgb(255, 255, 255); transition: background 80ms; }
  .c-button:hover { background: rgb(248, 248, 248); }
  .c-button:focus { outline: none; }
  .c-button:focus-visible { box-shadow: rgb(18, 100, 163) 0px 0px 0px 2px; }
</style></head><body>
  <div class="CodeMirror"></div>
  <div class="p-bkb_preview__message" style="width:512px;padding:20px">
    <button class="c-button" type="button">Approve</button>
    <button class="c-button" type="button">Deny</button>
    <input class="c-input_text p-block_kit_plain_text_input_element" aria-label="Reason">
  </div>
  <script>
    window.adapter = {
      load: async () => {}, theme: () => "light", setTheme: async () => {},
      previewSize: () => "desktop", setPreviewSize: async () => {},
    };
    const real = window.sbkCapture;
    window.sbkCapture = (o) => real({ ...o, adapter: window.adapter, settle: 50, timeout: 10000 });
  </script>
</body></html>`;

async function open(): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 800 },
    bypassCSP: true,
  });
  await context.addInitScript({ content: await initScript() });
  await context.route("https://app.slack.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: BUILDER }),
  );
  const page = await context.newPage();
  await page.goto("https://app.slack.com/block-kit-builder");
  return page;
}

const refuse = async (instruction: string) => {
  throw new Error(`manual: ${instruction}`);
};

describe("pageInput", () => {
  // Slack's select with option groups mostly opens without its first row highlighted when the button
  // is pressed and released at once, which nobody's hand does.
  it("holds the button while it clicks, as a person does", async () => {
    const page = await open();
    await page.evaluate(() => {
      const w = window as unknown as { held?: number };
      let down = 0;
      document.addEventListener("mousedown", (e) => (down = e.timeStamp));
      document.addEventListener("mouseup", (e) => (w.held = e.timeStamp - down));
    });
    await pageInput(page).click(100, 40);
    const held = await page.evaluate(() => (window as unknown as { held?: number }).held);
    expect(held).toBeGreaterThanOrEqual(80);
  });
});

describe("waitForBuilder", () => {
  it("leaves a sign-in page alone while the owner types, then opens the Builder's editor", async () => {
    const context = await browser.newContext({ bypassCSP: true });
    await context.addInitScript({ content: await initScript() });
    await context.route("https://app.slack.com/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: route.request().url().includes("workspace-signin")
          ? '<input id="workspace" placeholder="your-workspace">'
          : route.request().url().includes("/templates")
            ? '<div class="p-bkb_preview__message">a template</div>'
            : BUILDER,
      }),
    );
    const page = await context.newPage();
    await page.goto("https://app.slack.com/workspace-signin?redir=%2Fgantry%2Fblock-kit-builder");
    let navigations = 0;
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) navigations++;
    });
    const logs: string[] = [];
    const waiting = waitForBuilder(page, 20_000, (m) => logs.push(m), 50);
    // The owner takes a while to type the workspace name; dozens of polls pass meanwhile.
    await page.locator("#workspace").pressSequentially("example-workspace", { delay: 100 });
    expect(await page.inputValue("#workspace")).toBe("example-workspace");
    expect(navigations).toBe(0);
    expect(await page.evaluate(() => "sbkCapture" in window)).toBe(false);
    // Signed in, Slack sends the window to the Builder's templates gallery, which has no editor.
    await page.goto("https://app.slack.com/block-kit-builder/T0000001/templates");
    await waiting;
    expect(new URL(page.url()).pathname).toBe("/block-kit-builder/T0000001/builder");
    expect(navigations).toBe(2);
    expect(logs).toEqual([
      "Sign in to Slack in the Chromium window; the capture starts once the Builder opens.",
    ]);
    await context.close();
  });
});

describe("runCapture", () => {
  it("injects the scripts and splits the Builder's panes at half", async () => {
    const page = await open();
    expect(
      await page.evaluate(() => {
        const w = window as unknown as Record<string, unknown>;
        return [typeof w.sbkSnap, typeof w.sbkObserve, localStorage.getItem("bkb_layout")];
      }),
    ).toEqual(["function", "function", '{"codePaneRatio":0.5}']);
    await page.context().close();
  });

  it("records Slack's fonts on a page that clears its list of loaded files", async () => {
    // On some loads Slack's own telemetry clears the resource timings, which snapshot.js names the
    // font files from.
    const page = await open();
    await page.route("https://fonts.test/**", (route) =>
      route.fulfill({ headers: { "access-control-allow-origin": "*" }, body: "" }),
    );
    const html = await page.evaluate(async () => {
      await fetch("https://fonts.test/lato-3-lato-regular-e68cf62.woff2").then((r) => r.text());
      performance.clearResourceTimings();
      await new Promise((r) => setTimeout(r, 50));
      const w = window as unknown as { sbkSnap(win: Window): Promise<string> };
      return w.sbkSnap(window);
    });
    expect(html).toContain(
      '@font-face { font-family: Slack-Lato; font-weight: 400; font-style: normal; src: url("https://fonts.test/lato-3-lato-regular-e68cf62.woff2")',
    );
    await page.context().close();
  });

  it("holds hover and keyboard focus with trusted input and snapshots them", async () => {
    const page = await open();
    const error = await runCapture(
      page,
      [
        { name: "catalog/actions/button@hover-button-2", payload: {} },
        { name: "catalog/actions/button@focus-button-1", payload: {} },
      ],
      refuse,
    );
    expect(error).toBeUndefined();
    const refs = await page.evaluate(
      () => (window as unknown as Record<string, any>).sbkCaptureOutput.references,
    );
    expect(refs["catalog/actions/button@hover-button-2"]).toContain('"input":"hover"');
    expect(refs["catalog/actions/button@focus-button-1"]).toContain(
      "rgb(18, 100, 163) 0px 0px 0px 2px",
    );
    await page.context().close();
  });

  it("clicks and types a probe's steps", async () => {
    const page = await open();
    const error = await runCapture(
      page,
      [
        {
          name: "catalog/input/plain@type-1",
          payload: {},
          probe: { steps: [{ click: "input-1" }, { type: "late" }] },
        },
      ],
      refuse,
    );
    expect(error).toBeUndefined();
    expect(await page.inputValue("input")).toBe("late");
    expect((await recorded(page)).behaviour).toEqual(["catalog/input/plain@type-1"]);
    await page.context().close();
  });

  it("forgets the items whose payload changed, and keeps the rest", async () => {
    const page = await open();
    await runCapture(
      page,
      [
        { name: "catalog/actions/button", payload: {} },
        { name: "catalog/actions/button@dark", payload: {} },
        { name: "catalog/other/thing", payload: {} },
      ],
      refuse,
    );
    await page.reload();
    await recorded(page);
    await forget(page, ["catalog/actions/button", "catalog/actions/button@dark"]);
    expect((await recorded(page)).references).toEqual(["catalog/other/thing"]);
    await page.context().close();
  });

  it("keeps what it captured across a reload, and resets it on request", async () => {
    const page = await open();
    await runCapture(page, [{ name: "catalog/actions/button", payload: {} }], refuse);
    await page.reload();
    expect((await recorded(page)).references).toEqual(["catalog/actions/button"]);
    await resetRecorded(page);
    expect((await recorded(page)).references).toEqual([]);
    await page.context().close();
  });

  it("hands a wait it can't perform to a person, and reports what stopped the run", async () => {
    const page = await open();
    const error = await runCapture(
      page,
      [{ name: "catalog/actions/button@sort-asc", payload: {} }],
      refuse,
    );
    expect(error).toContain("manual: catalog/actions/button@sort-asc");
    await page.context().close();
  });
});
