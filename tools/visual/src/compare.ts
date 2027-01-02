/**
 * Pixel-compares our rendering of every fixture against its Block Kit Builder reference snapshot.
 * Needs the playground (`bun run --cwd apps/playground dev`, or a build: see the README).
 *
 *   bun tools/visual/src/compare.ts [fixture-prefix...] [--base=http://localhost:5180]
 *     [--check [--tolerance=0.1] [--baseline=<file>] [--text-baseline=<file>]
 *       [--fixture-baselines=<dir>] [--allow-increase]]
 *     [--update-baseline[=lower]] [--scale=2] [--sample=1/<count>] [--shard=<index>/<count>]
 *     [--hinting] [--workers=1] [--timeout=<seconds>]
 *     [--references=<dir>] [--out=<dir>]
 *
 * A reference named `<fixture>@<state>` was captured after interacting with Slack's preview (a plan
 * expanded, a table sorted, a select opened); states.ts replays the same interaction on our
 * rendering first. `+dark` references render ours in the dark theme and `+mobile` ones at the
 * Builder's mobile width (names.ts). A reference with an open popover (`@open`) compares the message
 * and the popover together, cropped to one box relative to the message on both sides (layout.ts);
 * one with a dialog (`@confirm`, `@dialog`) compares the dialog on its own.
 *
 * Writes reference/actual/diff/compare PNGs to test-results/visual/ (or `--out`), plus report.json
 * and index.html on a full (unfiltered) run or with `--out`.
 *
 * --references reads the references from another directory laid out like fixtures/, such as the
 * captures drift.ts --pixels writes there, and compares only those; payloads, probes and
 * baselines still come from fixtures/. It can't be combined with --check or --update-baseline,
 * whose baselines record the committed references.
 *
 * --update-baseline records each fixture's mismatch in fixtures/visual-baseline.<platform>.json;
 * --update-baseline=lower only adds new fixtures and lowers the ones that improved beyond the
 * tolerance, so it can't hide a regression.
 * --shard runs one slice of the fixtures (shard.ts), so CI can compare them in parallel jobs; each
 * slice checks its own fixtures against the baseline. It can't update the baseline, which a full run
 * rewrites; merge-baseline.ts records it from every slice's report.json instead.
 * --scale renders both sides at that device pixel ratio (default 1), for sharp images such as the
 * landing page's comparison. Baselines are recorded at 1, so don't combine it with --check or
 * --update-baseline.
 *
 * --hinting leaves Chromium's full font hinting on (launch.ts), and reads and writes the
 * `<platform>-hinted` baselines instead. Text a reference draws on one line without hinting stays on
 * one line, a rotated title turns around its own middle (hintedLines.ts), a box that is only as wide
 * as its text follows it (hintedSizes.ts), columns that shrank to fit their row shrink again
 * (hintedShrink.ts), and the boxes around text that takes another number of lines are as tall as
 * that makes them (hintedHeights.ts). CI runs it on a sample and only reports changes.
 *
 * --sample=1/<count> compares a stable fraction of the references (sample.ts: a hash of each name
 * decides), and --shard then slices that sample.
 *
 * --workers compares that many references at a time, each in a browser of its own (workers.ts). A
 * browser that crashes, or takes longer than --timeout (120 seconds) over a reference, fails that
 * reference with an error in the report, and the run ends with exit code 1, also without --check.
 * So does an image or a font that doesn't load on either side (remoteImages.ts, remoteFonts.ts).
 *
 * --check fails when a fixture fails to render or its mismatch exceeds its baseline by more than
 * the tolerance (in percentage points). --baseline compares against another file (CI passes the
 * base branch's, so a pull request can't loosen its own check) and --allow-increase reports
 * regressions instead of failing. A fixture without a baseline entry is reported, not failed.
 * A `@submit-errors` reference's pixels aren't scored (baseline.ts `scoresPixels`): Slack's preview
 * shows none of the errors we draw, so only its text runs are checked.
 * Baselines are per platform because font rasterization differs between operating systems; a
 * platform without one is reported, not failed.
 *
 * A `@hover-<target>` or `@focus-<target>` reference was captured holding real input on one control
 * (names.ts, targets.ts); ours gets the same input from Playwright's pointer and keyboard, and the
 * pointer stays on a hovered control for the screenshot. A rest reference with state styles
 * (snapshot.js `stateStyles`) also has each control's forced `:hover`, `:active`, `:focus` and
 * `:focus-visible` styles compared with ours (stateStyles.ts), reported like motion.
 *
 * A `+full` reference was captured with the preview widened by what its horizontal scroll
 * containers hide and those containers expanded (names.ts); ours renders at the reference's width
 * and expands its own the same way (scrollers.ts). Every reference's scroll containers are
 * scrolled back to Slack's offsets, and a rest reference's overflowing ones are compared with ours
 * by content and visible width, reported as `scroll` lines.
 *
 * Every fixture also gets a text-run check (textRuns.ts): its text runs are matched with the
 * reference's and compared by position, width, font and painted colour, which the pixel diff is
 * too coarse to see. fixtures/text-baseline.<platform>.json records each fixture's findings
 * (`<property>|<text>|<occurrence>`). --check fails on any finding the baseline doesn't list and
 * reports the ones that disappeared; --update-baseline=lower only drops resolved findings (and adds
 * new fixtures), --update-baseline rewrites them. --text-baseline compares against another file.
 *
 * Every picture is also searched for lines, borders and fills that Slack draws in another color than
 * we do, which the pixel diff's threshold hides (colorPairs.ts), and the boxes it shows are compared
 * by size, which padding hides (boxSizes.ts). `<fixture>.<platform>.baseline.json` next to each
 * fixture records them (fixtureBaseline.ts), and --check and --update-baseline treat them as they do
 * text findings. --fixture-baselines reads those files from another directory. --hinting and --scale
 * leave these checks out.
 */
