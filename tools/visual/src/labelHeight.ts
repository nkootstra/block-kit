/**
 * Gives the label of a button the height of the font that draws it, where that is a Japanese font of
 * the system.
 *
 * Slack's font has no Japanese, so the system's draws it, and a button's label has a line height of
 * `normal`: it is as high as the fonts in it make it. The references record the Mac's, 19.5px at
 * 13px. Linux has another font, which stood three quarters of a pixel too high in that frozen height,
 * while ours was centered in the button by its own (extra/section/cjk-text).
 *
 * Only the label's own height is freed, and only where it came from such a font: the label has
 * Japanese or Chinese characters, a line height of `normal`, and a recorded height above that of
 * Slack's own font. The button keeps its height, and the label its width, font and place in the
 * button, so a label of ours that is too high, too low or in another size still shows.
 *
 * An Arabic label (extra/section/rtl-text) has the same cause, but its recording is being checked
 * again, so it keeps its height, also where Japanese stands beside it.
 *
 * Returns how many labels it freed. Runs in the page through `page.evaluate`, so it must stay
 * self-contained.
 */
export function freeLabelHeights(): number {
  let freed = 0;
  for (const label of document.body.querySelectorAll<HTMLElement>(
    ".p-block_kit_button_element > .p-plain_text_element",
  )) {
    const text = label.textContent ?? "";
    if (!/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) continue;
    if (/\p{Script=Arabic}/u.test(text)) continue;
    if (!label.style.height.endsWith("px")) continue;
    if (getComputedStyle(label).lineHeight !== "normal") continue;
    // The same label with a letter Slack's font has.
    const probe = label.cloneNode() as HTMLElement;
    probe.textContent = "x";
    probe.style.height = "auto";
    probe.style.position = "absolute";
    label.after(probe);
    const own = probe.getBoundingClientRect().height;
    probe.remove();
    if (label.getBoundingClientRect().height <= own) continue;
    label.style.height = "auto";
    freed++;
  }
  return freed;
}
