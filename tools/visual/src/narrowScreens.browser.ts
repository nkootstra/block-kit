// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// Draws every fixture in windows from a small phone's to a tablet's, wider and narrower than the
// previews Slack's references were captured in, and checks that everything in it can be reached.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { type Browser, chromium, type Page } from "playwright";
import { pageAssets, type Mount } from "./interaction/harness";
import { LAUNCH_OPTIONS } from "./launch";
import { readPayloads } from "./lock";
import { KNOWN_CUTS, SELECTORS, unreachable } from "./narrowScreens";
import { readPayload } from "./render/payload";
import { loadImage, localFile } from "./samples";

/** A tablet's and the smallest phone's: at 375px and 390px nothing shows that 320px doesn't. */
const WIDTHS = [768, 320];
/** A small phone's window: a dialog or a menu that doesn't fit its height shows here. */
const HEIGHT = 568;
/** A page mostly waits for its next frame, so there are more of them than cores. */
const PAGES = 8;
/** Every element in each block it can be in, and one of each other thing that opens. */
const OPENED =
  /^contexts\/|^catalog\/(data-visualization\/bar-multi-series|table\/basic-data-table|actions\/all-selects)$|^extra\/(modal\/form|confirm\/.*|fidelity\/table\/rows-30|fidelity\/data-table\/mixed|fidelity\/static-select\/no-search.*)$/;

/** People and channels for the selects that list them, with names longer than a list is wide. */
const DIRECTORY: Mount["directory"] = [
  { type: "user", id: "U0123456789", name: "Ada Lovelace", realName: "Ada Lovelace ".repeat(4) },
  { type: "channel", id: "C0123456789", name: "a-channel-with-a-long-name-".repeat(3) },
];

let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch(LAUNCH_OPTIONS);
}, 120_000);
afterAll(() => browser?.close(), 120_000);

async function newPage(): Promise<Page> {
  const page = await browser.newPage({
    viewport: { width: 768, height: HEIGHT },
    reducedMotion: "reduce",
    locale: "en-US",
    timezoneId: "UTC",
  });
  // Samples and emoji from this checkout, and nothing from the network.
  await page.route(/^https?:/, async (route) => {
    const url = route.request().url();
    const image = localFile(url) ? await loadImage(url) : undefined;
    await route.fulfill(
      image
        ? { body: Buffer.from(image.body), contentType: image.type }
        : { status: 404, body: "" },
    );
  });
  const [script, style] = await pageAssets();
  await page.setContent(`<!doctype html><style>${style}</style><div id="root"></div>`);
  await page.addStyleTag({ content: "#sbk-render { max-width: none !important }" });
  await page.addScriptTag({ content: script });
  return page;
}

const frames = (page: Page) =>
  page.evaluate(async () => {
    for (let i = 0; i < 2; i++) await new Promise((r) => requestAnimationFrame(r));
  });

const measure = async (page: Page) => {
  await frames(page);
  return page.evaluate(unreachable, SELECTORS);
};

async function draw(page: Page, payload: unknown): Promise<void> {
  const read = readPayload(JSON.stringify(payload));
  if (!read.ok) throw new Error(read.error);
  const mount = (read.surface === "message"
    ? { blocks: read.blocks, attachments: read.attachments, directory: DIRECTORY }
    : { view: read.view, directory: DIRECTORY }) as unknown as Mount;
  // Off the page, so that no tooltip shows where the last press was.
  await page.mouse.move(-10, -10);
  await page.evaluate(async (m) => {
    // An empty message first, so that nothing the last fixture opened stays open.
    void window.mountBlockKit({ blocks: [] });
    while (document.querySelector(".sbk-block")) await new Promise((r) => requestAnimationFrame(r));
    await window.mountBlockKit(m);
  }, mount);
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((img) => img.decode().catch(() => undefined)));
  });
}