import { readsClock, referenceClock } from "./clock";
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import pixelmatch from "pixelmatch";
import { type Browser, type BrowserContext, chromium, type Page } from "playwright";
import { PNG } from "pngjs";
import {
  type Baseline,
  type Compared,
  hasPixels,
  percent,
  referenceNames,
  type Result,
  scoresPixels,
  textFindingsOf,
  TOLERANCE,
  updateBaselines,
} from "./baseline";
import { type SizeDifference, sizeDifferences, sizeKey } from "./boxSizes";
import { type ColorPair, colorPairKey, findColorPairs } from "./colorPairs";
import { collectTextRuns } from "./collectTextRuns";
import { directoryOrder } from "./directoryOrder";
import { followResizedBars } from "./followBars";
import { compareOptions } from "./compareOptions";
import { emojiWidth, useSelectorEmoji } from "./emojiWidth";
import { exactStarts } from "./exactStarts";
import { cutFocusedField } from "./focusedField";
import { measureWithoutHinting } from "./hintedCanvas";
import { fitTitles, keepLines } from "./hintedLines";
import { fitHeights } from "./hintedHeights";
import { followLabelFonts } from "./labelHeights";
import { shrunkColumns } from "./hintedShrink";
import { contentSizes, type Release, releaseSizes } from "./hintedSizes";
import { placeTooltip, tooltipControl, type TooltipRule, tooltipRule } from "./hintedTooltip";
import { giveSizesOwnImages, withoutSize } from "./imageSizes";
import { launchOptions } from "./launch";
import { placeLinkCard } from "./linkCard";
import { loadReference } from "./loadReference";
import { readMeta } from "./meta";
import { unringPointerFocus } from "./pointerFocus";
import { undoRowAllowance } from "./rowAllowance";
import { sameCaptureRun } from "./sameCaptureRun";
import { releaseNameWidths, SLACK_FILE_SAMPLES } from "./redact";
import { type Box, cropBox, type Layer, roomFor, windowFor } from "./layout";
import { useReferenceBackground } from "./background";
import { pad, pageBackground as referenceBackground, parseRgb, type Rgb } from "./pad";
import { parseReferenceName } from "./names";
import { pictureBoxes } from "./pictureBoxes";
import { drawNativeControl } from "./nativeControl";
import { MissingFiles } from "./fetchFile";
import { RemoteFonts } from "./remoteFonts";
import { fetchImage, waitForImages } from "./remoteImages";
import { routeSamples } from "./samples";
import { heldSnapshots, readProbes, releasePress } from "./probes";
import {
  diffScrollers,
  expandOurs,
  ourScrollers,
  restoreScroll,
  restoreScrollDown,
  type ScrolledDown,
  type Scroller,
} from "./scrollers";
import { compareStateStyles, type StateStyles } from "./stateStyles";
import { stateFor } from "./states";
import { alignRoot, rootOrigin } from "./subpixel";
import {
  checkTextBaseline,
  compareTextRuns,
  type TextBaseline,
  type TextRun,
  type TextRunReport,
} from "./textRuns";
import { numberOption, option, PLAYGROUND, positional } from "./args";
import { FIXTURES, ROOT } from "./paths";
import {
  changesAgainstFixtures,
  readFixtureBaselines,
  updateFixtureBaselines,
  writeFixtureBaselines,
} from "./fixtureBaseline";
import { FontPools } from "./fontFaces";
import { listReferenceNames, readReference, referenceExists } from "./referenceFile";
import { centerTitles } from "./titleMiddle";
import { compareAll } from "./workers";

const args = process.argv.slice(2);
const outArg = option(args, "out");
const OUT = outArg ? resolve(outArg) : join(ROOT, "test-results/visual");
const referencesArg = option(args, "references");
/** Where the references come from: fixtures/, or the directory `--references` names. */
const REFERENCES = referencesArg ? resolve(referencesArg) : FIXTURES;
const base = option(args, "base") ?? PLAYGROUND;
const prefixes = positional(args);
const check = args.includes("--check");
const updateBaseline = args.find((a) => /^--update-baseline(=lower)?$/.test(a));
const lowerOnly = updateBaseline === "--update-baseline=lower";
const allowIncrease = args.includes("--allow-increase");
const scale = numberOption(args, "scale", 1);
if (scale !== 1 && (check || updateBaseline)) {
  throw new Error(
    "--scale renders at a different size than the baselines; drop --check/--update-baseline",
  );
}
if (referencesArg && (check || updateBaseline)) {
  throw new Error(
    "--references compares other references than the baselines record; drop --check/--update-baseline",
  );
}
const shardSpec = option(args, "shard");
if (shardSpec && updateBaseline) {
  throw new Error("--shard runs part of the fixtures; drop it to update the baseline");
}
const tolerance = numberOption(args, "tolerance", TOLERANCE);
const options = compareOptions(args, process.platform, FIXTURES);
const files = options.baselines;
const BASELINE = files.visual;
const checkBaselineArg = option(args, "baseline");
const CHECK_BASELINE = checkBaselineArg ? resolve(checkBaselineArg) : BASELINE;
const TEXT_BASELINE = files.text;
const checkTextBaselineArg = option(args, "text-baseline");
const CHECK_TEXT_BASELINE = checkTextBaselineArg ? resolve(checkTextBaselineArg) : TEXT_BASELINE;
const CHECK_FIXTURES = resolve(option(args, "fixture-baselines") ?? FIXTURES);
/** Whether to look for color pairs and sizes: they are recorded at 1x without hinting. */
const checksFixtures = scale === 1 && !options.hinting;

interface Meta {
  width: number;
  height: number;
  /** Open popovers and dialogs frozen with the preview (snapshot.js); absent in older captures. */
  layers?: Layer[];
  /** The Builder's window, recorded with a fullscreen modal (snapshot.js). */
  window?: { width: number; height: number };
  /** The window's edges, from the preview's left (snapshot.js); absent in older captures. */
  room?: { left: number; right: number };
  /** What each control's state rules change (snapshot.js); absent in older captures. */
  stateStyles?: StateStyles;
  /** The preview's horizontal scroll containers (snapshot.js); absent in older captures. */
  scrollers?: Scroller[];
  /** The containers with `overflow: hidden` that the focus had scrolled (snapshot.js). */
  hiddenScrollers?: Scroller[];
  /** What was scrolled down, layers included. */
  scrolledDown?: ScrolledDown[];
  /** When the reference was captured (snapshot.js). */
  capturedAt?: string;
  payload?: unknown;
  /** Each control address's `data-ref` in the snapshot (snapshot.js). */
  targets?: Record<string, string>;
  /** The real input the capture held on a control (capture.js). */
  input?: { input: string; target: string };
  /** The control that had focus, and whether it matched `:focus-visible` (snapshot.js). */
  focus?: { target?: string; visible: boolean; active?: string };
}

/** Where our open menus and dialogs render: portalled to <body>, outside #sbk-render. */
const OUR_POPOVERS = ".sbk-popover > *, .sbk-tooltip";
/** Above anything in the frozen preview; snapshot.js writes the same on new captures. */
const POPOVER_LAYER_Z = 1000;
const OUR_DIALOGS = ".sbk-confirm, .sbk-select-dialog, .sbk-chart-table";
/** snapshot.js freezes Slack's dialog on a plain page, without the dim Slack draws behind it, so a
 * menu reaching past the dialog's edge shows the page there. Take ours without our dim too. */
const UNDIMMED_DIALOGS =
  ".sbk-select-dialog__overlay{background:none!important}.sbk-confirm__overlay::before,.sbk-chart-table-layer::before{content:none!important}";

/** The modal a question asks about stands above it on that plain page, a few pixels away, so its shadow
 * falls over the question and shows in the question's rounded corners, darker than Slack's own
 * (extra/modal/input-confirm@pick-asks). In the Builder the question lies over the modal and has only
 * its own shadow, which stays. */
const SHADOWLESS_MODAL = "#sbk-reference > .p-bkb_preview_modal{box-shadow:none!important}";

const names = options.select(
  (await referenceNames(REFERENCES)).filter(
    (name) => prefixes.length === 0 || prefixes.some((p) => name.startsWith(p)),
  ),
);

