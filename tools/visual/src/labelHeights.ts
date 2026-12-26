/**
 * Lets a button's label in a script Slack-Lato doesn't have take the height of the font that draws
 * it here, and returns how many did.
 *
 * Such a label has no line height of its own, so the system's font decides how high it is, and
 * Chromium rounds that font's ascent and descent to whole device pixels. The references were
 * captured on a Mac with two of them to a CSS pixel: Geeza Pro makes an Arabic label 18.5px high
 * there (extra/section/rtl-text) and 18px at one, in Slack's own page too, and Linux's font makes it
 * 17px. Ours follows the font it gets, so a frozen height puts Slack's label a fraction higher or
 * lower than ours in the same button. A label further off keeps its height, as Slack may have set
 * it. The button keeps its recorded size, and so does every other label. Runs in the page through
 * `page.evaluate`, so it must stay self-contained.
 */
export function followLabelFonts(): number {
  const otherScript =
    /[^\P{L}\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}]/u;
  /** The most another font or screen changes a label by: both recorded ones on Linux. */
  const LIMIT = 1.5;
  const heightOf = (label: Element) => label.getBoundingClientRect().height;
  let released = 0;
  for (const label of document.body.querySelectorAll<HTMLElement>("button *")) {
    if (!otherScript.test(label.textContent ?? "")) continue;
    if (getComputedStyle(label).lineHeight !== "normal") continue;
    const [frozen, recorded] = [label.style.height, heightOf(label)];
    label.style.height = "auto";
    const off = Math.abs(heightOf(label) - recorded);
    if (off > LIMIT) label.style.height = frozen;
    else if (off > 0) released++;
  }
  return released;
}
