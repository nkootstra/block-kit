/**
 * Lets a button's label in a script Slack-Lato doesn't have take the height of the font that draws
 * it here, and returns how many did.
 *
 * Such a label has no line height of its own, so the system's font decides how high it is, and
 * Chromium rounds that font's ascent and descent to whole device pixels. The references were
 * captured on a Mac with two of them to a CSS pixel: Geeza Pro makes an Arabic label 18.5px high
 * there (extra/section/rtl-text) and 18px at one, in Slack's own page too, and Linux has another
 * font. Ours follows the font it gets, so a frozen height puts Slack's label a fraction higher or
 * lower than ours in the same button. The button keeps its recorded size, and so does every other
 * label. Runs in the page through `page.evaluate`, so it must stay self-contained.
 */
export function followLabelFonts(): number {
  const otherScript =
    /[^\P{L}\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}]/u;
  let released = 0;
  for (const label of document.body.querySelectorAll<HTMLElement>("button *")) {
    if (!label.style?.height.endsWith("px") || !otherScript.test(label.textContent ?? "")) continue;
    const { display, lineHeight } = getComputedStyle(label);
    if (display !== "block" || lineHeight !== "normal") continue;
    label.style.height = "auto";
    released++;
  }
  return released;
}