// The references were captured with classic 15px scrollbars (an overflowing block reserves a
// horizontal track below its last line), while headless Chromium hides them (--hide-scrollbars) and
// macOS may overlay them. Give both sides the same fixed-size, fully styled scrollbar after every
// load: an init script doesn't reach the document setContent() reuses, and a styled track without
// a thumb rule paints nothing, so either way one side would draw a native thumb and the other not.
//
// A chart's and a table's scrollers are the exception: Slack leaves them the platform's scrollbar,
// which the references' macOS captures overlaid, taking no space, so the snapshot froze each
// scroller at its content's height. Under a 15px track that froze height overflows and draws a
// second scrollbar, and our wide table and markdown table stood 15px taller than Slack's
// (extra/fidelity/table/long-content, extra/fidelity/markdown/long-content). Both sides' chart and
// table scrollers (Slack's scrollContainer and tableContainerHorizontalOverflow; since the Builder
// hashes its class names (December 2026) the chart's is marked by markChartScrollers and the
// table's found by its role; our
// .sbk-dataviz-scroll, .sbk-table__scroll and .sbk-markdown__table-wrap) get the overlay's footprint instead: none.
// So does the wide table in our full table's dialog (.sbk-chart-table__scroll): a 15px track made the
// dialog's content taller than Slack's and its own thumb 13px shorter
// (extra/fidelity/table/rows-30-columns-20@full-table).
// So do code blocks' (Slack's bk_code_element_html, our .sbk-code-block__scroll) since their
// references were captured again with overlay scrollbars (December 2026): Slack's frozen box ends
// at its last line, and a 15px track made ours 15px taller (catalog/rich-text/preformatted).
/**
 * Marks each chart's scroller in a reference, the block's outermost element around the chart (a
 * layout holds its blocks in items: extra/fidelity/layout/aligned-data@mobile), for
 * SCROLLBAR_CSS: the Builder hashes the class it had (`scrollContainer__…`), and a `:has()` rule
 * would change when Chromium restyles our data table's hover-only scrollbar.
 */
const markChartScrollers = (page: Page) =>
  page.evaluate(() => {
    for (const chart of document.querySelectorAll('[aria-label*=" chart: "]')) {
      const wrapper = chart.closest(
        '.p-block_kit_renderer__block_wrapper, [data-qa="bk_layout_item"]',
      );
      const scroller = wrapper && [...wrapper.children].find((child) => child.contains(chart));
      scroller?.setAttribute("data-sbk-chart-scroller", "");
    }
  });

const SCROLLBAR_CSS = `
::-webkit-scrollbar { width: 15px; height: 15px; background: transparent; }
::-webkit-scrollbar-thumb { background: rgba(29, 28, 29, 0.35); border: 4px solid transparent; border-radius: 8px; background-clip: padding-box; }
[class*="scrollContainer__"]::-webkit-scrollbar, [class*="tableContainerHorizontalOverflow__"]::-webkit-scrollbar, [data-sbk-chart-scroller]::-webkit-scrollbar, [role="table"][tabindex="0"]:not([id^="data-table-"])::-webkit-scrollbar, .sbk-dataviz-scroll::-webkit-scrollbar, .sbk-table__scroll::-webkit-scrollbar, .sbk-chart-table__scroll::-webkit-scrollbar, .sbk-markdown__table-wrap::-webkit-scrollbar, [data-qa="bk_code_element_html"]::-webkit-scrollbar, .sbk-code-block__scroll::-webkit-scrollbar { width: 0; height: 0; }
`;

/** What every page gets, on both sides: the scrollbars above and the system emoji's width. */
const BOTH_SIDES_CSS = `${await emojiWidth(process.platform)}${SCROLLBAR_CSS}`;

/**
 * Slack's Home tab is cut off by the Builder's frame around the preview, which a snapshot leaves out:
 * one with a tooltip beyond the tab shows all of an image that runs on there
 * (extra/home/common-blocks@focus-menu-1). So ours isn't cut off either. At rest both are, at the
 * edge of the picture.
 */
const UNFRAMED_HOME = ".sbk-home__content { overflow: visible; }";

/** Selects again the text snapshot.js recorded as selected in the reference's focused field. */
const restoreSelection = (p: Page) =>
  p.evaluate(() => {
    const field = document.querySelector<HTMLInputElement>("[data-sbk-selection]");
    if (!field) return;
    const [start, end] = (field.dataset.sbkSelection ?? "").split(" ").map(Number);
    // The frozen field draws Slack's ring itself; the browser's focus outline isn't Slack's.
    field.style.outline = "none";
    field.focus({ preventScroll: true });
    field.setSelectionRange(start ?? 0, end ?? 0);
  });

/** The selection snapshot.js recorded in the reference's focused field, as "start end". */
const recordedSelection = (p: Page) =>
  p.evaluate(
    () =>
      document.querySelector("[data-sbk-selection]")?.getAttribute("data-sbk-selection") ?? null,
  );

/**
 * Gives our focused field the selection the reference recorded. The Builder's Tab into a text field
 * selects its value, as a Tab into ours does; our states focus by script, which doesn't
 * (catalog/actions/timepicker@focus-field-1+dark). A reference that recorded none had only a
 * caret, so ours drops its selection: a real click into Slack's date field sometimes selects the
 * date and sometimes leaves a caret, where ours always selects it
 * (contexts/datetimepicker/modal-input@open+dark, 6 December 2026).
 */
const mirrorSelection = (p: Page, recorded: string | null) =>
  p.evaluate((recorded) => {
    const field = document.activeElement;
    // A checkbox, radio or email field has no selection to set (selectionStart is null).
    if (!(field instanceof HTMLInputElement) || field.selectionStart === null) return;
    if (recorded === null) {
      field.setSelectionRange(field.selectionEnd, field.selectionEnd);
      return;
    }
    if (field.selectionStart !== field.selectionEnd) return;
    const [start, end] = recorded.split(" ").map(Number);
    field.setSelectionRange(start ?? 0, end ?? 0);
  }, recorded);

/**
 * snapshot.js draws a dialog after the preview in the page's flow, and the preview can end on a
 * half pixel (a message's 16.5px header). Slack centres its dialogs on whole pixels, so start the
 * dialog's layer on the next one rather than draw it half a pixel off.
 */
const snapDialog = (p: Page) =>
  p.evaluate(() => {
    const host = document.querySelector<HTMLElement>('[data-sbk-layer="dialog"]');
    if (!host) return;
    const top = host.getBoundingClientRect().top;
    host.style.marginTop = `${Math.ceil(top) - top}px`;
  });

/**
 * snapshot.js places a popover at its offset from the preview and draws a dialog after the
 * preview in the page's flow, so a list Slack opened over a dialog lands beside it instead. Moves
 * each popover into the dialog's layer at its offset from the dialog, where Slack drew it.
 */
const layOverDialog = (p: Page, layers: Layer[]) =>
  p.evaluate((boxes) => {
    const dialog = boxes.find((l) => l.kind === "dialog");
    const host = document.querySelector<HTMLElement>('[data-sbk-layer="dialog"]');
    if (!dialog || !host) return;
    host.style.position = "relative";
    const popovers = boxes.filter((l) => l.kind === "popover");
    document.querySelectorAll<HTMLElement>('[data-sbk-layer="popover"]').forEach((el, i) => {
      const popover = popovers[i];
      if (!popover) return;
      el.style.left = `${popover.x - dialog.x}px`;
      el.style.top = `${popover.y - dialog.y}px`;
      host.append(el);
    });
  }, layers);

/**
 * All of a font's or an image's tries take less than the 30 seconds Playwright gives a page to load,
 * and less than IMAGES_TIMEOUT, so that what fails is the file, by name, and not the page.
 */
