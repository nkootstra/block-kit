/**
 * What can't be reached in a narrow window: content past the window's edge or cut off by a box that
 * doesn't scroll, and a page or surface that scrolls sideways itself. narrowScreens.browser.ts draws
 * every fixture and fails on any of it that KNOWN_CUTS doesn't explain.
 */

export interface KnownCut {
  reason: string;
  /** The fixtures it's in, by name; every fixture without it. */
  in?: RegExp;
  /** The findings, as `unreachable` words them. */
  line: RegExp;
}

export const KNOWN_CUTS: KnownCut[] = [
  {
    reason:
      "Slack draws an image on the Home tab up to 600px wide and cuts it off, with its title and buttons, at the edge of the tab or of the container it's in (apps/docs/docs/blocks/image.mdx).",
    in: /^extra\/home\//,
    line: /cut off sideways by \.sbk-(home__content|container__body)$/,
  },
  {
    reason:
      "The buttons over an image narrower than they are stick out of it, and its container cuts them off, as in Slack (apps/docs/docs/blocks/image.mdx).",
    in: /^extra\/fidelity\/container\/images$/,
    line: /^\.sbk-hover-actions__button.* cut off sideways by \.sbk-container$/,
  },
  {
    reason:
      "Of more than ten rows Slack shows ten and doesn't scroll them: a click opens the full table, which scrolls (extra/fidelity/table/rows-30).",
    in: /^extra\/fidelity\/table\//,
    line: /cut off sideways by \.sbk-table__scroll$/,
  },
  {
    reason:
      "A word too long for a task stays on one line and is cut off 8px past the block, as in Slack, so a page whose edge the message touches scrolls by those 8px (apps/docs/docs/guides/upgrading.mdx).",
    in: /\/long-words$/,
    line: /cut off sideways by \.sbk-collapse$|^the page scrolls sideways by 8px$/,
  },
  {
    reason:
      "Slack wraps a multi-select's long placeholder and clips it after its first lines (extra/fidelity/multi-static-select/long-content@mobile).",
    in: /^extra\/fidelity\/multi-[a-z]+-select\/long-content$/,
    line: /^\.sbk-select__placeholder cut off at the bottom by \.sbk-select__control$/,
  },
  {
    reason:
      "Slack keeps the row that says nothing was found on one line, cut off without an ellipsis (contexts/external_select/actions@open).",
    in: /^contexts\/external_select\//,
    line: /^\.sbk-select__no-results cut off sideways/,
  },
  {
    reason:
      "In a list without search Slack keeps an option on one line and cuts it off without an ellipsis (extra/fidelity/static-select/no-search-long@open).",
    in: /^extra\/fidelity\/static-select\/no-search-long$/,
    line: /cut off sideways by \.sbk-select__option-label$/,
  },
  {
    reason:
      "How Slack draws a button wider than its column in a data table isn't recorded. Ours is cut off; it still works.",
    in: /^extra\/fidelity\/data-table\/action-cells-/,
    line: /cut off sideways by \.sbk-data-table__cell-action$/,
  },
  {
    reason:
      "An opened cell is as wide as its column, and the bar that stands in for a person's name while it loads is wider, so the cell scrolls to it. Our own choice: Slack isn't recorded there.",
    in: /^extra\/fidelity\/data-table\/mixed$/,
    line: /^\.sbk-data-table__cell-popover scrolls sideways$/,
  },
];

/** The scrollers inside a message or view that may scroll sideways, as Slack's do. */
const SIDEWAYS =
  ".sbk-table__scroll, .sbk-chart-table__scroll, .sbk-data-table__frame, .sbk-dataviz-scroll, .sbk-markdown__table-wrap, .sbk-code-block__scroll";

/** What opens over the page. Its own box counts too: a list can end past its longest option. */
const LAYERS = ".sbk-popover > *, [role=dialog], [role=alertdialog], [role=menu], [role=listbox]";

/**
 * Runs in the page and returns a line for everything that can't be reached, once each. Text that ends
 * in an ellipsis is shortened on purpose, and what is hidden (a carousel's other cards, a label for
 * screen readers) isn't meant to show, so neither counts.
 */
