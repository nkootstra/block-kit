import { join } from "node:path";
import type { Page } from "playwright";

// snapshot.js is pasted into the Builder as it is, so it can't import the rules; they are kept there.
const SNAPSHOT = await Bun.file(join(import.meta.dir, "snapshot.js")).text();
const REPLAY_RULES = SNAPSHOT.match(/const REPLAY_RULES = "([^"]+)";/)?.[1];
if (!REPLAY_RULES) throw new Error("snapshot.js has no REPLAY_RULES");

/**
 * Loads a reference's HTML into the page, with the rules every replay adds (snapshot.js
 * `REPLAY_RULES`). setContent() replaces the document but keeps its JavaScript running, so in a page
 * the previous fixture rendered in, our render's timers and re-renders carried on and could put its
 * open list back into the reference, where the comparison read it as the reference's own. Leaving
 * for about:blank first ends that render.
 */
export async function loadReference(page: Page, html: string): Promise<void> {
  await page.goto("about:blank");
  await page.setContent(html, { waitUntil: "load" });
  await page.addStyleTag({ content: REPLAY_RULES! });
}