const FETCH_TIMEOUT = options.timeout / 15;
const fonts = new RemoteFonts(FETCH_TIMEOUT);

// The reference loads remote images through Slack's slack-imgs.com proxy, which recompresses them,
// and picsum.photos returns a different random image per request. Serve the original bytes of each
// image, loaded once, to both sides so only rendering differences remain. Our samples
// (cdn.block-kit.dev/samples/, which every fixture's images are) come from their committed copies
// in fixtures/assets/samples/, also behind the proxy, so the comparison needs no network for them.
// Slack's own images (the app icon and emoji on a.slack-edge.com) are fetched, by the harness like
// the rest, so that one the network drops is asked for again (remoteImages.ts).
/** How long a side may wait for its images. */
const IMAGES_TIMEOUT = (options.timeout * 3) / 10;
const imageCache = new Map<string, ReturnType<typeof fetchImage>>();
/** Why an image a page asked for couldn't be served, by its URL. */
const imageProblems = new Map<string, string>();
const routeImages = (context: BrowserContext) =>
  context.route(/^https?:/, async (route) => {
    const url = route.request().url();
    if (route.request().resourceType() !== "image" || new URL(url).origin === new URL(base).origin)
      return route.fallback();
    const asked = withoutSize(url);
    const proxied = new URL(asked).hostname === "slack-imgs.com";
    const key = proxied ? (new URL(asked).searchParams.get("url") ?? asked) : asked;
    let file = imageCache.get(key);
    if (!file) {
      file = fetchImage(key, { timeout: FETCH_TIMEOUT });
      imageCache.set(key, file);
    }
    const image = await file;
    if ("problem" in image) {
      imageProblems.set(url, image.problem);
      return route.fulfill({ status: 404, body: "" });
    }
    await route.fulfill({
      body: Buffer.from(image.body),
      headers: { "content-type": image.type, "access-control-allow-origin": "*" },
    });
  });

// A Slack file in a reference is redacted to a placeholder (SLACK_FILE_SAMPLES in redact.ts),
// whichever of the file's URLs Slack used (the original or a thumbnail). Serve both sides the
// committed copy of the file the Builder showed (the beagle or the dinner table sample), so they
// draw the same pixels; the playground's `slackFile` resolver returns the same placeholder URL.
const slackFiles = await Promise.all(
  Object.entries(SLACK_FILE_SAMPLES).map(
    async ([url, sample]) =>
      [url, await Bun.file(join(FIXTURES, "assets/samples", sample)).arrayBuffer()] as const,
  ),
);
const routeSlackFile = async (context: BrowserContext) => {
  for (const [url, file] of slackFiles)
    await context.route(
      (asked) => withoutSize(asked.href) === url,
      (route) =>
        route.fulfill({
          body: Buffer.from(file),
          headers: { "content-type": "image/jpeg", "access-control-allow-origin": "*" },
        }),
    );
};

/** A context both sides can be drawn in, with every font and image served as above. */
async function openContext(browser: Browser): Promise<BrowserContext> {
  const context = await browser.newContext({
    viewport: { width: 1200, height: 900 },
    deviceScaleFactor: scale,
    locale: "en-US",
    timezoneId: "UTC",
  });
  await fonts.route(context);
  await routeImages(context);
  await routeSamples(context);
  await routeSlackFile(context);
  return context;
}

/** What one of `--workers` draws in, with browsers of its own. */
interface Worker {
  context: BrowserContext;
  /** The page most references are drawn in, one after another. */
  sharedPage: Page;
  /**
   * With hinting on, each reference is also laid out without it, to see which of its text Slack drew
   * on one line, which rotated titles fill their box (hintedLines.ts) and which boxes are only as
   * wide as their text (hintedSizes.ts) or as tall as what they hold (hintedHeights.ts).
   */
  plainPage?: Page;
}

async function openWorker(): Promise<Worker> {
  const context = await openContext(await chromium.launch(options.launch));
  if (options.hinting) await measureWithoutHinting(context);
  const sharedPage = await context.newPage();
  if (!options.hinting) return { context, sharedPage };
  const plain = await openContext(await chromium.launch(launchOptions()));
  return { context, sharedPage, plainPage: await plain.newPage() };
}

const closeWorker = ({ context, plainPage }: Worker) =>
  Promise.all([context.browser()?.close(), plainPage?.context().browser()?.close()]);

/**
 * Lets transitions and smooth scrolling started by a state's clicks finish before the screenshot,
 * with the pointer out of the way unless the state is the pointer resting on a control.
 */
async function afterInteraction(page: Page, keepPointer = false) {
  if (!keepPointer) await page.mouse.move(0, 0);
  await page.waitForTimeout(600);
}

async function settle(page: Page, side: "Slack's" | "our") {
  // A code block that names its language gets its colours once Shiki and the grammar load; it's
  // marked `data-sbk-highlighting` until then.
  await page.waitForFunction(() => !document.querySelector("[data-sbk-highlighting]"));
  await filesLoaded(page, side);
}

async function filesLoaded(page: Page, side: "Slack's" | "our") {
  await fonts.wait(page, side);
  await giveSizesOwnImages(page, IMAGES_TIMEOUT);
  await waitForImages(page, side, IMAGES_TIMEOUT, imageProblems);
}

async function shot(page: Page, selector: string): Promise<PNG> {
  const el = page.locator(selector).first();
  return PNG.sync.read(await el.screenshot({ animations: "disabled" }));
}

/** Each matched element's box, relative to the first match (the message). */
async function boxesOf(page: Page, selector: string): Promise<Box[]> {
  return page.evaluate((sel) => {
    const els = [...document.querySelectorAll(sel)];
    const origin = els[0]!.getBoundingClientRect();
    return els.map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x - origin.x, y: r.y - origin.y, width: r.width, height: r.height };
    });
  }, selector);
}

/** A screenshot of `box`, relative to the first element `selector` matches. */
async function shotBox(page: Page, selector: string, box: Box): Promise<PNG> {
  const origin = await page.locator(selector).first().boundingBox();
  if (!origin) throw new Error(`no element matches ${selector}`);
  const clip = { x: origin.x + box.x, y: origin.y + box.y, width: box.width, height: box.height };
  const viewport = page.viewportSize();
  return PNG.sync.read(
    await page.screenshot({
      animations: "disabled",
      // Only for a box below the fold: a full-page capture resizes the page to its content and
      // loses a scroller's thumb on the way (our time list drew none where Slack's had one).
      fullPage:
        !viewport || clip.y + clip.height > viewport.height || clip.x + clip.width > viewport.width,
      clip,
    }),
  );
}

// Each reference gets every snapshot's pooled fonts, and each must record Lato 3 (fontFaces.ts).
const fontPools = new FontPools();
for (const referenceName of await listReferenceNames(FIXTURES)) {
  fontPools.add(referenceName, await readReference(FIXTURES, referenceName));
}
if (REFERENCES !== FIXTURES) {
  for (const referenceName of await listReferenceNames(REFERENCES)) {
    fontPools.add(referenceName, await readReference(REFERENCES, referenceName));
  }
}

const probes = await readProbes();
const held = heldSnapshots(probes);

