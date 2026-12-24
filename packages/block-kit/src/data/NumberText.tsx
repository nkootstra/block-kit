import type { ReactNode } from "react";

/** The letters and digits of Hebrew, Arabic and the other scripts written from right to left. */
const RIGHT_TO_LEFT =
  /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;

/** Whether a text starts as a number does: a digit, or signs such as "-", "+" and "$" before one. */
export function isNumberText(text: string): boolean {
  return /^[^\p{L}\p{N}]*\p{N}/u.test(text) && !RIGHT_TO_LEFT.test(text);
}

/**
 * `children`, drawn from left to right when their `text` is a number. On a right-to-left page the
 * browser would put its sign at the other end: "-2" as "2-".
 */
export function NumberText({ text, children = text }: { text: string; children?: ReactNode }) {
  return isNumberText(text) ? <span dir="ltr">{children}</span> : <>{children}</>;
}
