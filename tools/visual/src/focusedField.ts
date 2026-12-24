/**
 * Cuts off the text of the reference's field that had focus, instead of ending it in "…".
 * Chromium draws no ellipsis in a text field that has focus. Slack's open select has it, as ours
 * does, but the frozen copy carries the field's `text-overflow: ellipsis` without the focus and
 * drew an "…" Slack's screen didn't show (extra/fidelity/static-select/long-content@open).
 *
 * `ref` is the control the capture recorded as focused (the meta's `focus`). A field without that
 * record keeps its ellipsis, however focused it looks, and so does one in a control with two fields.
 * Returns whether it cut one. Runs in the page through `page.evaluate`, so it must stay
 * self-contained.
 */
export function cutFocusedField(ref: string | undefined): boolean {
  const target = ref && document.querySelector<HTMLElement>(`[data-ref="${ref}"]`);
  if (!target) return false;
  const fields = target.matches("input")
    ? [target]
    : [...target.querySelectorAll<HTMLElement>("input")];
  if (fields.length !== 1 || getComputedStyle(fields[0]!).textOverflow !== "ellipsis") return false;
  fields[0]!.style.textOverflow = "clip";
  return true;
}