/**
 * Each option row a reference shows, or each element `selector` finds instead, as directoryOrder
 * reads it. Runs in the page.
 */
const listedRows = (selector = '[role="option"]') =>
  [...document.querySelectorAll(selector)].map((o) => {
    const text = o.textContent ?? "";
    const nameEl = o.querySelector('[data-qa="member_name"]');
    const presence = o
      .querySelector('[data-qa="presence_indicator"]')
      ?.getAttribute("data-qa-type");
    const name = nameEl?.childNodes[0]?.textContent?.trim() ?? "";
    const extra = [...(nameEl?.querySelectorAll("span") ?? [])]
      .map((e) => e.textContent?.trim() ?? "")
      .find((t) => t && t !== "(you)");
    return {
      text,
      locked: !!o.querySelector('[data-qa="lock"]'),
      member: nameEl
        ? {
            you: /\(you\)/.test(nameEl.textContent ?? ""),
            badge: extra,
            real: name !== "" && text.split(name).length > 2,
            // Slack's `status-member` is an away member's ring; `-filled` is an active one's dot.
            presence: presence?.includes("slackbot")
              ? ("slackbot" as const)
              : presence?.includes("member")
                ? presence.includes("dnd")
                  ? presence.includes("filled")
                    ? ("dnd" as const)
                    : ("away_dnd" as const)
                  : presence.includes("filled")
                    ? ("active" as const)
                    : ("away" as const)
                : undefined,
          }
        : undefined,
    };
  });

/**
 * Compares one reference. Rejects when the browser broke or an image or font is missing: our side failing to
 * render is a result.
 */
