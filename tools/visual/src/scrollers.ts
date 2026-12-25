/**
 * Horizontal scroll containers: a chart's card, a table or a carousel wider than the message. A
 * frozen reference can't scroll, so snapshot.js records each container in the preview (`scrollers`
 * in the meta: its `data-ref`, scroll width, client width and scroll offset), and `+full`
 * references are captured with the content unclipped (names.ts). This file does the same on our
 * rendering for compare.ts.
 */
import type { Page } from "playwright";

export interface Scroller {
  ref?: string;
  scrollWidth: number;
  clientWidth: number;
  scrollLeft: number;
}

/** Content within a pixel of the box doesn't count as overflowing. */
const overflows = (s: Scroller) => s.scrollWidth > s.clientWidth + 1;

/** Our horizontal scroll containers under `#sbk-render`, in document order. */
export function ourScrollers(page: Page): Promise<Scroller[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll("#sbk-render *")]
      .filter((el) => /^(auto|scroll)$/.test(getComputedStyle(el).overflowX))
      .map((el) => ({
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        scrollLeft: Math.round(el.scrollLeft),
      })),
  );
}

/**
 * Where our scroll containers differ from Slack's: the containers that overflow are paired in
 * document order and compared by content width and visible width (±1px). Reported, never a
 * baseline finding.
 */
export function diffScrollers(slack: Scroller[], ours: Scroller[]): string[] {
  const a = slack.filter(overflows);
  const b = ours.filter(overflows);
  const lines: string[] = [];
  if (a.length !== b.length)
    lines.push(`Slack has ${a.length} overflowing scroll containers, ours ${b.length}`);
  for (let i = 0; i < Math.min(a.length, b.length); i++)
    for (const key of ["scrollWidth", "clientWidth"] as const)
      if (Math.abs(a[i]![key] - b[i]![key]) > 1)
        lines.push(`scroller ${i + 1} ${key}: Slack ${a[i]![key]}px, ours ${b[i]![key]}px`);
  return lines;
}

/** The frozen preview, and its layers: snapshot.js puts a dialog, and what lies on it, after it. */
const FROZEN = ":is(#sbk-reference, [data-sbk-layer])";

/**
 * Scrolls the reference's frozen containers back to where Slack's were.
 *
 * With `hinting`, one that Slack had scrolled to its end goes to its end. Its content follows the
 * hinted text (hintedSizes.ts), so a table can be 4px wider than the one Slack scrolled, and at the
 * recorded offset it stops short of the end where ours stands. In a right-to-left container the
 * offsets count down from 0.
 */
export function restoreScroll(page: Page, scrollers: Scroller[], hinting = false): Promise<void> {
  const list = scrollers.map(({ ref, scrollWidth, clientWidth, scrollLeft }) => ({
    ref,
    scrollLeft,
    toEnd: hinting && Math.abs(scrollLeft) >= scrollWidth - clientWidth,
  }));
  return page.evaluate(
    ([all, frozen]) => {
      for (const { ref, scrollLeft, toEnd } of all)
        if (ref && scrollLeft !== 0) {
          const el = document.querySelector(`${frozen} [data-ref="${ref}"]`);
          if (el) el.scrollLeft = toEnd ? Math.sign(scrollLeft) * el.scrollWidth : scrollLeft;
        }
    },
    [list, FROZEN] as const,
  );
}

/** A container that was scrolled down, in the preview or in a layer (the meta's `scrolledDown`). */
export interface ScrolledDown {
  ref: string;
  scrollHeight: number;
  clientHeight: number;
  scrollTop: number;
}

/**
 * Scrolls the reference's frozen containers down to where Slack's were. With `hinting`, one that
 * Slack had scrolled to its end goes to its end, as in `restoreScroll`.
 */
export function restoreScrollDown(
  page: Page,
  containers: ScrolledDown[] = [],
  hinting = false,
): Promise<void> {
  const list = containers.map(({ ref, scrollHeight, clientHeight, scrollTop }) => ({
    ref,
    scrollTop,
    toEnd: hinting && scrollTop >= scrollHeight - clientHeight,
  }));
  return page.evaluate(
    ([all, frozen]) => {
      for (const { ref, scrollTop, toEnd } of all) {
        const el = document.querySelector(`${frozen} [data-ref="${ref}"]`);
        if (el) el.scrollTop = toEnd ? el.scrollHeight : scrollTop;
      }
    },
    [list, FROZEN] as const,
  );
}

/**
 * `+full` on ours: the page already renders at the reference's widened width; any container that
 * still overflows is expanded to its content, as capture.js expands Slack's.
 */
export function expandOurs(page: Page): Promise<number> {
  return page.evaluate(() => {
    const all = [...document.querySelectorAll<HTMLElement>("#sbk-render *")].filter(
      (el) =>
        /^(auto|scroll)$/.test(getComputedStyle(el).overflowX) &&
        el.scrollWidth > el.clientWidth + 1,
    );
    const outer = all.filter((el) => !all.some((o) => o !== el && o.contains(el)));
    for (const el of outer) {
      el.style.setProperty("width", `${el.scrollWidth}px`, "important");
      el.style.setProperty("max-width", "none", "important");
      el.style.setProperty("overflow-x", "visible", "important");
      el.style.setProperty("flex", "none", "important");
    }
    return outer.length;
  });
}

/** `@scrolled-end` on ours: the first container that overflows, scrolled fully right. */
export function scrollOursToEnd(page: Page): Promise<void> {
  return page.evaluate(() => {
    const el = [...document.querySelectorAll("#sbk-render *")].find(
      (e) =>
        /^(auto|scroll)$/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 1,
    );
    if (!el) throw new Error("nothing in our rendering scrolls sideways");
    el.scrollTo({ left: el.scrollWidth, behavior: "instant" });
  });
}