/** Clicks open every collapsed part (tasks, containers, "Show more"), but no menu; false for none. */
const expand = (page: Page) =>
  page.evaluate(async () => {
    let any = false;
    // A plan's tasks only show once the plan is open.
    for (let depth = 0; depth < 3; depth++) {
      const closed = document.querySelectorAll<HTMLElement>(
        // A cut-off cell of a data table opens in a layer; eachLayer presses that button.
        "#sbk-render [aria-expanded=false]:not([aria-haspopup], [role=combobox], .sbk-data-table__expand)",
      );
      if (!closed.length) break;
      any = true;
      for (const el of closed) el.click();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
    return any;
  });

/** Presses one of each kind of control and measures what opens on top of the fixture. */
async function eachLayer(page: Page, visit: (opener: string) => Promise<void>): Promise<void> {
  const controls = "#sbk-render :is(button, input, [role=combobox])";
  const kinds = await page.evaluateHandle((selector) => {
    const first = new Map<string, Element>();
    for (const el of document.querySelectorAll(selector))
      if (el.getClientRects().length && !el.matches(":disabled") && !first.has(el.className))
        first.set(el.className, el);
    return [...first.values()];
  }, controls);
  const layers = () =>
    page.evaluate(
      () => document.querySelectorAll("body > :not(#root, script, style), dialog[open]").length,
    );
  for (const handle of (await kinds.getProperties()).values()) {
    const control = handle.asElement()!;
    // An earlier press can have taken it away: "Hide image" takes the image's buttons.
    if (!(await control.evaluate((el) => el.isConnected && el.getClientRects().length > 0)))
      continue;
    const kind = await control.evaluate((el) => `.${[...el.classList].at(-1) ?? el.tagName}`);
    const before = await layers();
    // Straight to the element: a control can lie under its own drawn copy.
    await control.click({ force: true });
    await frames(page);
    if ((await layers()) > before) await visit(kind);
    await page.keyboard.press("Escape");
    await frames(page);
  }
}

interface Finding {
  fixture: string;
  where: string;
  line: string;
}

async function sweep(): Promise<{ findings: Finding[]; opened: Set<string> }> {
  const findings: Finding[] = [];
  const opened = new Set<string>();
  const queue = [...(await readPayloads())].sort(([a], [b]) => (a < b ? -1 : 1)).values();
  const work = async () => {
    const page = await newPage();
    for (const [fixture, payload] of queue) {
      const keep = async (where: string) => {
        for (const line of await measure(page)) findings.push({ fixture, where, line });
      };
      await draw(page, payload);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: HEIGHT });
        await keep(`${width}px`);
      }
      if (OPENED.test(fixture))
        await eachLayer(page, async (opener) => {
          opened.add(opener);
          await keep(`320px, ${opener} open`);
        });
      if (await expand(page)) await keep("320px, expanded");
    }
    await page.close();
  };
  await Promise.all(Array.from({ length: PAGES }, work));
  return { findings, opened };
}

const explains = (known: (typeof KNOWN_CUTS)[number], { fixture, line }: Finding) =>
  (known.in?.test(fixture) ?? true) && known.line.test(line);

describe("every fixture on a narrow screen", () => {
  let result: Awaited<ReturnType<typeof sweep>>;
  beforeAll(async () => {
    result = await sweep();
  }, 300_000);

  it("can be reached in full, by scrolling down or in Slack's own scrollers", () => {
    const unknown = result.findings.filter((f) => !KNOWN_CUTS.some((known) => explains(known, f)));
    expect(unknown.map((f) => `${f.fixture} at ${f.where}: ${f.line}`)).toEqual([]);
  });

  it("needs every entry in KNOWN_CUTS", () => {
    const unused = KNOWN_CUTS.filter((known) => !result.findings.some((f) => explains(known, f)));
    expect(unused.map((known) => known.reason)).toEqual([]);
  });

  // Without these, a change to how a control opens would leave its layer unmeasured.
  it("had its lists, calendar, menus and confirm dialogs open", () => {
    const openers = [
      ".sbk-button",
      ".sbk-select__input",
      ".sbk-select__control",
      ".sbk-datepicker__toggle",
      ".sbk-timepicker__input--behind",
      ".sbk-overflow__button",
      ".sbk-hover-actions__button",
      ".sbk-table__open",
      ".sbk-data-table__expand",
    ];
    expect(openers.filter((opener) => !result.opened.has(opener))).toEqual([]);
  });
});

describe("unreachable", () => {
  const found = async (html: string) => {
    const page = await browser.newPage({ viewport: { width: 320, height: HEIGHT } });
    await page.setContent(`<!doctype html><style>body { margin: 0 }</style>${html}`);
    const lines = await page.evaluate(unreachable, SELECTORS);
    await page.close();
    return lines;
  };
  const wide = `<button class="wide" style="width: 400px">Save</button>`;

  it.each([
    [
      "a control past the window's edge",
      `<div style="position: fixed">${wide}</div>`,
      [".wide past the window's right edge"],
    ],
    [
      "a control cut off by a box that doesn't scroll",
      `<div class="box" style="overflow: hidden">${wide}</div>`,
      [".wide cut off sideways by .box"],
    ],
    [
      "a page that scrolls sideways",
      `<div style="width: 330px; height: 9px"></div>`,
      ["the page scrolls sideways by 10px"],
    ],
    [
      "a surface that scrolls sideways",
      `<div class="surface" style="overflow: auto">${wide}</div>`,
      [".surface scrolls sideways"],
    ],
    [
      "a list past the window's edge whose text isn't",
      `<div class="sbk-popover" style="position: fixed"><div class="sbk-list" style="width: 330px">Red</div></div>`,
      [".sbk-list past the window's right edge"],
    ],
    [
      "a dialog taller than the window",
      `<div style="position: fixed; top: 0"><p class="end" style="margin: 600px 0 0">End</p></div>`,
      [".end above or below the window"],
    ],
    [
      "nothing in a table's own scroller",
      `<div class="sbk-table__scroll" style="overflow: auto">${wide}</div>`,
      [],
    ],
    [
      "nothing in text shortened with an ellipsis",
      `<div style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap">${"word ".repeat(99)}</div>`,
      [],
    ],
  ] as const)("finds %s", async (_what, html, lines) => {
    expect(await found(html)).toEqual([...lines]);
  });
});