async function compareOne(
  name: string,
  { context, sharedPage, plainPage }: Worker,
): Promise<Result> {
  // A placeholder in a box frozen around the real name leaves what follows it out of place.
  const html = centerTitles(releaseNameWidths(await readReference(REFERENCES, name)));
  const meta = readMeta<Meta>(html) ?? ({} as Meta);
  const icon = html.match(
    /<img[^>]*class="(?:p-bkb_preview__app_icon|p-bkb_preview_modal__title_icon)"[^>]*src="([^"]+)"/,
  )?.[1];
  // Slack's calendar marks the day the reference was captured as today, and ours marks the day the
  // comparison runs, so a calendar reference drifted a day each day. Ours gets a page whose clock
  // reads the capture day. A datetimepicker fills in the time of day when a date is picked, and a
  // date can read "9 months ago" or leave out its year, so their pages read the capture time
  // (for a picked datetimepicker, the minute its time field shows: referenceClock).
  const today = html.match(
    /c-date_picker_calendar__date--is_today[^>]*?data-value="(\d{4}-\d{2}-\d{2})"/,
  )?.[1];
  const clock = today
    ? new Date(`${today}T12:00:00`)
    : meta.capturedAt && readsClock(meta.payload)
      ? referenceClock(html, new Date(meta.capturedAt))
      : undefined;
  // A dialog is drawn in a window the size of the Builder's (layout.ts windowFor).
  const modalWindow = windowFor(meta);
  const page = clock || modalWindow ? await context.newPage() : sharedPage;
  if (clock) await page.clock.setFixedTime(clock);
  if (modalWindow) await page.setViewportSize(modalWindow);

  const parsed = parseReferenceName(name);
  const layers = meta.layers ?? [];
  const dialog = layers.some((l) => l.kind === "dialog");
  const popovers = layers.some((l) => l.kind === "popover");
  // Our page gets the reference's background in both themes: the dark theme leaves parts of the
  // message transparent, and in either the Builder's 36px gutter right of a message shows it.
  const pageBackground = referenceBackground(html);
  // What each side compares: the message, the message with its popovers, or a dialog with any
  // popover layOverDialog moved into it.
  const refTarget = dialog ? '[data-sbk-layer="dialog"] > *' : "#sbk-reference > *";
  const ourTarget = dialog
    ? popovers
      ? `${OUR_DIALOGS}, ${OUR_POPOVERS}`
      : OUR_DIALOGS
    : popovers
      ? `#sbk-render > *, ${OUR_POPOVERS}`
      : "#sbk-render > *";

  const focused = meta.focus?.target ? meta.targets?.[meta.focus.target] : undefined;
  /** The controls whose state the browser itself draws, on a native one (nativeControl.ts). */
  const browserDrawn = {
    hovered:
      meta.input?.input === "hover" && meta.targets ? meta.targets[meta.input.target] : undefined,
    focused: meta.focus?.visible ? focused : undefined,
  };
  // A control a click focused: Slack's screen drew no auto outline on it (pointerFocus.ts).
  const pointerFocused = meta.focus?.visible === false ? focused : undefined;

  await loadReference(page, html);
  await page.addStyleTag({ content: fontPools.faces() + BOTH_SIDES_CSS });
  await markChartScrollers(page);
  await settle(page, "Slack's");
  await useSelectorEmoji(page, process.platform);
  const state = stateFor(name, probes);
  // The control a tooltip or a card opened over.
  const anchor = meta.input && meta.targets?.[meta.input.target];
  const hovered = state?.hovered ? meta.targets?.[state.hovered] : undefined;
  let sizes: Release[] = [];
  let tooltip: TooltipRule | null = null;
  let tipControl: string | undefined;
  if (plainPage) {
    await plainPage.setViewportSize(page.viewportSize()!);
    await loadReference(plainPage, html);
    await plainPage.addStyleTag({ content: fontPools.faces() + BOTH_SIDES_CSS });
    await markChartScrollers(plainPage);
    await settle(plainPage, "Slack's");
    await useSelectorEmoji(plainPage, process.platform);
    await keepLines(page, plainPage);
    await fitTitles(page, plainPage);
    sizes = await plainPage.evaluate(contentSizes);
    sizes.push(...(await plainPage.evaluate(shrunkColumns, sizes)));
    await releaseSizes(page, sizes);
    await fitHeights(page, plainPage);
    if (popovers && !dialog) {
      tipControl = await plainPage.evaluate(tooltipControl, [anchor, hovered] as const);
      tooltip = await plainPage.evaluate(tooltipRule, [tipControl, sizes, meta.room] as const);
    }
  }
  await restoreSelection(page);
  await page.evaluate(unringPointerFocus, pointerFocused);
  await page.evaluate(cutFocusedField, focused);
  await page.evaluate(undoRowAllowance);
  await page.evaluate(exactStarts);
  await page.evaluate(followLabelFonts);
  const scrolled = [...(meta.scrollers ?? []), ...(meta.hiddenScrollers ?? [])];
  await restoreScroll(page, scrolled, options.hinting);
  await restoreScrollDown(page, meta.scrolledDown, options.hinting);
  if (dialog) {
    await page.addStyleTag({ content: SHADOWLESS_MODAL });
    await snapDialog(page);
  }
  if (parsed.interaction && !state)
    console.warn(`  no STATES entry for ${name}; comparing its initial state`);
  if (state?.reference) await state.reference(page);
  // A popover's crop needs both sides' boxes, so the reference is kept open on its own page.
  const refPage = popovers ? await context.newPage() : page;
  if (popovers) {
    await loadReference(refPage, html);
    // Slack draws popovers in a layer above the preview; frozen beside it with no z-index, one
    // would paint under a hovered block (`p-bkb_preview__rendered-block`, z-index 1).
    await refPage.addStyleTag({
      content: `${fontPools.faces()}${BOTH_SIDES_CSS}[data-sbk-layer="popover"]{z-index:${POPOVER_LAYER_Z}}`,
    });
    await markChartScrollers(refPage);
    await settle(refPage, "Slack's");
    await useSelectorEmoji(refPage, process.platform);
    if (plainPage) {
      await keepLines(refPage, plainPage);
      await fitTitles(refPage, plainPage);
      await releaseSizes(refPage, [...sizes, ...(tooltip?.sizes ?? [])]);
      await fitHeights(refPage, plainPage);
    }
    await restoreSelection(refPage);
    await refPage.evaluate(unringPointerFocus, pointerFocused);
    await refPage.evaluate(cutFocusedField, focused);
    await refPage.evaluate(undoRowAllowance);
    await refPage.evaluate(exactStarts);
    await refPage.evaluate(followLabelFonts);
    const link = anchor ?? hovered;
    if (link && !dialog) await refPage.evaluate(placeLinkCard, `[data-ref="${link}"]`);
    if (dialog) {
      await refPage.addStyleTag({ content: SHADOWLESS_MODAL });
      await snapDialog(refPage);
      await layOverDialog(refPage, layers);
    }
    // After the list is laid over the dialog: an element that moves in the page is back at its top.
    await restoreScroll(refPage, scrolled, options.hinting);
    await restoreScrollDown(refPage, meta.scrolledDown, options.hinting);
    if (tooltip && tipControl)
      await refPage.evaluate(placeTooltip, [tooltip.align, tipControl] as const);
    await refPage.evaluate(followResizedBars, anchor);
  }
  await drawNativeControl(refPage, browserDrawn);
  const refBoxes = await boxesOf(refPage, refTarget);
  const refSelection = await recordedSelection(refPage);
  let reference = popovers ? undefined : await shot(page, refTarget);
  const referenceRuns: TextRun[] = await refPage.evaluate(collectTextRuns, refTarget);
  const referenceOrigin = await refPage.evaluate(rootOrigin, refTarget);
  const checked = checksFixtures && scoresPixels(name);
  const referencePictures = checked ? await refPage.evaluate(pictureBoxes, refTarget) : [];

  const url = new URL(base);
  url.searchParams.set("render", parsed.fixture);
  url.searchParams.set("width", String(meta.width));
  if (parsed.theme === "dark") url.searchParams.set("theme", "dark");
  if (icon) url.searchParams.set("icon", icon.replace(/&amp;/g, "&"));
  // The Builder loads the names of members some time after the blocks. Slackbot is the only one a
  // fixture can mention, so ours knows the name when the reference does.
  if (html.includes('data-member-label="@Slackbot"')) url.searchParams.set("slackbot", "");
  // Nor had it looked up anyone in a reference that draws people it doesn't know as loading.
  if (html.includes("c-missing_text--unknown")) url.searchParams.set("looking-up", "");
  // Taken while the Builder held the action's request: ours holds its actions the same way.
  if (parsed.interaction && held.has(`${parsed.fixture}@${parsed.interaction}`))
    url.searchParams.set("hold", "");
  // A pick shows its value, not the list: the list it picked from is the one the fixture's @open
  // reference shows (filtered-conversations-select@pick picks by position), when the two were
  // captured in the same run. One recaptured on its own later may list the workspace differently.
  let listed = directoryOrder(
    await refPage.evaluate(listedRows, state?.listsPicked ? '[data-qa="token_member"]' : undefined),
  );
  const openSibling = `${parsed.fixture}@open`;
  if (
    listed.length === 0 &&
    parsed.interaction === "pick" &&
    (await referenceExists(REFERENCES, openSibling))
  ) {
    const openHtml = await readReference(REFERENCES, openSibling);
    if (sameCaptureRun(meta.capturedAt, readMeta<Meta>(openHtml)?.capturedAt)) {
      const listPage = await context.newPage();
      await loadReference(listPage, openHtml);
      listed = directoryOrder(await listPage.evaluate(listedRows, undefined));
      await listPage.close();
    } else {
      console.warn(
        `  ${name}: ${parsed.fixture}@open was captured in another run; its list is left out`,
      );
    }
  }
  if (listed.length > 0) url.searchParams.set("directory", listed.join(","));
  const room = roomFor(layers);
  const ourWindow = page.viewportSize();
  const errors: string[] = [];
  const onError = (err: Error) => errors.push(err.message);
  page.on("pageerror", onError);
  let actual: PNG;
  let ourRuns: TextRun[];
  let ourPictures: Box[] = [];
  let ourBoxes: Box[];
  let crop: Box;
  let stateStyles: string[] | undefined;
  let scrollers: string[] | undefined;
  try {
    await page.goto(url.href, { waitUntil: "load" });
    await page.addStyleTag({ content: fontPools.ourFaces() + BOTH_SIDES_CSS + UNFRAMED_HOME });
    await useReferenceBackground(page, html);
    if (dialog) await page.addStyleTag({ content: UNDIMMED_DIALOGS });
    if (room.left || room.top)
      await page.addStyleTag({
        content: `#sbk-render{margin-left:${room.left}px;margin-top:${room.top}px}`,
      });
    await page.waitForSelector("#sbk-render > *", { timeout: 10_000 });
    await settle(page, "our");
    await useSelectorEmoji(page, process.platform);
    if (!parsed.full && !state && meta.scrollers)
      scrollers = diffScrollers(meta.scrollers, await ourScrollers(page));
    if (state) {
      // A picture taller than the window is taken by resizing the page, which can end a hover and
      // close its tooltip (extra/home/container-images@hover-menu-1), so the window grows first.
      const tall = Math.ceil(meta.height + room.top) + 100;
      if (state.keepPointer && ourWindow && tall > ourWindow.height)
        await page.setViewportSize({ width: ourWindow.width, height: tall });
      await state.ours(page, popovers ? refPage : undefined);
      await afterInteraction(page, state.keepPointer);
      await mirrorSelection(page, refSelection);
    }
    if (parsed.full) await expandOurs(page);
    // What the state opened may show images and use fonts of its own.
    if (state || parsed.full) {
      await filesLoaded(page, "our");
      await useSelectorEmoji(page, process.platform);
    }
    // Start our root at the same fraction of a pixel as the reference's, with or without
    // popovers (subpixel.ts alignRoot).
    await alignRoot(page, ourTarget, referenceOrigin);
    ourBoxes = await boxesOf(page, ourTarget);
    if (popovers) {
      crop = cropBox(refBoxes, ourBoxes);
      reference = await shotBox(refPage, refTarget, crop);
      actual = await shotBox(page, ourTarget, crop);
    } else {
      // Slack's message includes the 36px gutter it keeps for block menus, and ours doesn't, so
      // take ours at the reference's size: a focus ring on a control at our right edge reaches
      // into that gutter, as Slack's does, instead of being cut off at our message's edge.
      // The picture is in device pixels and a crop in CSS ones.
      const ref = reference
        ? [{ x: 0, y: 0, width: reference.width / scale, height: reference.height / scale }]
        : [];
      crop = cropBox(ref, ourBoxes);
      actual = await shotBox(page, ourTarget, crop);
    }
    if (checked) ourPictures = await page.evaluate(pictureBoxes, ourTarget);
    ourRuns = await page.evaluate(collectTextRuns, ourTarget);
    if (meta.stateStyles && !state) stateStyles = await compareStateStyles(page, meta.stateStyles);
  } catch (err) {
    if (err instanceof MissingFiles) throw err;
    // Rejects when it wasn't our rendering that failed, but the page that crashed or hangs.
    await page.goto("about:blank");
    const error = errors[0] ?? firstLine(err as Error);
    console.log(`  FAIL   ${name}  ${error}`);
    return { name, reference: { width: meta.width, height: meta.height }, error };
  } finally {
    page.off("pageerror", onError);
    // The page is used again: a button left down would press on what the next reference shows.
    if (state?.pressed) await releasePress(page);
    if (ourWindow) await page.setViewportSize(ourWindow);
    if (refPage !== page) await refPage.close();
    if (page !== sharedPage) await page.close();
  }
  if (!reference) throw new Error(`${name}: no reference screenshot`);
  // Ends our render, so that a page it broke fails this reference and not the next one.
  if (page === sharedPage) await page.goto("about:blank");

  const width = Math.max(reference.width, actual.width);
  const height = Math.max(reference.height, actual.height);
  // Pad with the reference's page background.
  const background = parseRgb(pageBackground);
  const a = pad(reference, width, height, background);
  const b = pad(actual, width, height, background);
  const diff = new PNG({ width, height });
  // Only the differing pixels (red, yellow for anti-aliasing); the rest is drawn by fadeInto.
  const mismatch = pixelmatch(a.data, b.data, diff.data, width, height, {
    threshold: 0.1,
    diffMask: true,
  });
  fadeInto(diff, a, background ?? [255, 255, 255]);

  const file = (kind: string) => join(OUT, `${name}.${kind}.png`);
  await mkdir(dirname(file("x")), { recursive: true });
  await writeFile(file("reference"), PNG.sync.write(a));
  await writeFile(file("actual"), PNG.sync.write(b));
  await writeFile(file("diff"), PNG.sync.write(diff));
  await writeFile(file("compare"), PNG.sync.write(sideBySide([a, b, diff])));

  // A box from the root's corner starts at the crop's corner, on the fraction of a pixel it has.
  const inPicture = (box: Box): Box => ({
    ...box,
    x: box.x - crop.x + fraction(referenceOrigin.x + crop.x),
    y: box.y - crop.y + fraction(referenceOrigin.y + crop.y),
  });
  const colors: ColorPair[] | undefined = checked
    ? findColorPairs(a, b, {
        slack: referencePictures.map(inPicture),
        ours: ourPictures.map(inPicture),
      })
    : undefined;
  const boxSizes: SizeDifference[] | undefined = checked
    ? sizeDifferences(refBoxes, ourBoxes, { dialog })
    : undefined;

  const result: Compared = {
    name,
    reference: { width: reference.width, height: reference.height },
    actual: { width: actual.width, height: actual.height },
    mismatch,
    ratio: mismatch / (width * height),
    text: compareTextRuns(referenceRuns, ourRuns),
    ...(colors && { colors }),
    ...(boxSizes && { sizes: boxSizes }),
    ...(stateStyles && { stateStyles }),
    ...(scrollers && { scrollers }),
  };
  const text = result.text;
  console.log(
    `${(result.ratio * 100).toFixed(2).padStart(6)}%  ${name}  ref ${reference.width}x${reference.height}  ours ${actual.width}x${actual.height}  text ${text.matched}/${referenceRuns.length} matched, ${text.findings.length} flagged${text.motion.length > 0 ? `, ${text.motion.length} moving differently` : ""}${colors?.length ? `, ${colors.length} color pairs` : ""}${boxSizes?.length ? `, ${boxSizes.length} sizes differ` : ""}${stateStyles?.length ? `, ${stateStyles.length} state styles differ` : ""}${scrollers?.length ? `, ${scrollers.length} scroll differences` : ""}${scoresPixels(name) ? "" : ", pixels not scored"}`,
  );
  // A filtered run is for iterating on a few fixtures, so it lists what the text check flagged.
  if (prefixes.length > 0) {
    for (const line of describeTextRuns(text)) console.log(`         ${line}`);
    for (const pair of colors ?? [])
      console.log(
        `         colors ${colorPairKey(pair)}: ${pair.length}px ${pair.direction} from ${pair.x},${pair.y}`,
      );
    for (const size of boxSizes ?? []) console.log(`         size ${sizeKey(size)}`);
    for (const line of stateStyles ?? []) console.log(`         state ${line}`);
    for (const line of scrollers ?? []) console.log(`         scroll ${line}`);
  }
  return result;
}

