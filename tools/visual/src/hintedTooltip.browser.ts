// Needs Chromium (`bunx playwright install chromium`); run with `bun run test:browser`.
// A reference's tooltip, sized by its text and placed over its control, drawn with font hinting on
// (compare.ts --hinting).
import { afterAll, beforeAll, describe, expect, it, setDefaultTimeout } from "bun:test";
import { join } from "node:path";
import { type Browser, chromium, type Page } from "playwright";
import { PNG } from "pngjs";
import { contentSizes, releaseSizes } from "./hintedSizes";
import { placeTooltip, tooltipControl, tooltipRule } from "./hintedTooltip";
import { launchOptions } from "./launch";
import { loadReference } from "./loadReference";
import { readMeta } from "./meta";

setDefaultTimeout(30_000);

const SNAPSHOT = await Bun.file(join(import.meta.dir, "snapshot.js")).text();

let browser: Browser;
let hinted: Page;
let plain: Page;
beforeAll(async () => {
  browser = await chromium.launch(launchOptions());
  const viewport = { width: 400, height: 200 };
  [hinted, plain] = await Promise.all([
    browser.newPage({ viewport }),
    browser.newPage({ viewport }),
  ]);
});
afterAll(() => browser.close());

// Hinting changes text widths on Linux only. Here letter spacing does, so these run anywhere.
const wider = (html: string) =>
  html.replace("<body", "<style>*{letter-spacing:0.3px}</style><body");

interface Tooltip {
  label?: string;
  /** Styles on top of Slack's, for the tooltip and its arrow. */
  tip?: string;
  /** False for a card, which has none. */
  arrow?: string | false;
  align?: "center" | "end" | "start";
  /** Pixels between the tooltip and the control. */
  gap?: number;
  /** How far beside its place it stands. */
  off?: number;
  /** Where the control starts in the message. */
  at?: number;
  /** Text in front of the control, which moves it when it is wider. */
  before?: string;
  /**
   * The recording doesn't say which control has the input, as after recorded steps. Slack's own mark
   * is then on the control, on two of them, or on none, as for a link's card.
   */
  marked?: 0 | 1 | 2;
  /** The recorded steps left the pointer on the control. */
  hovered?: true;
  /** The window's edge that pushed it aside by a twentieth of a pixel. */
  nudged?: "left" | "right";
}

/** A message with a tooltip open over its button, laid out the way Slack does it. */
async function open(page: Page, tooltip: Tooltip, hinting = false): Promise<void> {
  const { label = "Remove", tip = "", arrow = "", at = 150.25, before = "" } = tooltip;
  const mark = tooltip.marked ? ' aria-describedby="sk-tooltip-7"' : "";
  const right = tooltip.align === "end" ? "left:auto;right:16px" : "left:50%";
  const html = `<!doctype html><body style="margin:0;background:#fff"><style>*{box-sizing:border-box}</style>
    <div class="p-bkb_preview__message" style="width:400px;height:200px;padding:120px 0 0 ${at}px;font:15px/22px sans-serif">${before}<button id="control"${mark} style="width:31px;height:28px;padding:0;border:1px solid #888"></button>${tooltip.marked === 2 ? `<b${mark}></b>` : ""}</div>
    <div class="ReactModalPortal"><div class="ReactModal__Overlay c-popover" style="position:fixed;inset:0"><div class="ReactModal__Content" style="position:absolute">
      <div id="tip" style="position:relative;display:inline-block;max-width:200px;padding:8px 12px;font:700 13px/16px sans-serif;text-align:center;color:#fff;background:#1d1c1d;${tip}">${label}${arrow === false ? "" : `<i id="arrow" style="position:absolute;bottom:-6px;${right};width:9px;height:9px;background:#1d1c1d;transform-origin:0 100%;transform:rotate(-45deg);${arrow}"></i>`}</div>
    </div></div></div></body>`;
  await loadReference(page, hinting ? wider(html) : html);
  await page.evaluate(({ align = "center", gap = 8, off = 0, nudged }) => {
    const content = document.querySelector<HTMLElement>(".ReactModal__Content")!;
    if (nudged) {
      const { width } = document.getElementById("tip")!.getBoundingClientRect();
      const wanted = nudged === "left" ? 3.95 : innerWidth - 4 - width + 0.05;
      const message = document.querySelector<HTMLElement>(".p-bkb_preview__message")!;
      message.style.paddingLeft = `${wanted + (width - 31) / 2}px`;
    }
    const box = document.getElementById("control")!.getBoundingClientRect();
    const { width, height } = document.getElementById("tip")!.getBoundingClientRect();
    const left = {
      center: box.x + (box.width - width) / 2,
      end: box.right - width,
      start: box.x,
    }[align];
    content.style.width = "max-content";
    // Slack keeps a tooltip in the window.
    const kept = Math.min(Math.max(4, left), innerWidth - 4 - width);
    content.style.left = `${Math.round(kept) + off}px`;
    content.style.top = `${Math.round(box.y - gap - height)}px`;
  }, tooltip);
}

