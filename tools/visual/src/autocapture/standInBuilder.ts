/**
 * Preloaded into main.ts by main.browser.ts (`bun --preload`): the run's Chromium is headless and
 * shows a stand-in for Block Kit Builder, so the run needs neither Slack nor a sign-in. The stand-in
 * records every item it is given, and each time a snapshot nobody asked for, as a probe that takes
 * its snapshots in another theme does.
 */
import { chromium } from "playwright";

/** The snapshot the stand-in takes without being asked. */
export const UNASKED = "demo/probe@card+dark";

const BUILDER = `<!doctype html><html><body>
  <div class="CodeMirror"></div><div class="p-bkb_preview__message"></div>
  <script>
    const empty = () => ({ references: {}, actions: {}, behaviour: {} });
    window.sbkCaptureOutput = empty();
    window.sbkCaptureReset = async () => { window.sbkCaptureOutput = empty(); };
    window.sbkCaptureJson = () => JSON.stringify(window.sbkCaptureOutput);
    window.sbkAwaitInstruction = async () => ({ done: true });
    window.sbkCapture = async ({ items }) => {
      if (items.length === 0) return;
      for (const { name } of items) window.sbkCaptureOutput.references[name] = "<html></html>";
      window.sbkCaptureOutput.references["${UNASKED}"] = "<html></html>";
    };
  </script>
</body></html>`;

const launch = chromium.launchPersistentContext.bind(chromium);
chromium.launchPersistentContext = async (profile, options) => {
  const context = await launch(profile, { ...options, headless: true });
  await context.route("https://app.slack.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: BUILDER }),
  );
  return context;
};