const brokenNames: string[] = [];
const results = await compareAll({
  names,
  workers: options.workers,
  timeout: options.timeout,
  open: openWorker,
  close: closeWorker,
  compare: compareOne,
  broken: (name, err) => {
    const error =
      err instanceof MissingFiles ? err.message : `the browser crashed or hung: ${firstLine(err)}`;
    console.error(`  FAIL   ${name}: ${error}`);
    brokenNames.push(name);
    return { name, reference: { width: 0, height: 0 }, error };
  },
});

// Filtered runs are for iterating on a few fixtures; only a full run rewrites the report, unless
// it goes to a directory of its own.
if (prefixes.length === 0 || outArg) {
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, "report.json"), JSON.stringify(results, null, 2));
  await writeFile(join(OUT, "index.html"), report(results));
}
const drawn = results.filter(hasPixels);
const failed = results.length - drawn.length;
const scored = drawn.filter((r) => scoresPixels(r.name));
const mean = scored.reduce((s, r) => s + r.ratio, 0) / Math.max(scored.length, 1);
const unscored = drawn.length - scored.length;
console.log(
  `\n${results.length} fixtures${failed > 0 ? `, ${failed} failed` : ""}, mean mismatch ${(mean * 100).toFixed(2)}%${unscored > 0 ? ` (${unscored} not scored)` : ""}`,
);
if (prefixes.length === 0 || outArg) console.log(`report: ${join(OUT, "index.html")}`);

if (brokenNames.length > 0) {
  // Not something our rendering did, so no baseline may be recorded from this run.
  console.error(
    `\nThe browser broke or a file was missing on ${brokenNames.length}: ${brokenNames.join(", ")}`,
  );
  if (updateBaseline) process.exit(1);
  process.exitCode = 1;
}

const readBaseline = async (file: string): Promise<Baseline> =>
  existsSync(file) ? await Bun.file(file).json() : {};
const readTextBaseline = async (file: string): Promise<TextBaseline> =>
  existsSync(file) ? await Bun.file(file).json() : {};
const textFindings = textFindingsOf(results);