/** Loads Slack's tooltip as a reference in both pages, and lets it follow its rule if it has one. */
async function reference(slack: Tooltip) {
  await open(plain, slack);
  await plain.addScriptTag({ content: `window.sbkSnapshot = ${SNAPSHOT}` });
  const html = await plain.evaluate(() =>
    (
      window as unknown as { sbkSnapshot: (win: Window, options: object) => Promise<string> }
    ).sbkSnapshot(window, {
      targets: [{ address: "control", el: document.getElementById("control") }],
    }),
  );
  const { targets, room } = readMeta<{
    targets: Record<string, string>;
    room: { left: number; right: number };
  }>(html)!;
  await loadReference(plain, html);
  const anchor = await plain.evaluate(tooltipControl, [
    slack.marked === undefined ? targets.control : undefined,
    slack.hovered && targets.control,
  ] as const);
  await loadReference(hinted, wider(html));
  const frozen = await hinted.screenshot();
  const sizes = await plain.evaluate(contentSizes);
  const before = await plain.content();
  const rule = await plain.evaluate(tooltipRule, [anchor, sizes, room] as const);
  expect(await plain.content()).toBe(before);
  await releaseSizes(hinted, [...sizes, ...(rule?.sizes ?? [])]);
  if (rule) await hinted.evaluate(placeTooltip, [rule.align, anchor!] as const);
  return { align: rule?.align ?? "frozen", frozen, followed: await hinted.screenshot() };
}

const ours = async (tooltip: Tooltip) => {
  await open(hinted, tooltip, true);
  return hinted.screenshot();
};

/**
 * How many pixels differ. A snapshot rounds the arrow's rotation to six digits, which changes the
 * shade of its edges by a few levels of 255; that doesn't count.
 */
function differing(one: Buffer, other: Buffer): number {
  const [a, b] = [PNG.sync.read(one).data, PNG.sync.read(other).data];
  let count = 0;
  for (let i = 0; i < a.length; i += 4)
    if ([0, 1, 2].some((c) => Math.abs(a[i + c]! - b[i + c]!) > 8)) count++;
  return count;
}

/** A card with a width of its own, over a link after some text. */
const CARD: Tooltip = { tip: "width:160px", arrow: false, before: "See " };
const PICTURE = `<div style="height:32px"><b style="display:inline-block;width:32px;height:32px;background:#e8912d"></b></div>`;
const WRAPPED = "The people who can edit this automation will also have access to any files";

describe("a reference's tooltip with font hinting on", () => {
  for (const [what, slack, align] of [
    ["over its control", {}, "center"],
    ["over a control at another fraction of a pixel", { at: 150.6 }, "center"],
    ["with a label that wraps at its largest width", { label: WRAPPED }, "center"],
    ["with an emoji's picture", { label: `${PICTURE}:basketball:` }, "center"],
    ["along its control's right edge", { label: "More actions", align: "end" }, "end"],
    ["over the control Slack marked, when no input was recorded", { marked: 1 }, "center"],
    ["over the hovered control, when Slack marked none", { marked: 0, hovered: true }, "center"],
    ["over the hovered control, when Slack marked two", { marked: 2, hovered: true }, "center"],
    ["with a width of its own, a card, over its link", CARD, "center"],
  ] as const satisfies [string, Tooltip, string][]) {
    it(`matches the same tooltip ${what}`, async () => {
      const { align: rule, frozen, followed } = await reference(slack);
      expect(rule).toBe(align);
      const same = await ours(slack);
      expect(differing(followed, same)).toBe(0);
      // At its largest width nothing was wrong with the frozen one.
      if (slack.label !== WRAPPED) expect(differing(frozen, same)).toBeGreaterThan(0);
    });
  }
});

