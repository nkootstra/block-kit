import { spyOn } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright";

/**
 * A stand-in for `packages/block-kit` in the renderer's tests: a directory to pass as `libRoot`
 * whose `<Message>` runs `draw`, the body of a function component given `blocks` and React's
 * `createElement` as `h`. It draws exactly what a test needs, such as a box of a known size, and
 * can leave behind what a payload can't make the real library leave (an open popover, a timer).
 * `kept` is a variable of its module, for a value that outlives a render.
 */
export async function stubLibrary(draw: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "stub-library-"));
  await mkdir(join(root, "src"));
  await writeFile(join(root, "src/styles.css"), "");
  await writeFile(
    join(root, "src/index.ts"),
    `import { createElement as h, useEffect, useState } from "react";
let kept;
export const BlockKitProvider = ({ children }) => children;
export const View = () => null;
export function Message({ blocks }) {${draw}}
`,
  );
  return root;
}

/**
 * Statements for `draw` that break a page once its screenshot is taken, as the page is left. A page
 * can't crash itself, so it asks `watchPages` to.
 */
export const BREAK_PAGE = {
  crash: `console.log("crash when left");`,
  hang: `window.addEventListener("pagehide", () => { for (;;); });`,
};

/**
 * Lists the pages opened by browsers launched until `stop`, and crashes those that ask for it.
 * `initScript` runs in each document before any script of its own.
 */
export function watchPages(initScript?: string): { pages: Page[]; stop(): void } {
  const pages: Page[] = [];
  const launch = chromium.launch.bind(chromium);
  const spy = spyOn(chromium, "launch").mockImplementation(async (options) => {
    const browser = await launch(options);
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (contextOptions) => {
      const context = await newContext(contextOptions);
      if (initScript) await context.addInitScript(initScript);
      context.on("page", (page) => {
        pages.push(page);
        let crashing = false;
        page.on("console", (message) => {
          crashing ||= message.text() === "crash when left";
        });
        const goto = page.goto.bind(page);
        page.goto = async (url, gotoOptions) => {
          if (crashing) await crash(page);
          return goto(url, gotoOptions);
        };
      });
      return context;
    };
    return browser;
  });
  return { pages, stop: () => spy.mockRestore() };
}

/** Kills the process that draws the page. */
export async function crash(page: Page): Promise<void> {
  const chrome = await page.context().newCDPSession(page);
  const crashed = page.waitForEvent("crash");
  // Never answered: the process that would is gone.
  chrome.send("Page.crash").catch(() => {});
  await crashed;
}