if (updateBaseline) {
  // A filtered run only updates the fixtures it ran, and only a full run drops removed fixtures.
  const next = updateBaselines(
    { visual: await readBaseline(BASELINE), text: await readTextBaseline(TEXT_BASELINE) },
    results,
    { full: prefixes.length === 0, lowerOnly, tolerance },
  );
  await writeFile(BASELINE, `${JSON.stringify(next.visual, null, 2)}\n`);
  console.log(`baseline: ${BASELINE}`);
  await writeFile(TEXT_BASELINE, `${JSON.stringify(next.text, null, 2)}\n`);
  console.log(`text baseline: ${TEXT_BASELINE}`);
  if (checksFixtures) {
    const recorded = await readFixtureBaselines(FIXTURES, process.platform);
    await writeFixtureBaselines(
      updateFixtureBaselines(recorded, results, { full: prefixes.length === 0, lowerOnly }),
      FIXTURES,
      process.platform,
    );
    console.log(`fixture baselines: ${FIXTURES}/**/*.${process.platform}.baseline.json`);
  }
}

if (check) {
  const failures: string[] = [];
  const increased: string[] = [];
  if (!existsSync(CHECK_BASELINE)) {
    console.log(`\nNo baseline at ${CHECK_BASELINE}; run with --update-baseline to create one.`);
  } else {
    const baseline = await readBaseline(CHECK_BASELINE);
    const improved: string[] = [];
    const unrecorded: string[] = [];
    for (const r of results) {
      const before = baseline[r.name];
      if (!hasPixels(r)) failures.push(`${r.name}: render failed: ${r.error}`);
      else if (!scoresPixels(r.name)) continue;
      else if (before === undefined) unrecorded.push(`${r.name}: ${percent(r).toFixed(2)}%`);
      else if (percent(r) > before + tolerance) {
        const line = `${r.name}: ${percent(r).toFixed(2)}% (baseline ${before.toFixed(2)}%)`;
        (allowIncrease ? increased : failures).push(line);
      } else if (percent(r) < before - tolerance) improved.push(r.name);
    }
    if (unrecorded.length > 0) {
      console.log(`\nNo baseline entry yet:\n  ${unrecorded.join("\n  ")}`);
    }
    if (improved.length > 0) {
      console.log(`\nImproved beyond tolerance:\n  ${improved.join("\n  ")}`);
    }
  }
  if (!existsSync(CHECK_TEXT_BASELINE)) {
    console.log(
      `\nNo text baseline at ${CHECK_TEXT_BASELINE}; run with --update-baseline to create one.`,
    );
  } else {
    const text = checkTextBaseline(textFindings, await readTextBaseline(CHECK_TEXT_BASELINE));
    if (text.unrecorded.length > 0) {
      console.log(`\nNo text baseline entry yet:\n  ${text.unrecorded.join("\n  ")}`);
    }
    if (text.improved.length > 0) {
      console.log(`\nResolved text findings:\n  ${text.improved.join("\n  ")}`);
    }
    (allowIncrease ? increased : failures).push(...text.failures);
  }
  const fixtureChanges = changesAgainstFixtures(
    results,
    await readFixtureBaselines(CHECK_FIXTURES, process.platform),
  );
  if (fixtureChanges.unrecorded.length > 0) {
    console.log(
      `\nNo entry in a fixture's own baseline yet for ${fixtureChanges.unrecorded.length} references.`,
    );
  }
  if (fixtureChanges.gone.length > 0) {
    const gone = fixtureChanges.gone.map((c) => `${c.name}: ${c.finding}`);
    console.log(`\nColor pairs and sizes that disappeared:\n  ${gone.join("\n  ")}`);
  }
  (allowIncrease ? increased : failures).push(
    ...fixtureChanges.added.map((c) => `${c.name}: new difference ${c.finding} (${c.detail})`),
  );
  if (increased.length > 0) {
    console.log(`\nAllowed to regress:\n  ${increased.join("\n  ")}`);
  }
  if (failures.length > 0) {
    console.error(
      `\nVisual regressions (tolerance ${tolerance} points, none for text runs, colors and sizes):\n  ${failures.join("\n  ")}`,
    );
    process.exit(1);
  }
  console.log(
    `\nNo visual regressions (tolerance ${tolerance} points, none for text runs, colors and sizes).`,
  );
}

function firstLine(err: Error): string {
  return err.message.split("\n")[0] ?? "";
}

/** The part of a coordinate after its whole pixel. */
function fraction(value: number): number {
  return value - Math.floor(value);
}

/** One line per flagged text run, for reading a fixture's text-run results. */
function describeTextRuns(textReport: TextRunReport): string[] {
  return [
    ...textReport.differences.map(
      (d) => `${d.property} ${JSON.stringify(d.text)}: Slack ${d.reference}, ours ${d.ours}`,
    ),
    ...textReport.missing.map((r) => `only Slack ${JSON.stringify(r.text)}`),
    ...textReport.extra.map((r) => `only ours ${JSON.stringify(r.text)}`),
    // Reported only: motion never fails --check until the references carry it.
    ...textReport.motion.map(
      (m) => `motion ${JSON.stringify(m.text)}: Slack ${m.reference}, ours ${m.ours}`,
    ),
  ];
}

/** Builder | ours | diff, separated by grey bars; the quickest way to eyeball a fixture. */
/**
 * Draws the reference, faded towards its page's background, under a diff mask's marks. pixelmatch
 * fades towards white, which turns a dark reference's diff into a light panel; fading towards the
 * background it was captured on keeps the diff readable on either theme.
 */
function fadeInto(diff: PNG, reference: PNG, background: Rgb, alpha = 0.1): void {
  for (let i = 0; i < diff.width * diff.height * 4; i += 4) {
    if (diff.data[i + 3] !== 0) continue;
    for (let c = 0; c < 3; c++) {
      const bg = background[c]!;
      diff.data[i + c] = Math.round(bg + (reference.data[i + c]! - bg) * alpha);
    }
    diff.data[i + 3] = 255;
  }
}

function sideBySide(images: PNG[]): PNG {
  const gap = 8;
  const width = images.reduce((w, img) => w + img.width, gap * (images.length - 1));
  const height = Math.max(...images.map((img) => img.height));
  const out = new PNG({ width, height, fill: true });
  out.data.fill(180);
  let x = 0;
  for (const img of images) {
    PNG.bitblt(img, out, 0, 0, img.width, img.height, x, 0);
    x += img.width + gap;
  }
  return out;
}

function report(rows: Result[]): string {
  // What failed comes first.
  const rank = (r: Result) => (hasPixels(r) ? r.ratio : Infinity);
  const sorted = [...rows].sort((x, y) => (rank(x) === rank(y) ? 0 : rank(y) - rank(x)));
  return `<!doctype html><meta charset="utf-8"><title>Visual comparison</title>
<style>body{font:14px system-ui;margin:24px}table{border-collapse:collapse}td{padding:8px;vertical-align:top;border-top:1px solid #ddd}img{max-width:360px;border:1px solid #eee}</style>
<h1>Block Kit Builder vs @nkootstra/block-kit</h1>
<table><tr><th>Fixture</th><th>Mismatch</th><th>Builder</th><th>Ours</th><th>Diff</th></tr>
${sorted
  .map(
    (r) =>
      `<tr><td>${r.name}</td><td>${!hasPixels(r) ? `failed: ${r.error}` : `${(r.ratio * 100).toFixed(2)}%${scoresPixels(r.name) ? "" : " (not scored)"}`}</td><td><img src="${r.name}.reference.png"></td><td><img src="${r.name}.actual.png"></td><td><img src="${r.name}.diff.png"></td></tr>`,
  )
  .join("\n")}
</table>`;
}