describe("a difference in our tooltip, where the reference's follows its text", () => {
  for (const [what, wrong] of [
    ["padding", { tip: "padding:8px 13px" }],
    ["font size", { tip: "font-size:14px" }],
    ["font weight", { tip: "font-weight:400" }],
    ["a least width", { tip: "min-width:100px" }],
    ["the gap to the control", { gap: 9 }],
    ["the tooltip a pixel to the side", { off: 1 }],
    ["the tooltip a pixel to the other side", { off: -1 }],
    ["the other alignment", { align: "end" }],
    ["the arrow half a pixel to the side", { arrow: "margin-left:0.5px" }],
    ["the arrow a pixel closer", { arrow: "bottom:-5px" }],
    ["the arrow's size", { arrow: "width:10px" }],
  ] as const satisfies [string, Tooltip][]) {
    it(`reports ${what}`, async () => {
      const { followed } = await reference({});
      expect(differing(followed, await ours({}))).toBe(0);
      expect(differing(followed, await ours(wrong))).toBeGreaterThan(0);
    });
  }

  for (const off of [1, -1])
    it(`reports the tooltip ${off}px beside its place over the control Slack marked`, async () => {
      const { followed } = await reference({ marked: 1 });
      expect(differing(followed, await ours({}))).toBe(0);
      expect(differing(followed, await ours({ off }))).toBeGreaterThan(0);
    });

  it("reports an arrow at another distance from the right edge", async () => {
    const slack = { label: "More actions", align: "end" } as const;
    const { followed } = await reference(slack);
    expect(differing(followed, await ours({ ...slack, arrow: "right:15px" }))).toBeGreaterThan(0);
  });
});

describe("a difference in our card, where the reference's follows its link", () => {
  for (const [what, wrong] of [
    ["the width", { tip: "width:161px" }],
    ["the card a pixel to the side", { off: 1 }],
    ["the card a pixel to the other side", { off: -1 }],
  ] as const satisfies [string, Tooltip][]) {
    it(`reports ${what}`, async () => {
      const { followed } = await reference(CARD);
      expect(differing(followed, await ours({ ...CARD, ...wrong }))).toBeGreaterThan(0);
    });
  }
});

describe("a popover no rule explains", () => {
  for (const [what, slack] of [
    ["a tooltip the window's edge pushed aside", { at: 2 }],
    ["one the window's left edge pushed aside by less than half a pixel", { nudged: "left" }],
    ["one the window's right edge pushed aside by less than half a pixel", { nudged: "right" }],
    ["a tooltip that stands beside its place", { off: 2 }],
    ["one that stands beside its place over the control Slack marked", { marked: 1, off: 2 }],
    ["one when Slack marked no control", { marked: 0 }],
    ["one when Slack marked two controls", { marked: 2 }],
    ["one beside its place over the hovered control", { marked: 0, hovered: true, off: 2 }],
    ["a tooltip whose arrow points elsewhere", { arrow: "left:30%" }],
    ["a card along its control's left edge", { align: "start", arrow: "display:none" }],
    ["one with a width of its own", { tip: "width:120px" }],
    ["a card beside its place", { ...CARD, off: 2 }],
    ["a card along its link's left edge", { ...CARD, align: "start" }],
    ["a list as wide as its field", { ...CARD, label: "a", tip: "width:31px" }],
  ] as const satisfies [string, Tooltip][]) {
    it(`keeps ${what} as it was frozen`, async () => {
      const { align, frozen, followed } = await reference(slack);
      expect(align).toBe("frozen");
      expect(differing(followed, frozen)).toBe(0);
    });
  }
});