export function unreachable([sideways, layers]: readonly [string, string]): string[] {
  const found = new Set<string>();
  // Slack's and our own rounding: a pixel sideways, and a line box a few pixels taller than its box.
  const [ACROSS, DOWN] = [1, 3];
  const name = (el: Element) => {
    const [first] = el.classList;
    return first ? `.${first}` : el.tagName.toLowerCase();
  };
  /** The nearest element with a class, for text in a bare `<b>`. */
  const owner = (el: Element) => name(el.closest('[class^="sbk-"]') ?? el);

  const page = document.documentElement;
  if (page.scrollWidth > page.clientWidth)
    found.add(`the page scrolls sideways by ${page.scrollWidth - page.clientWidth}px`);

  function check(box: DOMRect, el: Element, inside: Element | null) {
    let { left, right, top, bottom } = box;
    if (right - left < 1 || bottom - top < 1) return;
    let fixed = false;
    let scrollsDown = false;
    for (let a = inside; a && a !== document.body; a = a.parentElement) {
      const style = getComputedStyle(a);
      if (style.visibility === "hidden" || style.clipPath !== "none" || style.clip !== "auto")
        return;
      fixed ||= style.position === "fixed";
      if (style.overflowX === "visible" && style.overflowY === "visible") continue;
      const edge = a.getBoundingClientRect();
      if (edge.width <= 1 || edge.height <= 1) return;
      const scrolls = [style.overflowX, style.overflowY].map((o) => /auto|scroll/.test(o));
      const shortened = style.textOverflow === "ellipsis" || style.webkitLineClamp !== "none";
      if (!shortened && !scrolls[0] && style.overflowX !== "visible") {
        if (right > edge.right + ACROSS || left < edge.left - ACROSS)
          found.add(`${owner(el)} cut off sideways by ${name(a)}`);
      }
      if (!shortened && !scrolls[1] && style.overflowY !== "visible") {
        if (bottom > edge.bottom + DOWN)
          found.add(`${owner(el)} cut off at the bottom by ${name(a)}`);
        if (top < edge.top - DOWN) found.add(`${owner(el)} cut off at the top by ${name(a)}`);
      }
      scrollsDown ||= scrolls[1]!;
      // What a scroller hides can be scrolled to, so from here on its own box has to be reachable;
      // of anything else, only the part that still shows.
      left = scrolls[0] ? edge.left : Math.max(left, edge.left);
      right = scrolls[0] ? edge.right : Math.min(right, edge.right);
      top = scrolls[1] ? edge.top : Math.max(top, edge.top);
      bottom = scrolls[1] ? edge.bottom : Math.min(bottom, edge.bottom);
      if (right <= left || bottom <= top) return;
    }
    if (right > page.clientWidth + ACROSS) found.add(`${owner(el)} past the window's right edge`);
    if (left < -ACROSS) found.add(`${owner(el)} past the window's left edge`);
    // The page scrolls down to anything but a dialog or a menu, which stays where it is.
    if (fixed && (bottom > innerHeight + ACROSS || top < -ACROSS))
      found.add(`${owner(el)} ${scrollsDown ? "in a scroller " : ""}above or below the window`);
  }

  for (const el of document.body.querySelectorAll("*")) {
    const style = getComputedStyle(el);
    if (/auto|scroll/.test(style.overflowX) && el.scrollWidth > el.clientWidth + ACROSS)
      if (!el.matches(sideways)) found.add(`${name(el)} scrolls sideways`);
    if (
      el.matches(
        `img, svg, video, button, input, textarea, select, a, [role=button], [tabindex], ${layers}`,
      )
    )
      check(el.getBoundingClientRect(), el, el.parentElement);
    if (el.matches("script, style")) continue;
    for (const node of el.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE || !node.textContent!.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const line of range.getClientRects()) check(line, el, el);
    }
  }
  return [...found];
}

/** What `unreachable` takes: the page gets the function alone, without this module. */
export const SELECTORS = [SIDEWAYS, LAYERS] as const;
