/**
 * Takes the `auto` outline off the reference's control that a pointer focused. snapshot.js freezes
 * the focused control's computed style, its `:focus` rules included, so Slack's radio, whose
 * `:focus` rule sets `outline-style: auto`, carries that outline inline. Chromium draws no auto
 * outline on a control focused without `:focus-visible` (a click), so Slack's screen showed no ring
 * there; the frozen copy has no focus, and Chromium draws the outline on it
 * (catalog/actions/radio-buttons@pick, whose meta records the focus as not visible). Returns how
 * many outlines it took off. Runs in the page through `page.evaluate`, so it must stay
 * self-contained.
 */
export function unringPointerFocus(ref: string | undefined): number {
  const target = ref ? document.querySelector(`[data-ref="${ref}"]`) : null;
  if (!target) return 0;
  let taken = 0;
  for (const el of [target, ...target.querySelectorAll("*")]) {
    if (!(el instanceof HTMLElement) || getComputedStyle(el).outlineStyle !== "auto") continue;
    el.style.outlineStyle = "none";
    taken++;
  }
  return taken;
}
